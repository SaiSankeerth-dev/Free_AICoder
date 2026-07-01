/**
 * The Orchestrator runs the AI_CODE pipeline: an ordered list of stages over a
 * single shared PipelineContext. It owns sequencing, per-stage timing, error
 * isolation, and the run record. Stages themselves contain the domain logic.
 *
 * Failure policy: a non-optional stage that throws aborts the pipeline (the
 * platform must never report success on a broken build — see Core Principle).
 * An optional stage that throws is recorded as failed and the pipeline
 * continues.
 */

import type { PipelineContext, Stage, StageResult } from "./types.js";

export interface OrchestratorResult {
  ok: boolean;
  results: StageResult[];
  /** The stage id that aborted the run, if any. */
  abortedAt?: string;
}

export class Orchestrator {
  private readonly stages: Stage[];

  constructor(stages: Stage[]) {
    this.stages = stages;
  }

  /** Names of the stages, in run order. */
  plan(): string[] {
    return this.stages.map((s) => `${s.id}${s.optional ? " (optional)" : ""}`);
  }

  async run(ctx: PipelineContext): Promise<OrchestratorResult> {
    const log = ctx.logger.child("orchestrator");
    log.info(`Pipeline: ${this.stages.length} stages`);

    for (const stage of this.stages) {
      const record: StageResult = {
        stage: stage.id,
        status: "pending",
        startedAt: Date.now(),
      };
      ctx.results.push(record);

      // Runtime gate.
      if (stage.shouldRun) {
        const go = await stage.shouldRun(ctx);
        if (!go) {
          record.status = "skipped";
          record.finishedAt = Date.now();
          record.note = "shouldRun() returned false";
          log.info(`⏭  skip ${stage.id} — ${record.note}`);
          continue;
        }
      }

      record.status = "running";
      const stageLog = ctx.logger.child(stage.id);
      try {
        await stageLog.time(stage.title, () => stage.run(ctx));
        record.status = "ok";
        record.finishedAt = Date.now();
      } catch (err) {
        record.status = "failed";
        record.finishedAt = Date.now();
        record.error = err instanceof Error ? err.message : String(err);
        if (stage.optional) {
          stageLog.warn(`optional stage failed, continuing: ${record.error}`);
          continue;
        }
        log.error(`Pipeline aborted at ${stage.id}: ${record.error}`);
        return { ok: false, results: ctx.results, abortedAt: stage.id };
      }
    }

    const failed = ctx.results.some((r) => r.status === "failed");
    return { ok: !failed, results: ctx.results };
  }
}
