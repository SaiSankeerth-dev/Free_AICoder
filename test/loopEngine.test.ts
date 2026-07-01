import { test } from "node:test";
import assert from "node:assert/strict";
import { LoopEngine, type LoopHooks } from "../src/loop/engine.js";
import { Logger } from "../src/core/logger.js";
import type { Blueprint } from "../src/blueprint/schema.js";

const silent = new Logger({ minLevel: "error" });

function bp(install: string, build: string): Blueprint {
  return {
    blueprintVersion: "1.0",
    name: "t",
    description: "",
    kind: "cli-tool",
    complexity: "trivial",
    architecture: "",
    stack: { language: "TypeScript", runtime: "Node.js" },
    dependencies: [],
    routes: [],
    api: [],
    database: { engine: "none", access: "none", entities: [] },
    runCommands: { install, build, start: "node -e 0" },
    files: [],
    constraints: [],
    qualities: [],
    createdAt: 0,
  };
}

const okHooks: LoopHooks = {
  async generate() {
    return "generated";
  },
  async repair() {
    throw new Error("should not be called");
  },
};

test("converges when all phases pass (real commands)", async () => {
  const engine = new LoopEngine(silent, okHooks, { maxIterations: 3 });
  const res = await engine.run(bp("node -e 0", "node -e 0"));
  assert.equal(res.success, true);
  assert.equal(res.iterations.length, 1);
});

test("stops honestly when build fails and repair cannot fix", async () => {
  let repairAttempts = 0;
  const hooks: LoopHooks = {
    async generate() {
      return "generated";
    },
    async repair() {
      repairAttempts++;
      throw new Error("no coding model");
    },
  };
  const engine = new LoopEngine(silent, hooks, { maxIterations: 4 });
  const res = await engine.run(bp("node -e 0", "node -e process.exit(1)"));
  assert.equal(res.success, false);
  // Repair failures are retried (not fatal), so the loop runs to the cap.
  assert.match(res.stoppedBecause, /retry limit/);
  assert.ok(repairAttempts >= 1, "repair was attempted");
});

test("never reports success on a failing build", async () => {
  const engine = new LoopEngine(silent, okHooks, { maxIterations: 1 });
  const res = await engine.run(bp("node -e 0", "node -e process.exit(2)"));
  assert.equal(res.success, false);
});

test("starts app, validates while up, then stops (run+validate as one unit)", async () => {
  let started = false;
  let stopped = false;
  let validatedWhileUp = false;
  const hooks: LoopHooks = {
    async generate() {
      return "gen";
    },
    async repair() {
      throw new Error("nope");
    },
    async startApp() {
      started = true;
      return {
        async stop() {
          stopped = true;
        },
      };
    },
    async validate() {
      validatedWhileUp = started && !stopped;
      return { phase: "validate", ok: true, detail: "ok" };
    },
  };
  const engine = new LoopEngine(silent, hooks, { maxIterations: 1 });
  const res = await engine.run(bp("node -e 0", "node -e 0"));
  assert.equal(res.success, true);
  assert.ok(validatedWhileUp, "validate ran while app was up");
  assert.ok(stopped, "app stopped after validation");
});

test("validation failure fails the loop even when build passes", async () => {
  let stopped = false;
  const hooks: LoopHooks = {
    async generate() {
      return "gen";
    },
    async repair() {
      throw new Error("cannot fix");
    },
    async startApp() {
      return {
        async stop() {
          stopped = true;
        },
      };
    },
    async validate() {
      return { phase: "validate", ok: false, detail: "console errors", diagnostics: "TypeError x" };
    },
  };
  const engine = new LoopEngine(silent, hooks, { maxIterations: 1 });
  const res = await engine.run(bp("node -e 0", "node -e 0"));
  assert.equal(res.success, false);
  assert.ok(stopped, "app stopped even though validation failed");
});
