import { test } from "node:test";
import assert from "node:assert/strict";
import { deriveProjectName, uniqueProjectName, projectKeywords } from "../src/workspace/naming.js";
import { mkdtemp, mkdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

test("deriveProjectName extracts intent as kebab-case", () => {
  assert.equal(deriveProjectName("Build a futuristic AI Galaxy website"), "ai-galaxy");
  assert.equal(deriveProjectName("Create an Expense Tracker"), "expense-tracker");
  assert.equal(deriveProjectName("Build a Food Delivery App"), "food-delivery");
  assert.equal(deriveProjectName("Create a Portfolio Website"), "portfolio");
  assert.equal(deriveProjectName("Build a Notes App"), "notes-app");
});

test("deriveProjectName drops tech/stack words", () => {
  const name = deriveProjectName("Build a React + TypeScript + Vite weather app");
  assert.equal(name, "weather-app");
});

test("deriveProjectName falls back to 'project' when no intent words remain", () => {
  assert.equal(deriveProjectName("please build it for me"), "project");
  // A lone generic noun is kept as the name.
  assert.equal(deriveProjectName("build the app"), "app");
});

test("projectKeywords returns the name components", () => {
  assert.deepEqual(projectKeywords("Create an Expense Tracker"), ["expense", "tracker"]);
});

test("uniqueProjectName appends -v2/-v3 on collision", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "aicode-proj-"));
  assert.equal(await uniqueProjectName(root, "portfolio"), "portfolio");
  await mkdir(path.join(root, "portfolio"));
  assert.equal(await uniqueProjectName(root, "portfolio"), "portfolio-v2");
  await mkdir(path.join(root, "portfolio-v2"));
  assert.equal(await uniqueProjectName(root, "portfolio"), "portfolio-v3");
});
