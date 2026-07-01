/**
 * Specialist Analysis Agents. Each agent ONLY analyzes the failure and proposes
 * a solution — it never edits code (that's the Worker). Each returns a
 * structured proposal: root cause, files affected, proposed fix, confidence.
 *
 * There are eight specialists; only those relevant to the detected failure
 * categories run, and the count is bounded on slow local models. On a fast
 * cloud provider they run in parallel.
 */

import type { AgentRole } from "../agents/selector.js";
import type { FailureCategory } from "../loop/failureAnalyzer.js";
import type { LlmProvider } from "../llm/provider.js";
import type { RepairProposal } from "./types.js";

export interface SpecialistSpec {
  name: string;
  role: AgentRole;
  /** Categories this specialist is responsible for. */
  categories: FailureCategory[];
  /** What this specialist focuses on (drives the analysis prompt). */
  focus: string;
}

export const SPECIALISTS: SpecialistSpec[] = [
  { name: "Build Agent", role: "architect", categories: ["build", "install"], focus: "compile/build/install errors, imports, types, dependency wiring" },
  { name: "Frontend Agent", role: "frontend", categories: ["runtime", "console", "missing-ui"], focus: "React rendering, mounting, hooks, props, component structure" },
  { name: "Backend Agent", role: "backend", categories: ["network"], focus: "API routes, data fetching, failed network requests, server endpoints" },
  { name: "UI/UX Agent", role: "frontend", categories: ["visual", "missing-ui"], focus: "layout, styling, visual fidelity, glassmorphism, required sections present and visible" },
  { name: "Animation Agent", role: "frontend", categories: ["visual"], focus: "animations and transitions actually executing" },
  { name: "Performance Agent", role: "performance", categories: ["visual"], focus: "bundle size, load time, render performance" },
  { name: "Security Agent", role: "security", categories: ["network"], focus: "input validation, unsafe code, secrets, XSS" },
  { name: "Testing Agent", role: "qa", categories: ["requirement", "missing-ui"], focus: "requirement coverage — which requested sections/features are missing" },
];

/** Pick specialists whose categories intersect the detected failure categories. */
export function selectSpecialists(categories: FailureCategory[], max: number): SpecialistSpec[] {
  const set = new Set(categories);
  const relevant = SPECIALISTS.filter((s) => s.categories.some((c) => set.has(c)));
  // De-duplicate by name, preserve order, cap.
  const seen = new Set<string>();
  const out: SpecialistSpec[] = [];
  for (const s of relevant) {
    if (seen.has(s.name)) continue;
    seen.add(s.name);
    out.push(s);
    if (out.length >= max) break;
  }
  return out;
}

const ANALYST_SYSTEM = `You are a senior software engineer acting as a specialist failure analyst.
You ONLY analyze — you do not write code. Given a build/validation failure and the
relevant files, identify the root cause and propose a fix. Respond with ONLY a JSON
object: {"rootCause": "...", "filesAffected": ["path", ...], "proposedFix": "...", "confidence": 0.0-1.0}.`;

function parseProposal(text: string, spec: SpecialistSpec, category: FailureCategory): RepairProposal | null {
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try {
    const o = JSON.parse(m[0]) as Partial<RepairProposal> & { confidence?: number };
    const confidence = typeof o.confidence === "number" ? Math.max(0, Math.min(1, o.confidence)) : 0.5;
    return {
      agent: spec.name,
      role: spec.role,
      category,
      rootCause: String(o.rootCause ?? "unspecified"),
      filesAffected: Array.isArray(o.filesAffected) ? o.filesAffected.map(String) : [],
      proposedFix: String(o.proposedFix ?? ""),
      confidence,
    };
  } catch {
    return null;
  }
}

export interface AnalysisContext {
  /** The failure diagnostics text. */
  diagnostics: string;
  /** Snapshot of relevant files (path + content), pre-formatted. */
  filesContext: string;
  /** Candidate file paths the worker can touch. */
  candidateFiles: string[];
  /** Primary failure category for this specialist. */
  category: FailureCategory;
}

/** Run one specialist's analysis. Returns null if the model gives no usable JSON. */
export async function analyzeWithSpecialist(
  provider: LlmProvider,
  spec: SpecialistSpec,
  ctx: AnalysisContext,
): Promise<RepairProposal | null> {
  const prompt = [
    `You are the ${spec.name}. Focus: ${spec.focus}.`,
    `\nFAILURE DIAGNOSTICS:\n${ctx.diagnostics}`,
    `\nRELEVANT FILES:\n${ctx.filesContext}`,
    `\nCandidate files you may propose changing: ${ctx.candidateFiles.join(", ")}`,
    `\nReturn ONLY the JSON object described.`,
  ].join("\n");

  try {
    const res = await provider.complete({
      messages: [
        { role: "system", content: ANALYST_SYSTEM },
        { role: "user", content: prompt },
      ],
      temperature: 0.1,
      maxTokens: 700,
    });
    return parseProposal(res.text, spec, ctx.category);
  } catch {
    return null;
  }
}
