/**
 * Stage 9–11: Multi-Agent Engineering, Loop Engineering, Testing & Repair.
 *
 * Foundation behavior: the engineering stage scaffolds the blueprint's file
 * plan into the workdir (real files). The loop stage either runs the real
 * install/build/run loop (--execute) or performs a structural verification
 * (all planned files exist) and reports honestly that runtime convergence
 * needs --execute plus a coding model. It never reports a finished app it did
 * not actually build — see the Core Principle.
 */

import { access } from "node:fs/promises";
import path from "node:path";
import type { Stage } from "../core/types.js";
import { LoopEngine, type LoopHooks } from "../loop/engine.js";
import { ScaffoldGenerator } from "../loop/scaffold.js";
import { resolveProvider } from "../llm/factory.js";
import { CodegenHooks } from "../llm/codegen.js";
import { OpenCodeHooks, opencodeAvailable } from "../llm/opencodeBackend.js";
import { WebValidator } from "../loop/webValidator.js";
import { loadInstalledSkills, selectSkills, skillsGuidance } from "../skills/skillLibrary.js";

async function exists(p: string): Promise<boolean> {
  try {
    await access(p);
    return true;
  } catch {
    return false;
  }
}

export const engineeringStage: Stage = {
  id: "engineering",
  title: "Multi-Agent Engineering (scaffold)",
  async run(ctx) {
    if (!ctx.blueprint) throw new Error("engineering requires a blueprint");
    const generator = new ScaffoldGenerator();
    const note = await generator.generate(ctx.blueprint, ctx.workdir, 0);
    ctx.logger.child("engineering").success(note);
  },
};

export const loopEngineeringStage: Stage = {
  id: "loop-engineering",
  title: "Loop Engineering",
  async run(ctx) {
    const bp = ctx.blueprint;
    if (!bp) throw new Error("loop engineering requires a blueprint");
    const log = ctx.logger.child("loop-engineering");

    if (!ctx.flags.executeBuild) {
      // Structural verification: confirm the scaffold matches the file plan.
      const missing: string[] = [];
      for (const f of bp.files) {
        if (!(await exists(path.join(ctx.workdir, f.path)))) missing.push(f.path);
      }
      if (missing.length) {
        throw new Error(`scaffold incomplete, missing: ${missing.join(", ")}`);
      }
      log.success(`structural check passed: all ${bp.files.length} planned files present`);
      log.warn(
        "runtime loop not executed (dry mode). Re-run with --execute and a coding model to build/run/validate/repair.",
      );
      return;
    }

    // Real loop. Pick a code worker (generate/repair): the OpenCode CLI agent
    // when requested + available, otherwise the model-backed CodegenHooks.
    // Fall back to the scaffold (which repairs honestly by refusing) if neither
    // is usable.
    let hooks: LoopHooks = new ScaffoldGenerator();
    let worker: LoopHooks | null = null;

    if (ctx.flags.backend === "opencode" && (await opencodeAvailable())) {
      worker = new OpenCodeHooks(log);
      log.info("code backend: opencode CLI agent");
    } else if (ctx.flags.backend === "opencode") {
      log.warn("backend 'opencode' requested but `opencode` CLI not found — using model backend");
    }

    if (!worker && ctx.models) {
      const localTags = ctx.environment?.localModels.find((r) => r.name === "ollama")?.models ?? [];
      try {
        const coding = await resolveProvider(ctx.models.assignments.coding.model, localTags);
        const debug = await resolveProvider(ctx.models.assignments.debug.model, localTags);
        // Installed SKILL.md skills (via OpenSkills) relevant to this project.
        let skillsText: string | undefined;
        try {
          const installed = await loadInstalledSkills(ctx.workdir);
          const relevant = selectSkills(installed, bp);
          if (relevant.length > 0) {
            skillsText = skillsGuidance(relevant);
            log.info(`applying ${relevant.length} installed skill(s): ${relevant.map((s) => s.slug).join(", ")}`);
          }
        } catch {
          /* skills are optional */
        }
        worker = new CodegenHooks(log, coding, debug, ctx.roster, ctx.research, skillsText);
        log.info(`code backend: model (${coding.id}:${coding.model})`);
      } catch (err) {
        log.warn(`no LLM provider available, falling back to scaffold: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    if (worker) {
      // For web/api targets, validate the running app (HTTP + browser) rather
      // than trusting build success — compose the worker with the validator.
      if (WebValidator.appliesTo(bp)) {
        const validator = new WebValidator(log);
        const w = worker;
        hooks = {
          generate: (b, ww, it) => w.generate(b, ww, it),
          repair: (rc) => w.repair(rc),
          ...(w.ensureFiles ? { ensureFiles: (b: typeof bp, ww: string) => w.ensureFiles!(b, ww) } : {}),
          startApp: (b, ww) => validator.startApp(b, ww),
          validate: (b, ww) => validator.validate(b, ww),
        };
        log.info("browser/HTTP validation enabled for this target");
      } else {
        hooks = worker;
      }
    }

    const engine = new LoopEngine(log, hooks, {
      maxIterations: ctx.flags.maxLoops,
    });
    // Pass workdir to the engine via the blueprint carrier field.
    const carrier = bp as typeof bp & { __workdir?: string };
    carrier.__workdir = ctx.workdir;

    const result = await engine.run(bp);
    ctx.loop = result; // record for continuous learning (success AND failure)
    log.info(`loop stopped: ${result.stoppedBecause}`);
    if (!result.success) {
      throw new Error(`loop did not converge: ${result.stoppedBecause}`);
    }
    log.success("loop converged — build, run, and validation all passed");
  },
};

export const testingStage: Stage = {
  id: "testing",
  title: "Testing & Repair",
  optional: true,
  async run(ctx) {
    const bp = ctx.blueprint;
    if (!bp) throw new Error("testing requires a blueprint");
    const log = ctx.logger.child("testing");
    if (!ctx.flags.executeBuild) {
      log.warn("testing skipped in dry mode (no build executed)");
      return;
    }
    if (!bp.runCommands.test) {
      log.info("no test command declared in blueprint");
      return;
    }
    log.info(`test command available: \`${bp.runCommands.test}\` (executed within loop)`);
  },
};
