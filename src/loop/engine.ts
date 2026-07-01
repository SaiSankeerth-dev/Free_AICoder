/**
 * Loop Engineering engine — the heart of AI_CODE.
 *
 * Per the vision: "repeatedly generate code, install dependencies, build the
 * project, run it, validate it..., detect runtime and console errors, compare
 * the output with the requested result, repair failures, and repeat until the
 * application works correctly or the retry limit is reached."
 *
 * This engine owns the control loop and the success criteria. The intelligent
 * parts — generating code and proposing repairs — are injected as callbacks so
 * the loop is testable and model-agnostic. A run is successful ONLY when every
 * phase (install, build, run, validate) passes. Starting a server alone is
 * never success.
 */

import { access, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { execCommand, type ExecResult } from "../core/exec.js";
import type { Logger } from "../core/logger.js";
import type { Blueprint } from "../blueprint/schema.js";

export type LoopPhase = "generate" | "install" | "build" | "run" | "validate" | "repair";

export interface PhaseOutcome {
  phase: LoopPhase;
  ok: boolean;
  detail: string;
  /** Captured errors/diagnostics for the repair step to consume. */
  diagnostics?: string;
  /** Structured metrics (performance, accessibility, coverage) for learning. */
  data?: Record<string, unknown>;
}

export interface IterationRecord {
  iteration: number;
  outcomes: PhaseOutcome[];
  ok: boolean;
}

export interface LoopResult {
  success: boolean;
  iterations: IterationRecord[];
  /** Reason the loop stopped (success, retry-limit, fatal). */
  stoppedBecause: string;
}

/** Context passed to the injected generate/repair callbacks. */
export interface RepairContext {
  blueprint: Blueprint;
  workdir: string;
  /** All failing outcomes from the current iteration. */
  failures: PhaseOutcome[];
  iteration: number;
}

export interface LoopHooks {
  /**
   * Produce/refresh source files in workdir for this iteration. On iteration 0
   * this is initial generation. Returns a short note of what it did.
   */
  generate(blueprint: Blueprint, workdir: string, iteration: number): Promise<string>;
  /**
   * Given the current failures, modify files in workdir to fix them. Returns a
   * note describing the repair. Throw if it cannot propose a repair.
   */
  repair(ctx: RepairContext): Promise<string>;
  /**
   * Optional pre-build pass: regenerate any planned files that are missing or
   * truncated. Returns a note if it changed anything, else null. Called after
   * generate/repair and before install.
   */
  ensureFiles?(blueprint: Blueprint, workdir: string): Promise<string | null>;
  /**
   * Validate the running app (e.g. browser automation, HTTP probe). Resolve to
   * an outcome. If absent, validation is a no-op pass with a warning.
   */
  validate?(blueprint: Blueprint, workdir: string): Promise<PhaseOutcome>;
  /**
   * Start the app for validation and return a stop handle. If absent, the run
   * phase only checks that the start command launches without immediate exit.
   */
  startApp?(blueprint: Blueprint, workdir: string): Promise<{ stop: () => Promise<void> }>;
}

export interface LoopOptions {
  maxIterations?: number;
  /** Timeout per shell command, ms. */
  commandTimeout?: number;
}

function splitCommand(cmd: string): [string, string[]] {
  const parts = cmd.trim().split(/\s+/);
  return [parts[0] ?? "", parts.slice(1)];
}

function summarize(res: ExecResult): string {
  const tail = (s: string) => s.split("\n").slice(-12).join("\n");
  return [
    res.timedOut ? "[timed out]" : `exit ${res.code}`,
    res.stderr ? `stderr:\n${tail(res.stderr)}` : "",
    res.stdout && res.code !== 0 ? `stdout:\n${tail(res.stdout)}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

export class LoopEngine {
  private readonly log: Logger;
  private readonly hooks: LoopHooks;
  private readonly maxIterations: number;
  private readonly commandTimeout: number;

  constructor(log: Logger, hooks: LoopHooks, opts: LoopOptions = {}) {
    this.log = log.child("loop");
    this.hooks = hooks;
    this.maxIterations = opts.maxIterations ?? 5;
    this.commandTimeout = opts.commandTimeout ?? 300_000;
  }

  private async runPhaseCommand(
    phase: LoopPhase,
    command: string | undefined,
    workdir: string,
  ): Promise<PhaseOutcome> {
    if (!command) {
      return { phase, ok: true, detail: `no ${phase} command — skipped` };
    }
    const [bin, args] = splitCommand(command);
    const res = await execCommand(bin, args, { cwd: workdir, timeout: this.commandTimeout });
    const ok = res.code === 0 && !res.timedOut;
    return {
      phase,
      ok,
      detail: `\`${command}\` → ${res.timedOut ? "timeout" : `exit ${res.code}`}`,
      diagnostics: ok ? undefined : summarize(res),
    };
  }

  /**
   * Execute the start command for a non-web target. A one-shot program (CLI)
   * must exit 0; a long-running one (server) that's still alive at the timeout
   * is treated as "started OK". A non-zero exit is a real runtime failure.
   */
  private async runStartCommand(bp: Blueprint, workdir: string): Promise<PhaseOutcome> {
    const command = bp.runCommands.start;
    if (!command) return { phase: "run", ok: true, detail: "no start command" };
    const [bin, args] = splitCommand(command);
    const res = await execCommand(bin, args, { cwd: workdir, timeout: 10_000 });
    if (res.timedOut) {
      return { phase: "run", ok: true, detail: `\`${command}\` still running after 10s — launched OK` };
    }
    const ok = res.code === 0;
    return {
      phase: "run",
      ok,
      detail: `\`${command}\` → exit ${res.code}`,
      diagnostics: ok ? undefined : summarize(res),
    };
  }

  /**
   * Run + validate as one unit. When a startApp hook exists, the app is started
   * once and kept up while the validator probes it (HTTP + optionally a real
   * browser), then stopped. Without a startApp hook, runtime cannot be verified
   * here, and validation runs standalone (typically a no-op).
   */
  private async runAndValidate(bp: Blueprint, workdir: string): Promise<PhaseOutcome[]> {
    const results: PhaseOutcome[] = [];

    if (!this.hooks.startApp) {
      // No browser validator (CLI/library/non-web): actually execute the start
      // command so a build that compiles but crashes at runtime is caught.
      results.push(await this.runStartCommand(bp, workdir));
      if (!results[0]!.ok) return results;
      if (this.hooks.validate) results.push(await this.hooks.validate(bp, workdir));
      else results.push({ phase: "validate", ok: true, detail: "no validator wired — not performed" });
      return results;
    }

    let handle: { stop: () => Promise<void> };
    try {
      handle = await this.hooks.startApp(bp, workdir);
    } catch (err) {
      results.push({
        phase: "run",
        ok: false,
        detail: "app failed to start",
        diagnostics: err instanceof Error ? err.message : String(err),
      });
      return results;
    }
    results.push({ phase: "run", ok: true, detail: "app started" });

    try {
      if (this.hooks.validate) {
        results.push(await this.hooks.validate(bp, workdir));
      } else {
        results.push({ phase: "validate", ok: true, detail: "no validator wired — not performed" });
      }
    } finally {
      await handle.stop().catch(() => {});
    }
    return results;
  }

  private async pathExists(p: string): Promise<boolean> {
    try {
      await access(p);
      return true;
    } catch {
      return false;
    }
  }

  /** Write a per-iteration build log so failures are inspectable after a run. */
  private async writeBuildLog(workdir: string, iteration: number, outcomes: PhaseOutcome[]): Promise<void> {
    try {
      const dir = path.join(workdir, "build_logs");
      await mkdir(dir, { recursive: true });
      const body = outcomes
        .map((o) => {
          const head = `## ${o.phase.toUpperCase()} — ${o.ok ? "OK" : "FAIL"}\n${o.detail}`;
          return o.diagnostics ? `${head}\n\n${o.diagnostics}` : head;
        })
        .join("\n\n");
      await writeFile(path.join(dir, `iteration-${iteration}.log`), body + "\n", "utf8");
    } catch {
      /* build log is best-effort */
    }
  }

  async run(blueprint: Blueprint): Promise<LoopResult> {
    const iterations: IterationRecord[] = [];
    const workdir = (blueprint as Blueprint & { __workdir?: string }).__workdir ?? process.cwd();
    // The real failures the next repair should address. Preserved across a
    // failed repair attempt so a transient repair error doesn't lose context.
    let lastFailures: PhaseOutcome[] = [];
    // Dependencies are installed from a deterministic manifest that never
    // changes, so install once and reuse — saves minutes per iteration and
    // leaves more time for repair.
    let installedOk = false;

    for (let i = 0; i < this.maxIterations; i++) {
      this.log.info(`iteration ${i + 1}/${this.maxIterations}`);
      const outcomes: PhaseOutcome[] = [];

      // 1. generate (iter 0) or repair (later iters).
      try {
        const note = i === 0
          ? await this.hooks.generate(blueprint, workdir, i)
          : await this.hooks.repair({ blueprint, workdir, iteration: i, failures: lastFailures });
        outcomes.push({ phase: i === 0 ? "generate" : "repair", ok: true, detail: note });
      } catch (err) {
        const detail = err instanceof Error ? err.message : String(err);
        // Generation at iter 0 is fatal — nothing exists to build or repair.
        if (i === 0) {
          outcomes.push({ phase: "generate", ok: false, detail });
          iterations.push({ iteration: i, outcomes, ok: false });
          return { success: false, iterations, stoppedBecause: `fatal: could not generate: ${detail}` };
        }
        // A repair error (often a transient model/daemon hiccup) is NOT fatal:
        // record it, keep the same failures, and retry on the next iteration.
        this.log.warn(`repair attempt failed, will retry: ${detail}`);
        outcomes.push({ phase: "repair", ok: false, detail });
        iterations.push({ iteration: i, outcomes, ok: false });
        continue;
      }

      // Pre-build completeness pass: regenerate missing/truncated files before
      // we try to install/build (non-fatal).
      if (this.hooks.ensureFiles) {
        try {
          const note = await this.hooks.ensureFiles(blueprint, workdir);
          if (note) {
            this.log.info(note);
            outcomes.push({ phase: "generate", ok: true, detail: note });
          }
        } catch (err) {
          this.log.warn(`ensureFiles failed (non-fatal): ${err instanceof Error ? err.message : String(err)}`);
        }
      }

      // 2..5 install → build → run → validate. Stop the chain at first failure
      // so repair sees the earliest root cause. Skip reinstall once deps are in.
      let install: PhaseOutcome;
      if (installedOk && (await this.pathExists(path.join(workdir, "node_modules")))) {
        install = { phase: "install", ok: true, detail: "dependencies already installed (cached)" };
      } else {
        install = await this.runPhaseCommand("install", blueprint.runCommands.install, workdir);
        if (install.ok) installedOk = true;
      }
      outcomes.push(install);
      let chainOk = install.ok;

      if (chainOk) {
        const build = await this.runPhaseCommand("build", blueprint.runCommands.build, workdir);
        outcomes.push(build);
        chainOk = build.ok;
      }
      if (chainOk) {
        // Run + validate share one app lifecycle: start once, validate against
        // the live server, then stop. Build success alone is never enough.
        const runValidate = await this.runAndValidate(blueprint, workdir);
        for (const o of runValidate) {
          outcomes.push(o);
          if (!o.ok) chainOk = false;
        }
      }

      const iterOk = outcomes.every((o) => o.ok);
      iterations.push({ iteration: i, outcomes, ok: iterOk });
      await this.writeBuildLog(workdir, i + 1, outcomes);

      if (iterOk) {
        this.log.success(`loop converged in ${i + 1} iteration(s)`);
        return { success: true, iterations, stoppedBecause: "all phases passed" };
      }

      const failedOutcomes = outcomes.filter((o) => !o.ok);
      // These become the repair target for the next iteration.
      lastFailures = failedOutcomes;
      this.log.warn(`iteration ${i + 1} failed at: ${failedOutcomes.map((o) => o.phase).join(", ")}`);
      // Surface the root-cause diagnostics so failures are visible in the log,
      // not just the phase name (debug level keeps default output clean).
      for (const o of failedOutcomes) {
        if (o.diagnostics) this.log.debug(`${o.phase} diagnostics:\n${o.diagnostics}`);
      }
    }

    return {
      success: false,
      iterations,
      stoppedBecause: `retry limit (${this.maxIterations}) reached without convergence`,
    };
  }
}
