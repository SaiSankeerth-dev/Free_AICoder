/**
 * Model selection. Picks the best model per role (reasoning, coding, docs,
 * debug) given the available catalog, the host capability judgment, and the
 * project complexity. Adapts: constrained hosts or complex projects lean on
 * cloud; capable hosts with local models can keep cheap roles local.
 */

import type { CapabilityReport } from "../env/capability.js";
import type { ProjectComplexity } from "../core/types.js";
import {
  CLOUD_MODELS,
  resolveLocalModels,
  type ModelRole,
  type ModelSpec,
} from "./registry.js";

export interface RoleAssignment {
  role: ModelRole;
  model: ModelSpec;
  reason: string;
}

export interface ModelSelection {
  assignments: Record<ModelRole, RoleAssignment>;
  /** True if any assignment used a local model. */
  usesLocal: boolean;
  notes: string[];
}

const ROLES: ModelRole[] = ["reasoning", "coding", "docs", "debug"];

/** Minimum model power we want for a given complexity, per role weight. */
const COMPLEXITY_FLOOR: Record<ProjectComplexity, number> = {
  trivial: 40,
  small: 55,
  medium: 70,
  large: 85,
};

interface Candidate {
  model: ModelSpec;
  /** Index of role within model.roles; lower = better fit. */
  fit: number;
}

function rankForRole(role: ModelRole, pool: ModelSpec[]): Candidate[] {
  return pool
    .filter((m) => m.roles.includes(role))
    .map((m) => ({ model: m, fit: m.roles.indexOf(role) }))
    .sort((a, b) => {
      // Best role fit first, then highest power, then lowest cost.
      if (a.fit !== b.fit) return a.fit - b.fit;
      if (a.model.power !== b.model.power) return b.model.power - a.model.power;
      return a.model.cost - b.model.cost;
    });
}

export interface SelectInput {
  capability: CapabilityReport;
  complexity: ProjectComplexity;
  /** Local model tags present on the host (from EnvironmentReport). */
  localTags: string[];
  /** When false, the platform has no cloud credentials/permission. */
  cloudAllowed?: boolean;
  /** Host RAM in GB, to gate local models that need more than is available. */
  hostRamGb: number;
}

export function selectModels(input: SelectInput): ModelSelection {
  const { capability, complexity, localTags, hostRamGb } = input;
  const cloudAllowed = input.cloudAllowed ?? true;
  const notes: string[] = [];

  const local = resolveLocalModels(localTags).filter((m) => m.ramGb <= hostRamGb);
  const cloud = cloudAllowed ? CLOUD_MODELS : [];
  const pool = [...cloud, ...local];

  if (pool.length === 0) {
    throw new Error(
      "No models available: cloud disabled and no usable local models. Enable cloud access or pull a local model.",
    );
  }

  const floor = COMPLEXITY_FLOOR[complexity];
  const assignments = {} as Record<ModelRole, RoleAssignment>;

  for (const role of ROLES) {
    const ranked = rankForRole(role, pool);
    if (ranked.length === 0) {
      // Fall back to the overall most powerful model.
      const fallback = [...pool].sort((a, b) => b.power - a.power)[0]!;
      assignments[role] = {
        role,
        model: fallback,
        reason: `no specialist for '${role}', using strongest model ${fallback.label}`,
      };
      continue;
    }

    // Prefer local for cheap roles (docs) when capable and it clears the floor.
    const localPick = ranked.find((c) => c.model.hosting === "local");
    const wantLocal =
      !capability.preferCloud &&
      (role === "docs" || complexity === "trivial") &&
      localPick &&
      localPick.model.power >= floor - 15;

    const chosen = wantLocal ? localPick! : ranked[0]!;

    let reason = `best ${role} fit: ${chosen.model.label} (power ${chosen.model.power})`;
    if (chosen.model.power < floor) {
      reason += `; below complexity floor ${floor} — consider cloud`;
      notes.push(`'${role}' model under floor for '${complexity}' project`);
    }
    if (wantLocal) reason += "; kept local to save cost";

    assignments[role] = { role, model: chosen.model, reason };
  }

  const usesLocal = Object.values(assignments).some((a) => a.model.hosting === "local");
  if (capability.preferCloud && usesLocal) {
    notes.push("capability advised cloud but a local model was still selected for some role");
  }

  return { assignments, usesLocal, notes };
}
