/**
 * Public entry point: build a pipeline context and run the full AI_CODE
 * pipeline for a given idea.
 */

import path from "node:path";
import { Logger } from "./core/logger.js";
import { Orchestrator } from "./core/orchestrator.js";
import type { OrchestratorResult } from "./core/orchestrator.js";
import type { PipelineContext, PipelineFlags } from "./core/types.js";
import { buildPipeline } from "./stages/index.js";
import { projectKeywords } from "./workspace/naming.js";
import {
  ensureStructure,
  projectsRootOf,
  stackLabel,
  upsertIndex,
  writeProjectJson,
  writeReadme,
  writeValidationReport,
  writeLearning,
  nowTimestamp,
  type ProjectMetadata,
  type ProjectStatus,
} from "./workspace/workspace.js";

export interface RunInput {
  prompt: string;
  /** Directory where the target app is generated. */
  workdir: string;
  flags?: Partial<PipelineFlags>;
  logger?: Logger;
  interactive?: boolean;
}

export interface RunOutput {
  result: OrchestratorResult;
  context: PipelineContext;
}

export async function runPipeline(input: RunInput): Promise<RunOutput> {
  const logger = input.logger ?? new Logger({ minLevel: "info" });
  const flags: PipelineFlags = {
    executeBuild: input.flags?.executeBuild ?? false,
    allowGithub: input.flags?.allowGithub ?? false,
    maxLoops: input.flags?.maxLoops ?? 10,
    backend: input.flags?.backend ?? ((process.env["AICODE_BACKEND"] as "opencode" | undefined) === "opencode" ? "opencode" : "model"),
  };

  const workdir = path.resolve(input.workdir);
  const ctx: PipelineContext = {
    prompt: input.prompt,
    workdir,
    logger,
    interactive: input.interactive ?? true,
    flags,
    results: [],
  };

  // --- Workspace init: every project gets a folder + metadata up front. ---
  // The registry (projects/index.json) always lives under ./projects so an
  // explicit --out (e.g. ./app) never pollutes the repo root. The project
  // folder itself can live anywhere; we record its absolute path.
  const defaultRoot = path.resolve("projects");
  const projectsRoot = path.basename(path.dirname(workdir)) === "projects" ? projectsRootOf(workdir) : defaultRoot;
  const folder = path.basename(workdir);
  const createdAt = nowTimestamp();
  await ensureStructure(workdir);
  const baseMeta: ProjectMetadata = {
    name: folder,
    folder,
    location: workdir,
    prompt: input.prompt,
    keywords: projectKeywords(input.prompt),
    type: "pending",
    techStack: "pending",
    createdAt,
    lastModified: createdAt,
    status: flags.executeBuild ? "Building" : "Planning",
  };
  await writeProjectJson(workdir, baseMeta).catch(() => {});
  await upsertIndex(projectsRoot, baseMeta).catch(() => {});

  // --- Run the pipeline. ---
  const orchestrator = new Orchestrator(buildPipeline());
  const result = await orchestrator.run(ctx);

  // --- Workspace finalize: runs on success AND failure. ---
  const status: ProjectStatus = result.ok ? "Completed" : "Failed";
  const finalMeta: ProjectMetadata = {
    ...baseMeta,
    type: ctx.task?.kind ?? "unknown",
    techStack: stackLabel(ctx.blueprint),
    lastModified: nowTimestamp(),
    status,
  };
  try {
    await writeProjectJson(workdir, finalMeta);
    await upsertIndex(projectsRoot, finalMeta);
    if (ctx.blueprint) await writeReadme(workdir, ctx.blueprint, finalMeta);
    await writeValidationReport(workdir, ctx.results, status, flags.executeBuild, ctx.loop);
    await writeLearning(workdir, {
      prompt: input.prompt,
      keywords: finalMeta.keywords,
      type: finalMeta.type,
      stack: finalMeta.techStack,
      status,
      stages: ctx.results.map((r) => ({ stage: r.stage, status: r.status })),
      // Per-iteration repair history: phases, failures, and diagnostics — the
      // raw material for improving future repair decisions.
      loop: ctx.loop
        ? {
            success: ctx.loop.success,
            stoppedBecause: ctx.loop.stoppedBecause,
            iterations: ctx.loop.iterations.map((it) => ({
              iteration: it.iteration + 1,
              ok: it.ok,
              phases: it.outcomes.map((o) => ({
                phase: o.phase,
                ok: o.ok,
                detail: o.detail,
                diagnostics: o.diagnostics?.slice(0, 600),
                metrics: o.data, // performance, accessibility, coverage
              })),
            })),
          }
        : undefined,
      at: finalMeta.lastModified,
    });
  } catch (err) {
    logger.child("workspace").warn(`failed to finalize project metadata: ${err instanceof Error ? err.message : String(err)}`);
  }

  return { result, context: ctx };
}

export { buildPipeline } from "./stages/index.js";
export { Orchestrator } from "./core/orchestrator.js";
export * from "./core/types.js";
export * from "./blueprint/schema.js";
