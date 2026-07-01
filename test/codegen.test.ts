import { test } from "node:test";
import assert from "node:assert/strict";
import { stripFences, parseFileBlocks, relevantFiles } from "../src/llm/codegen.js";

test("stripFences removes a single fenced block", () => {
  const input = "```ts\nexport const x = 1;\n```";
  assert.equal(stripFences(input), "export const x = 1;");
});

test("stripFences leaves bare content untouched", () => {
  assert.equal(stripFences("plain text\nline2"), "plain text\nline2");
});

test("parseFileBlocks extracts path-labeled blocks", () => {
  const text = [
    "FILE: src/a.ts",
    "```ts",
    "export const a = 1;",
    "```",
    "FILE: src/b.ts",
    "```",
    "export const b = 2;",
    "```",
  ].join("\n");
  const blocks = parseFileBlocks(text);
  assert.equal(blocks.length, 2);
  assert.equal(blocks[0]!.path, "src/a.ts");
  assert.match(blocks[0]!.content, /a = 1/);
  assert.equal(blocks[1]!.path, "src/b.ts");
});

test("parseFileBlocks returns empty when no blocks", () => {
  assert.equal(parseFileBlocks("no files here").length, 0);
});

test("stripFences extracts the largest block when prose surrounds it", () => {
  const text = "Here is the file:\n```ts\nexport const big = 1234567890;\n```\nThanks!";
  assert.equal(stripFences(text), "export const big = 1234567890;");
});

test("relevantFiles puts the named file first but includes siblings for cross-file fixes", () => {
  const paths = ["package.json", "tsconfig.json", "src/cli.ts", "src/index.ts"];
  const diag = "src/cli.ts(4,10): error TS2724: no exported member 'printRandomQuote'.";
  const picked = relevantFiles(diag, paths);
  assert.equal(picked[0], "src/cli.ts", "named file first");
  assert.ok(picked.includes("src/index.ts"), "sibling code included so export name is visible");
});

test("relevantFiles falls back to config + code when none named", () => {
  const paths = ["package.json", "tsconfig.json", "src/cli.ts", "README.md"];
  const picked = relevantFiles("generic build failure", paths, 4);
  assert.ok(picked.includes("package.json"));
  assert.ok(picked.includes("src/cli.ts"));
  assert.ok(!picked.includes("README.md"));
});
