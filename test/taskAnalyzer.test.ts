import { test } from "node:test";
import assert from "node:assert/strict";
import { analyzeTask } from "../src/analysis/taskAnalyzer.js";

test("detects features incl. plural/suffix forms", () => {
  const t = analyzeTask("Build a food delivery web app with authentication, cart and payments");
  assert.equal(t.kind, "web-app");
  assert.ok(t.features.includes("authentication"), "authentication detected");
  assert.ok(t.features.includes("payments"), "payments detected");
  assert.ok(t.features.includes("ordering/cart"), "cart detected");
});

test("flags high design bar quality", () => {
  const t = analyzeTask("Create a premium 3D SaaS website");
  assert.ok(t.qualities.includes("high design bar"));
  assert.ok(t.features.includes("3D graphics"));
});

test("captures database constraint", () => {
  const t = analyzeTask("An API service backed by PostgreSQL");
  assert.equal(t.kind, "api-service");
  assert.ok(t.constraints.includes("database: PostgreSQL"));
});

test("simple landing page is low complexity", () => {
  const t = analyzeTask("A simple landing page for my portfolio");
  assert.ok(t.complexity === "trivial" || t.complexity === "small");
});
