/**
 * Stage 3–6: Environment Analysis, Capability Analysis, Model Selection,
 * MCP Discovery.
 */

import type { McpRecommendation, Stage } from "../core/types.js";
import { detectEnvironment, hasTool } from "../env/detector.js";
import { analyzeCapability } from "../env/capability.js";
import { selectModels } from "../models/selector.js";

export const environmentAnalysisStage: Stage = {
  id: "environment-analysis",
  title: "Environment Analysis",
  async run(ctx) {
    const env = await detectEnvironment();
    ctx.environment = env;
    const present = env.tools.filter((t) => t.present).map((t) => t.name);
    const log = ctx.logger.child("environment-analysis");
    log.info(`host: ${env.host.cpus} cores, ${env.host.totalMemGb}GB RAM, ${env.host.platform}/${env.host.arch}`);
    log.info(`tools present: ${present.join(", ") || "none"}`);
    const ollama = env.localModels.find((r) => r.name === "ollama");
    if (ollama?.present) log.info(`ollama models: ${ollama.models.join(", ") || "none pulled"}`);
  },
};

export const capabilityAnalysisStage: Stage = {
  id: "capability-analysis",
  title: "Capability Analysis",
  async run(ctx) {
    if (!ctx.environment) throw new Error("capability analysis requires environment report");
    const cap = analyzeCapability(ctx.environment, ctx.task);
    ctx.capability = cap;
    const log = ctx.logger.child("capability-analysis");
    log.info(`score=${cap.score} tier=${cap.tier} preferCloud=${cap.preferCloud}`);
    log.debug("reasons:\n- " + cap.reasons.join("\n- "));
  },
};

export const modelSelectionStage: Stage = {
  id: "model-selection",
  title: "Model Selection",
  async run(ctx) {
    if (!ctx.environment || !ctx.capability) throw new Error("model selection requires environment + capability");
    const ollama = ctx.environment.localModels.find((r) => r.name === "ollama");
    const selection = selectModels({
      capability: ctx.capability,
      complexity: ctx.task?.complexity ?? "medium",
      localTags: ollama?.models ?? [],
      hostRamGb: ctx.environment.host.totalMemGb,
      cloudAllowed: true,
    });
    ctx.models = selection;
    const log = ctx.logger.child("model-selection");
    for (const [role, a] of Object.entries(selection.assignments)) {
      log.info(`${role.padEnd(10)} → ${a.model.label} [${a.model.hosting}]`);
    }
    if (selection.notes.length) log.warn(selection.notes.join("; "));
  },
};

/**
 * MCP Discovery. Recommends MCP servers that add measurable value for THIS
 * project. Heuristic for now (the MCP Marketplace query is a future seam).
 * Servers needing elevated permissions are flagged for user approval.
 */
export const mcpDiscoveryStage: Stage = {
  id: "mcp-discovery",
  title: "MCP Discovery",
  optional: true,
  async run(ctx) {
    const task = ctx.task;
    const env = ctx.environment;
    const recs: McpRecommendation[] = [];

    const isWeb = task?.kind === "web-app" || task?.kind === "web-site" || task?.kind === "api-service";
    if (isWeb) {
      recs.push({
        name: "playwright",
        purpose: "Browser automation for loop-engineering validation",
        rationale: "Lets the loop open the running app, capture console/runtime errors, and compare output to intent.",
        requiresApproval: false,
        value: 0.95,
      });
    }
    if (env && hasTool(env, "git") && hasTool(env, "gh")) {
      recs.push({
        name: "github",
        purpose: "Repository creation, push, PRs",
        rationale: "Enables the GitHub delivery stage once the build is verified.",
        requiresApproval: true,
        value: 0.8,
      });
    }
    recs.push({
      name: "filesystem",
      purpose: "Scoped local file access for generation",
      rationale: "Core to writing/reading the generated project safely within the workdir.",
      requiresApproval: true,
      value: 0.7,
    });
    if (task?.qualities.includes("high design bar") || task?.features.includes("AI features")) {
      recs.push({
        name: "firecrawl",
        purpose: "Documentation + inspiration research",
        rationale: "Fetches official docs and design references during the research stage.",
        requiresApproval: false,
        value: 0.6,
      });
    }

    recs.sort((a, b) => b.value - a.value);
    ctx.mcp = recs;

    const log = ctx.logger.child("mcp-discovery");
    for (const r of recs) {
      log.info(`${r.name} (value ${r.value})${r.requiresApproval ? " — needs approval" : ""}: ${r.purpose}`);
    }
  },
};
