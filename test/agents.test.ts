import { test } from "node:test";
import assert from "node:assert/strict";
import { parseAgentFile } from "../src/agents/loader.js";
import { AgentRegistry } from "../src/agents/registry.js";
import { selectRoster, agentForFile } from "../src/agents/selector.js";
import type { Blueprint } from "../src/blueprint/schema.js";

const SAMPLE = `---
name: Backend Architect
description: Builds scalable systems
color: blue
emoji: 🏗️
vibe: holds it up
---

# Body
You are Backend Architect.`;

test("parseAgentFile reads frontmatter + body", () => {
  const a = parseAgentFile(SAMPLE, "/x/engineering-backend-architect.md", "engineering");
  assert.ok(a);
  assert.equal(a!.name, "Backend Architect");
  assert.equal(a!.slug, "engineering-backend-architect");
  assert.equal(a!.division, "engineering");
  assert.match(a!.systemPrompt, /You are Backend Architect/);
});

test("parseAgentFile returns null without frontmatter", () => {
  assert.equal(parseAgentFile("# just a doc", "/x/playbook.md", "strategy"), null);
});

function bp(partial: Partial<Blueprint>): Blueprint {
  return {
    blueprintVersion: "1.0",
    name: "t",
    description: "",
    kind: "web-app",
    complexity: "medium",
    architecture: "",
    stack: { language: "TypeScript", runtime: "Node.js" },
    dependencies: [],
    routes: [],
    api: [{ method: "POST", path: "/api/x", purpose: "" }],
    database: { engine: "sqlite", access: "prisma", entities: [] },
    runCommands: { install: "i", build: "b", start: "s" },
    files: [],
    constraints: [],
    qualities: [],
    createdAt: 0,
    ...partial,
  };
}

test("selectRoster resolves real specialists from the vendored library", async () => {
  const reg = await AgentRegistry.load();
  assert.ok(reg.size > 100, "library loaded");
  const roster = selectRoster(reg, bp({}));
  const roles = roster.map((r) => r.role);
  assert.ok(roles.includes("architect"));
  assert.ok(roles.includes("backend"));
  assert.ok(roles.includes("database"));
  assert.ok(roles.includes("frontend"));
  for (const r of roster) assert.ok(r.agent.systemPrompt.length > 0, `${r.role} has a prompt`);
});

test("agentForFile routes file types to the right specialist", async () => {
  const reg = await AgentRegistry.load();
  const roster = selectRoster(reg, bp({}));
  assert.equal(agentForFile(roster, "app/page.tsx")?.role, "frontend");
  assert.equal(agentForFile(roster, "prisma/schema.prisma")?.role, "database");
  assert.equal(agentForFile(roster, "app/api/auth/route.ts")?.role, "backend");
});
