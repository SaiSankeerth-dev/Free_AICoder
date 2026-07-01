import { test } from "node:test";
import assert from "node:assert/strict";
import { nodePackageJson, pythonRequirements, renderManifest, isManifestPath } from "../src/blueprint/manifest.js";
import { analyzeTask } from "../src/analysis/taskAnalyzer.js";
import { generateBlueprint } from "../src/blueprint/generator.js";
import type { EnvironmentReport } from "../src/env/detector.js";

const env: EnvironmentReport = {
  host: { platform: "win32", arch: "x64", cpus: 8, cpuModel: "x", totalMemGb: 32, freeMemGb: 16 },
  tools: [
    { name: "node", present: true },
    { name: "python", present: true },
  ],
  localModels: [],
  detectedAt: 0,
};

test("isManifestPath matches the right file per language", () => {
  assert.equal(isManifestPath("package.json", "TypeScript"), true);
  assert.equal(isManifestPath("src/app.tsx", "TypeScript"), false);
  assert.equal(isManifestPath("requirements.txt", "Python"), true);
  assert.equal(isManifestPath("package.json", "Python"), false);
});

test("nodePackageJson is valid JSON with deterministic deps + scripts", () => {
  const task = analyzeTask("a Vite + React site with a 3D galaxy");
  const bp = generateBlueprint(task, env);
  const pkg = JSON.parse(nodePackageJson(bp));
  assert.equal(pkg.scripts.dev, "vite");
  assert.equal(pkg.scripts.build, "vite build");
  assert.ok(pkg.dependencies.react, "react present");
  assert.ok(pkg.devDependencies.vite, "vite is a dev dep");
  // No invented deps: every key came from the blueprint.
  const all = { ...pkg.dependencies, ...pkg.devDependencies };
  for (const name of Object.keys(all)) {
    assert.ok(bp.dependencies.some((d) => d.name === name), `${name} is in blueprint`);
  }
});

test("renderManifest returns null for non-manifest files", () => {
  const task = analyzeTask("a Vite React site");
  const bp = generateBlueprint(task, env);
  assert.equal(renderManifest(bp, "src/App.tsx"), null);
  assert.ok(renderManifest(bp, "package.json")!.includes("\"react\""));
});

test("pythonRequirements renders name+version lines", () => {
  const task = analyzeTask("a Python FastAPI REST API service backed by PostgreSQL");
  const bp = generateBlueprint(task, env);
  assert.equal(bp.stack.language, "Python");
  const reqs = pythonRequirements(bp);
  assert.ok(reqs.includes("fastapi"));
});
