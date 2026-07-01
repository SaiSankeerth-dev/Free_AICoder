/**
 * Model-backed code generation and repair — the intelligent half of the loop.
 *
 * Implements LoopHooks using LLM providers: `generate` asks the coding model to
 * author each file in the blueprint's file plan; `repair` feeds the failing
 * phase's diagnostics to the debug model and applies the files it rewrites.
 *
 * Output discipline: models are told to return raw file content only; we strip
 * accidental Markdown fences. Repairs come back as path-labeled blocks we parse
 * and write. The loop's success criteria are unchanged — this only fills in the
 * generate/repair seams, it never asserts success itself.
 */

import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Blueprint, FilePlanEntry } from "../blueprint/schema.js";
import { renderManifest } from "../blueprint/manifest.js";
import { guidelinesFor } from "../blueprint/designGuidelines.js";
import type { Logger } from "../core/logger.js";
import type { ResearchReport } from "../core/types.js";
import type { LoopHooks, RepairContext } from "../loop/engine.js";
import { agentForFile, type RosterEntry } from "../agents/selector.js";
import { analyzeFailures } from "../loop/failureAnalyzer.js";
import { selectSpecialists, analyzeWithSpecialist } from "../repair/specialists.js";
import { planRepairs } from "../repair/planner.js";
import type { RepairProposal } from "../repair/types.js";
import type { LlmProvider } from "./provider.js";

/** Cap a persona prompt so request size stays reasonable for local models. */
function personaPrompt(roster: RosterEntry[] | undefined, filePath: string): string | null {
  if (!roster || roster.length === 0) return null;
  const entry = agentForFile(roster, filePath);
  if (!entry) return null;
  const body = entry.agent.systemPrompt.slice(0, 1500);
  return `You are acting as the "${entry.agent.name}" specialist (${entry.role}).\n${body}`;
}

/**
 * Extract file content from a model response. If the whole thing is one fenced
 * block, unwrap it. If there is prose around one or more fenced blocks, return
 * the largest block (models sometimes prepend an explanation despite being told
 * not to). Otherwise return the trimmed text as-is.
 */
export function stripFences(text: string): string {
  const trimmed = text.trim().replace(/^﻿/, "");
  const whole = trimmed.match(/^```[\w.\-/]*\n([\s\S]*?)\n```$/);
  if (whole) return whole[1]!;

  const blocks = [...trimmed.matchAll(/```[\w.\-/]*\n([\s\S]*?)\n```/g)].map((m) => m[1]!);
  if (blocks.length > 0) {
    return blocks.reduce((a, b) => (b.length > a.length ? b : a));
  }
  return trimmed;
}

/**
 * Parse path-labeled file blocks from a repair response. Recognized form:
 *   FILE: relative/path.ext
 *   ```lang
 *   ...content...
 *   ```
 */
export function parseFileBlocks(text: string): Array<{ path: string; content: string }> {
  const out: Array<{ path: string; content: string }> = [];
  const re = /FILE:\s*(.+?)\s*\n```[\w.\-/]*\n([\s\S]*?)\n```/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    out.push({ path: m[1]!.trim(), content: m[2]! });
  }
  return out;
}

/**
 * Choose which files to show the debug model for a repair. Files named in the
 * diagnostics come first (the obvious culprits), but related code/config files
 * are always appended so the model can fix cross-file mismatches — e.g. an
 * import in cli.ts that doesn't match an export in index.ts, where the
 * diagnostic only names cli.ts. Size is bounded by the per-file cap at the call
 * site plus this count cap, keeping local-model prompts fast.
 */
export function relevantFiles(diagnostics: string, allPaths: string[], max = 6): string[] {
  const diag = diagnostics.toLowerCase();
  const mentioned = allPaths.filter((p) => {
    const base = p.split("/").pop()!.toLowerCase();
    return diag.includes(p.toLowerCase()) || diag.includes(base);
  });

  const config = allPaths.filter((p) => /package\.json$|tsconfig\.json$|\.config\.[tj]s$/.test(p));
  const code = allPaths.filter((p) => /\.(ts|tsx|js|jsx|py)$/.test(p));

  // Named first (preserve order), then sibling code, then config — deduped.
  return [...new Set([...mentioned, ...code, ...config])].slice(0, max);
}

/** Order files so dependencies are authored before dependents (stable). */
function orderFiles(files: FilePlanEntry[]): FilePlanEntry[] {
  const byPath = new Map(files.map((f) => [f.path, f]));
  const visited = new Set<string>();
  const result: FilePlanEntry[] = [];
  const visit = (f: FilePlanEntry, stack: Set<string>) => {
    if (visited.has(f.path) || stack.has(f.path)) return;
    stack.add(f.path);
    for (const dep of f.dependsOn ?? []) {
      const d = byPath.get(dep);
      if (d) visit(d, stack);
    }
    stack.delete(f.path);
    visited.add(f.path);
    result.push(f);
  };
  for (const f of files) visit(f, new Set());
  return result;
}

function projectBrief(bp: Blueprint, research?: ResearchReport, skillsText?: string): string {
  const deps = bp.dependencies.map((d) => `${d.name}@${d.version}${d.dev ? " (dev)" : ""}`).join(", ");
  const entities = bp.database.entities
    .map((e) => `${e.name}(${e.fields.map((f) => f.name).join(", ")})`)
    .join("; ");

  const lines = [
    `Project: ${bp.name} — ${bp.description}`,
    `Type: ${bp.kind} (${bp.complexity}). Architecture: ${bp.architecture}`,
    `Stack: ${bp.stack.language} / ${bp.stack.framework ?? bp.stack.runtime}; styling ${bp.stack.styling ?? "n/a"}.`,
    `INSTALLED PACKAGES (import ONLY these — importing any other package WILL break the build): ${deps || "none"}.`,
    bp.database.engine !== "none" ? `Database: ${bp.database.engine} via ${bp.database.access}. Entities: ${entities}.` : "No database.",
    bp.api.length ? `API: ${bp.api.map((a) => `${a.method} ${a.path}`).join(", ")}.` : "",
    bp.qualities.length ? `Quality bar: ${bp.qualities.join(", ")}.` : "",
  ];

  // Ground generation in research: best-practice recommendations + top sources.
  if (research?.recommendations.length) {
    lines.push(`Best practices to follow:\n${research.recommendations.map((r) => `- ${r}`).join("\n")}`);
  }
  const sources = (research?.findings ?? [])
    .filter((f) => f.relevance >= 0.5 && /^https?:/.test(f.source))
    .slice(0, 4);
  if (sources.length) {
    lines.push(`Reference sources:\n${sources.map((s) => `- ${s.source} — ${s.summary}`.slice(0, 160)).join("\n")}`);
  }

  // Inject Vercel Web Interface + React guidelines for web/React projects so the
  // generated UI is accessible, performant, and animation-correct by default
  // (also aligns with the validator's a11y/perf checks → fewer repairs).
  const isReact = /react|vite|next/i.test(`${bp.stack.framework ?? ""} ${bp.stack.ui ?? ""}`);
  const guidelines = guidelinesFor(bp.kind, isReact);
  if (guidelines) lines.push(guidelines);

  // Installed SKILL.md guidance (via OpenSkills) relevant to this project.
  if (skillsText) lines.push(skillsText);

  return lines.filter(Boolean).join("\n");
}

const SYSTEM = `You are an expert software engineer authoring files for a single project.
Follow the project brief exactly. Write complete, correct, production-quality code.
When asked for a file, output ONLY that file's raw contents — no explanations, no
Markdown code fences. Use the dependencies and conventions implied by the stack.`;

export class CodegenHooks implements LoopHooks {
  private readonly log: Logger;
  private readonly coding: LlmProvider;
  private readonly debug: LlmProvider;
  private readonly roster: RosterEntry[] | undefined;
  private readonly research: ResearchReport | undefined;
  private readonly skillsText: string | undefined;

  constructor(
    log: Logger,
    coding: LlmProvider,
    debug: LlmProvider,
    roster?: RosterEntry[],
    research?: ResearchReport,
    skillsText?: string,
  ) {
    this.log = log.child("codegen");
    this.coding = coding;
    this.debug = debug;
    this.roster = roster;
    this.research = research;
    this.skillsText = skillsText;
  }

  /** Author one planned file (manifest deterministically, source via model). */
  private async authorFile(
    blueprint: Blueprint,
    workdir: string,
    file: FilePlanEntry,
    brief: string,
    manifest: string,
  ): Promise<number> {
    // Manifests are generated deterministically from the blueprint, never by
    // the model, so deps/versions/scripts are always valid.
    const manifestContent = renderManifest(blueprint, file.path);
    if (manifestContent !== null) {
      const abs = path.join(workdir, file.path);
      await mkdir(path.dirname(abs), { recursive: true });
      await writeFile(abs, manifestContent, "utf8");
      this.log.debug(`wrote ${file.path} (deterministic manifest)`);
      return manifestContent.length;
    }

    const prompt = [
      `PROJECT BRIEF:\n${brief}`,
      `\nFULL FILE PLAN:\n${manifest}`,
      `\nNow output the COMPLETE contents of this one file:`,
      `PATH: ${file.path}`,
      `PURPOSE: ${file.purpose}`,
      file.dependsOn?.length ? `DEPENDS ON: ${file.dependsOn.join(", ")}` : "",
      `\nRespond with ONLY the raw contents of ${file.path}.`,
    ]
      .filter(Boolean)
      .join("\n");

    const persona = personaPrompt(this.roster, file.path);
    const system = persona ? `${persona}\n\n---\n${SYSTEM}` : SYSTEM;
    const ask = () =>
      this.coding.complete({
        messages: [
          { role: "system", content: system },
          { role: "user", content: prompt },
        ],
        temperature: 0.2,
        maxTokens: 4096,
      });

    let content = stripFences((await ask()).text);
    // Empty/near-empty output would break the build (an empty .tsx is "not a
    // module"). Retry once before accepting it.
    if (content.trim().length < 5) {
      this.log.debug(`empty output for ${file.path}, retrying once`);
      content = stripFences((await ask()).text);
    }
    const abs = path.join(workdir, file.path);
    await mkdir(path.dirname(abs), { recursive: true });
    await writeFile(abs, content.endsWith("\n") ? content : content + "\n", "utf8");
    return content.length;
  }

  async generate(blueprint: Blueprint, workdir: string, iteration: number): Promise<string> {
    const brief = projectBrief(blueprint, this.research, this.skillsText);
    const ordered = orderFiles(blueprint.files);
    const manifest = ordered.map((f) => `- ${f.path}: ${f.purpose}`).join("\n");

    let written = 0;
    for (const file of ordered) {
      const chars = await this.authorFile(blueprint, workdir, file, brief, manifest);
      written++;
      this.log.debug(`wrote ${file.path} (${chars} chars)`);
    }
    return `generated ${written} file(s) via ${this.coding.id}:${this.coding.model} (iter ${iteration})`;
  }

  /**
   * Pre-build completeness pass: regenerate only the planned files that are
   * missing or truncated/empty. Catches a file the model dropped or cut off
   * before the build phase reports a confusing error.
   */
  async ensureFiles(blueprint: Blueprint, workdir: string): Promise<string | null> {
    const brief = projectBrief(blueprint, this.research, this.skillsText);
    const ordered = orderFiles(blueprint.files);
    const manifest = ordered.map((f) => `- ${f.path}: ${f.purpose}`).join("\n");

    const missing: FilePlanEntry[] = [];
    for (const file of ordered) {
      const abs = path.join(workdir, file.path);
      let ok = false;
      try {
        const body = await readFile(abs, "utf8");
        ok = body.trim().length >= 5;
      } catch {
        ok = false;
      }
      if (!ok) missing.push(file);
    }
    if (missing.length === 0) return null;

    for (const file of missing) {
      await this.authorFile(blueprint, workdir, file, brief, manifest);
    }
    return `regenerated ${missing.length} missing/empty file(s): ${missing.map((f) => f.path).join(", ")}`;
  }

  /** Read up to `paths` files into a labelled snapshot string (size-capped). */
  private async snapshotFiles(workdir: string, paths: string[], cap = 4000): Promise<string> {
    const parts: string[] = [];
    for (const p of paths) {
      try {
        let body = await readFile(path.join(workdir, p), "utf8");
        if (body.length > cap) body = body.slice(0, cap) + "\n/* …truncated… */";
        parts.push(`FILE: ${p}\n\`\`\`\n${body}\n\`\`\``);
      } catch {
        /* file may not exist yet */
      }
    }
    return parts.join("\n\n");
  }

  /**
   * Repair pipeline: Failure Analyzer → Specialist Analysis Agents → Repair
   * Planner → Worker. Specialists only analyze (returning root cause, files,
   * fix, confidence); the planner consolidates/ranks; the worker is the ONLY
   * step that edits code, touching just the planned files.
   */
  async repair(ctx: RepairContext): Promise<string> {
    const { blueprint, workdir, failures, iteration } = ctx;
    const diagnostics = failures
      .map((f) => `PHASE ${f.phase}: ${f.detail}\n${f.diagnostics ?? ""}`)
      .join("\n\n");

    const analysis = analyzeFailures(failures);
    const candidateFiles = relevantFiles(diagnostics, blueprint.files.map((f) => f.path));
    const filesContext = await this.snapshotFiles(workdir, candidateFiles);

    // --- Specialist Analysis Agents (parallel on cloud, bounded on local) ---
    const isLocal = this.debug.id === "ollama";
    const specs = selectSpecialists(analysis.categories, isLocal ? 3 : 6);
    const analysisBase = { diagnostics, filesContext, candidateFiles };
    let proposals: RepairProposal[] = [];
    if (specs.length > 0) {
      const runOne = (s: (typeof specs)[number]) =>
        analyzeWithSpecialist(this.debug, s, {
          ...analysisBase,
          category: s.categories.find((c) => analysis.categories.includes(c)) ?? analysis.primary,
        });
      if (isLocal) {
        for (const s of specs) {
          const p = await runOne(s);
          if (p) proposals.push(p);
        }
      } else {
        proposals = (await Promise.all(specs.map(runOne))).filter((p): p is RepairProposal => !!p);
      }
    }
    this.log.debug(`repair: ${analysis.primary}; ${proposals.length} proposal(s) from ${specs.map((s) => s.name).join(", ") || "none"}`);

    // --- Repair Planner ---
    const plan = planRepairs(proposals);
    // Constrain proposed files to ones actually in the blueprint plan.
    const planned = new Set(blueprint.files.map((f) => f.path));
    let workerFiles = plan.files.filter((f) => planned.has(f)).slice(0, 6);
    if (workerFiles.length === 0) workerFiles = candidateFiles; // fallback when no usable plan

    // --- Worker (the only step that edits code) ---
    const specialist = this.roster?.find((r) => r.role === analysis.role);
    const persona = specialist
      ? `You are acting as the "${specialist.agent.name}" specialist (${analysis.role}).\n${specialist.agent.systemPrompt.slice(0, 1500)}`
      : null;
    const system = persona ? `${persona}\n\n---\n${SYSTEM}` : SYSTEM;

    const planText = plan.steps.length
      ? plan.steps.map((s, i) => `${i + 1}. (confidence ${s.confidence.toFixed(2)}, files: ${s.files.join(", ")})\n${s.instruction}`).join("\n\n")
      : `No specialist plan — apply this guidance: ${analysis.guidance}`;
    const workerSnapshot = await this.snapshotFiles(workdir, workerFiles);

    const prompt = [
      `PROJECT BRIEF:\n${projectBrief(blueprint, this.research, this.skillsText)}`,
      `\nFAILURE CATEGORY: ${analysis.primary} (also: ${analysis.categories.join(", ")}).`,
      `\nREPAIR PLAN (apply in order, highest confidence first):\n${planText}`,
      `\nCurrent files:\n${workerSnapshot}`,
      `\nApply the plan. Ensure imports/exports, names, and types are consistent ACROSS files`,
      `(an imported symbol must match an exported one). For EACH file you change, output:`,
      `FILE: path/to/file.ext`,
      "```",
      "<full new contents>",
      "```",
      `Only include files you are changing. Do not explain.`,
    ].join("\n");

    const res = await this.debug.complete({
      messages: [
        { role: "system", content: system },
        { role: "user", content: prompt },
      ],
      temperature: 0.1,
      maxTokens: 4096,
    });

    const blocks = parseFileBlocks(res.text);
    if (blocks.length === 0) {
      throw new Error(`worker returned no file changes for failures: ${failures.map((f) => f.phase).join(", ")}`);
    }
    const filesChanged: string[] = [];
    for (const b of blocks) {
      // Never let a repair rewrite a manifest into an invalid state.
      const manifestContent = renderManifest(blueprint, b.path);
      const content = manifestContent ?? (b.content.endsWith("\n") ? b.content : b.content + "\n");
      const abs = path.join(workdir, b.path);
      await mkdir(path.dirname(abs), { recursive: true });
      await writeFile(abs, content, "utf8");
      filesChanged.push(b.path);
    }

    // Persist the structured repair record for continuous learning.
    await this.writeRepairRecord(workdir, iteration, { category: analysis.primary, proposals, plan, filesChanged });

    return `repaired ${filesChanged.length} file(s) [${analysis.primary}] via ${proposals.length} specialist proposal(s)`;
  }

  /** Write the structured repair plan + proposals to build_logs for learning. */
  private async writeRepairRecord(workdir: string, iteration: number, record: unknown): Promise<void> {
    try {
      const dir = path.join(workdir, "build_logs");
      await mkdir(dir, { recursive: true });
      await writeFile(path.join(dir, `repair-plan-${iteration}.json`), JSON.stringify(record, null, 2) + "\n", "utf8");
    } catch {
      /* best-effort */
    }
  }
}
