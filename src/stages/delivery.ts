/**
 * Stage 12–14: GitHub, Deployment, Continuous Learning.
 *
 * GitHub and Deployment are outward-facing/irreversible, so they are gated:
 * they only run when explicitly allowed AND the build was actually verified.
 * Learning always runs — it records this run to improve future projects.
 */

import { mkdir, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { Stage } from "../core/types.js";
import { execCommand } from "../core/exec.js";
import { hasTool } from "../env/detector.js";

/** A successful build is a precondition for delivery (Core Principle). */
function buildVerified(ctx: Parameters<Stage["run"]>[0]): boolean {
  const loop = ctx.results.find((r) => r.stage === "loop-engineering");
  return ctx.flags.executeBuild && loop?.status === "ok";
}

export const githubStage: Stage = {
  id: "github",
  title: "GitHub",
  optional: true,
  shouldRun(ctx) {
    return ctx.flags.allowGithub && !!ctx.environment && hasTool(ctx.environment, "git");
  },
  async run(ctx) {
    const log = ctx.logger.child("github");
    if (!buildVerified(ctx)) {
      log.warn("skipping push: build not verified. Delivery requires a passing loop.");
      return;
    }
    // Initialize a local repo only; pushing requires explicit approval + remote.
    const init = await execCommand("git", ["init"], { cwd: ctx.workdir });
    if (init.code !== 0) {
      throw new Error(`git init failed: ${init.stderr}`);
    }
    log.success("local git repository initialized");
    log.info("push deferred: provide a remote and approve before AI_CODE pushes.");
  },
};

export const deploymentStage: Stage = {
  id: "deployment",
  title: "Deployment",
  optional: true,
  async run(ctx) {
    const log = ctx.logger.child("deployment");
    if (!buildVerified(ctx)) {
      log.warn("deployment recommendations withheld: build not verified.");
      return;
    }
    const bp = ctx.blueprint;
    const recs: string[] = [];
    if (bp?.stack.framework?.includes("Next")) recs.push("Vercel (first-class Next.js support)");
    if (bp?.stack.language === "Python") recs.push("Fly.io or Render (containerized FastAPI)");
    if (bp?.database.engine === "postgres") recs.push("Neon or Supabase for managed Postgres");
    if (recs.length === 0) recs.push("Containerize with Docker; deploy to any container host");
    log.info("deployment options:\n- " + recs.join("\n- "));
    log.info("deployment requires user approval before execution.");
  },
};

/**
 * Continuous Learning. Appends a record of this run (prompt, blueprint summary,
 * stage outcomes) to a local learning log so future projects benefit. Records
 * patterns and outcomes — never copies generated code.
 */
export const learningStage: Stage = {
  id: "learning",
  title: "Continuous Learning",
  async run(ctx) {
    const log = ctx.logger.child("learning");
    const home = path.join(os.homedir(), ".aicode");
    await mkdir(home, { recursive: true });
    const file = path.join(home, "learning.jsonl");

    const record = {
      at: new Date().toISOString(),
      prompt: ctx.prompt,
      kind: ctx.task?.kind,
      complexity: ctx.task?.complexity,
      stack: ctx.blueprint?.stack.language + "/" + (ctx.blueprint?.stack.framework ?? ctx.blueprint?.stack.runtime),
      models: ctx.models
        ? Object.fromEntries(Object.entries(ctx.models.assignments).map(([r, a]) => [r, a.model.id]))
        : undefined,
      mcp: ctx.mcp?.map((m) => m.name),
      outcomes: ctx.results.map((r) => ({ stage: r.stage, status: r.status })),
      executed: ctx.flags.executeBuild,
    };

    let existing = "";
    try {
      existing = await readFile(file, "utf8");
    } catch {
      /* first run */
    }
    await writeFile(file, existing + JSON.stringify(record) + "\n", "utf8");
    log.success(`run recorded → ${file}`);
  },
};
