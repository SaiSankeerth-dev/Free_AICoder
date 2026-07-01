/**
 * Agent Selection stage. Loads the vendored specialist agent library and
 * selects a roster for the blueprint. The roster steers Multi-Agent
 * Engineering: each generated file is authored under the persona of the most
 * relevant specialist (see agentForFile). Runs after blueprint generation.
 */

import type { Stage } from "../core/types.js";
import { AgentRegistry } from "../agents/registry.js";
import { selectRoster } from "../agents/selector.js";

export const agentSelectionStage: Stage = {
  id: "agent-selection",
  title: "Agent Selection",
  optional: true,
  async run(ctx) {
    if (!ctx.blueprint) throw new Error("agent selection requires a blueprint");
    const log = ctx.logger.child("agent-selection");

    const registry = await AgentRegistry.load();
    log.info(`loaded ${registry.size} agents across ${registry.divisionsList().length} divisions`);

    const roster = selectRoster(registry, ctx.blueprint);
    ctx.roster = roster;
    for (const r of roster) {
      log.info(`${r.role.padEnd(11)} → ${r.agent.emoji ?? ""} ${r.agent.name} (${r.agent.slug})`);
    }
    if (roster.length === 0) log.warn("no agents matched — engineering will use the generic persona");
  },
};
