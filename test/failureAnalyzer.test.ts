import { test } from "node:test";
import assert from "node:assert/strict";
import { analyzeFailures } from "../src/loop/failureAnalyzer.js";
import type { PhaseOutcome } from "../src/loop/engine.js";

function f(phase: PhaseOutcome["phase"], detail: string, diagnostics?: string): PhaseOutcome {
  return { phase, ok: false, detail, diagnostics };
}

test("build TS error → build category, architect role", () => {
  const a = analyzeFailures([f("build", "`npm run build` → exit 1", "src/App.tsx(4,10): error TS2724: no exported member")]);
  assert.equal(a.primary, "build");
  assert.equal(a.role, "architect");
});

test("requirement coverage failure → requirement category, frontend role", () => {
  const a = analyzeFailures([f("validate", "requirement coverage 3/7 (42%) below 80% threshold", "Missing required sections: Pricing, FAQ")]);
  assert.equal(a.primary, "requirement");
  assert.equal(a.role, "frontend");
  assert.match(a.guidance, /MISSING/);
});

test("network failure → network category, backend role", () => {
  const a = analyzeFailures([f("validate", "1 console/runtime/network error(s)", "network: script failed http://x/app.js")]);
  assert.ok(a.categories.includes("network"));
});

test("install failure prioritized over later categories", () => {
  const a = analyzeFailures([
    f("install", "`npm install` → exit 1", "npm ERR! ERESOLVE"),
    f("build", "build", "error TS1"),
  ]);
  assert.equal(a.primary, "install");
  assert.equal(a.role, "deployment");
});

test("unknown failure falls back", () => {
  const a = analyzeFailures([f("generate", "something weird", "")]);
  assert.equal(a.primary, "unknown");
});
