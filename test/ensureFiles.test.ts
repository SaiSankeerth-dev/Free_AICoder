import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, readFile, mkdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { CodegenHooks } from "../src/llm/codegen.js";
import { judgeScreenshot } from "../src/loop/vision.js";
import { Logger } from "../src/core/logger.js";
import type { Blueprint } from "../src/blueprint/schema.js";
import type { LlmProvider } from "../src/llm/provider.js";

const silent = new Logger({ minLevel: "error" });

const fakeProvider: LlmProvider = {
  id: "fake",
  model: "fake-1",
  async available() {
    return true;
  },
  async complete() {
    return { text: "export const generated = true;", model: "fake-1", provider: "fake" };
  },
};

function bp(files: Blueprint["files"]): Blueprint {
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
    runCommands: { install: "i", build: "b", start: "s" },
    files,
    constraints: [],
    qualities: [],
    createdAt: 0,
  };
}

test("ensureFiles regenerates only missing/empty files", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "aicode-ef-"));
  await mkdir(path.join(dir, "src"), { recursive: true });
  // a.ts present with real content; b.ts missing.
  await writeFile(path.join(dir, "src/a.ts"), "export const a = 1;\n");

  const codegen = new CodegenHooks(silent, fakeProvider, fakeProvider);
  const note = await codegen.ensureFiles(
    bp([
      { path: "src/a.ts", purpose: "present" },
      { path: "src/b.ts", purpose: "missing" },
    ]),
    dir,
  );

  assert.ok(note, "reported regeneration");
  assert.match(note!, /b\.ts/);
  // a.ts untouched.
  assert.equal(await readFile(path.join(dir, "src/a.ts"), "utf8"), "export const a = 1;\n");
  // b.ts now created with model content.
  assert.match(await readFile(path.join(dir, "src/b.ts"), "utf8"), /generated/);
});

test("ensureFiles returns null when nothing is missing", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "aicode-ef-"));
  await mkdir(path.join(dir, "src"), { recursive: true });
  await writeFile(path.join(dir, "src/a.ts"), "export const a = 1;\n");
  const codegen = new CodegenHooks(silent, fakeProvider, fakeProvider);
  const note = await codegen.ensureFiles(bp([{ path: "src/a.ts", purpose: "present" }]), dir);
  assert.equal(note, null);
});

test("judgeScreenshot returns null for a missing image (never blocks build)", async () => {
  const v = await judgeScreenshot("C:/nonexistent/shot.png", "a galaxy site");
  assert.equal(v, null);
});
