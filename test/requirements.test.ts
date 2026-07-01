import { test } from "node:test";
import assert from "node:assert/strict";
import { extractRequirements, computeCoverage, REQUIREMENTS } from "../src/loop/requirements.js";

test("extractRequirements picks the features named in the prompt", () => {
  const reqs = extractRequirements(
    "a 3D galaxy site with a hero, pricing, FAQ, portfolio, contact form and glassmorphism",
  );
  const ids = reqs.map((r) => r.id);
  for (const id of ["hero", "pricing", "faq", "portfolio", "contact", "threeD", "glass"]) {
    assert.ok(ids.includes(id), `expected ${id}`);
  }
});

test("extractRequirements returns nothing for an unrelated prompt", () => {
  const reqs = extractRequirements("a command line tool that sorts numbers");
  // No UI sections requested.
  assert.ok(!reqs.some((r) => r.id === "pricing"));
});

test("computeCoverage reports covered/missing and ratio", () => {
  const reqs = REQUIREMENTS.filter((r) => ["hero", "pricing", "faq", "portfolio", "contact"].includes(r.id));
  const flags = { hero: true, pricing: true, faq: true, portfolio: false, contact: false };
  const cov = computeCoverage(reqs, flags);
  assert.equal(cov.total, 5);
  assert.equal(cov.covered.length, 3);
  assert.equal(cov.missing.length, 2);
  assert.ok(Math.abs(cov.ratio - 0.6) < 1e-9);
});

test("computeCoverage is 100% when nothing was required", () => {
  assert.equal(computeCoverage([], {}).ratio, 1);
});
