import { test } from "node:test";
import assert from "node:assert/strict";
import { planRepairs } from "../src/repair/planner.js";
import { selectSpecialists, SPECIALISTS } from "../src/repair/specialists.js";
import type { RepairProposal } from "../src/repair/types.js";

function prop(p: Partial<RepairProposal>): RepairProposal {
  return {
    agent: p.agent ?? "Build Agent",
    role: p.role ?? "architect",
    category: p.category ?? "build",
    rootCause: p.rootCause ?? "x",
    filesAffected: p.filesAffected ?? [],
    proposedFix: p.proposedFix ?? "fix",
    confidence: p.confidence ?? 0.5,
  };
}

test("selectSpecialists picks agents matching the categories, bounded", () => {
  const specs = selectSpecialists(["build", "requirement"], 6);
  const names = specs.map((s) => s.name);
  assert.ok(names.includes("Build Agent"));
  assert.ok(names.includes("Testing Agent"));
  // Bounded.
  assert.ok(selectSpecialists(["build", "runtime", "network", "visual", "requirement"], 2).length === 2);
});

test("all 8 specialists exist", () => {
  assert.equal(SPECIALISTS.length, 8);
});

test("planner merges proposals sharing a file and ranks by confidence", () => {
  const plan = planRepairs([
    prop({ agent: "A", filesAffected: ["src/App.tsx"], confidence: 0.6 }),
    prop({ agent: "B", filesAffected: ["src/App.tsx", "src/Hero.tsx"], confidence: 0.8 }),
    prop({ agent: "C", filesAffected: ["src/Footer.tsx"], confidence: 0.9 }),
  ]);
  // App+Hero merge into one step (shared App.tsx); Footer separate.
  assert.equal(plan.steps.length, 2);
  // Highest confidence first.
  assert.ok(plan.steps[0]!.confidence >= plan.steps[1]!.confidence);
  assert.ok(plan.files.includes("src/App.tsx") && plan.files.includes("src/Footer.tsx"));
});

test("planner drops low-confidence and fileless proposals", () => {
  const plan = planRepairs([
    prop({ filesAffected: [], confidence: 0.9 }),
    prop({ filesAffected: ["a.ts"], confidence: 0.1 }),
  ]);
  assert.equal(plan.steps.length, 0);
});

test("agreement boosts confidence when multiple agents target same files", () => {
  const plan = planRepairs([
    prop({ agent: "A", filesAffected: ["x.ts"], confidence: 0.6 }),
    prop({ agent: "B", filesAffected: ["x.ts"], confidence: 0.6 }),
  ]);
  assert.equal(plan.steps.length, 1);
  assert.ok(plan.steps[0]!.confidence > 0.6, "agreement nudges confidence up");
  assert.deepEqual(plan.steps[0]!.agents.sort(), ["A", "B"]);
});
