/**
 * Capability analysis. Turns a raw EnvironmentReport into a judgment about
 * what the host can realistically do: can it run local AI models, can it build
 * the requested project tier, and should AI_CODE prefer cloud models instead
 * of attempting an unreliable local build.
 *
 * Per the vision: "If the project exceeds the device's capabilities, it should
 * recommend or switch to stronger free cloud models instead of attempting an
 * unreliable build."
 */

import type { ProjectComplexity, TaskAnalysis } from "../core/types.js";
import { hasTool, type EnvironmentReport } from "./detector.js";

export type ComputeTier = "constrained" | "modest" | "capable" | "workstation";

export interface CapabilityReport {
  /** 0..100 coarse score of raw local horsepower. */
  score: number;
  tier: ComputeTier;
  /** Can the host plausibly run a local LLM for real work? */
  canRunLocalModels: boolean;
  /** Should we prefer cloud models over local for this project? */
  preferCloud: boolean;
  /** Human-readable reasons behind the recommendation. */
  reasons: string[];
}

function scoreHost(env: EnvironmentReport): { score: number; reasons: string[] } {
  const reasons: string[] = [];
  let score = 0;

  // Memory is the dominant constraint for local LLM inference.
  const mem = env.host.totalMemGb;
  if (mem >= 32) {
    score += 45;
    reasons.push(`${mem}GB RAM: ample for mid-size local models`);
  } else if (mem >= 16) {
    score += 30;
    reasons.push(`${mem}GB RAM: small local models only`);
  } else if (mem >= 8) {
    score += 15;
    reasons.push(`${mem}GB RAM: local inference will be tight`);
  } else {
    reasons.push(`${mem}GB RAM: too low for reliable local inference`);
  }

  // CPU cores help builds and CPU-bound inference.
  const cores = env.host.cpus;
  if (cores >= 12) {
    score += 30;
    reasons.push(`${cores} cores: strong parallel builds`);
  } else if (cores >= 8) {
    score += 22;
    reasons.push(`${cores} cores: solid`);
  } else if (cores >= 4) {
    score += 12;
    reasons.push(`${cores} cores: adequate`);
  } else {
    score += 4;
    reasons.push(`${cores} cores: limited`);
  }

  // A local model runtime with at least one pulled model is a real asset.
  const ollama = env.localModels.find((r) => r.name === "ollama");
  if (ollama?.present && ollama.models.length > 0) {
    score += 25;
    reasons.push(`ollama present with ${ollama.models.length} model(s)`);
  } else if (ollama?.present) {
    score += 10;
    reasons.push(`ollama installed but no models pulled`);
  }

  return { score: Math.min(100, score), reasons };
}

function tierFor(score: number): ComputeTier {
  if (score >= 80) return "workstation";
  if (score >= 55) return "capable";
  if (score >= 30) return "modest";
  return "constrained";
}

/** Rough RAM floor (GB) to even attempt local models for a complexity tier. */
const RAM_FLOOR: Record<ProjectComplexity, number> = {
  trivial: 8,
  small: 16,
  medium: 32,
  large: 48,
};

export function analyzeCapability(
  env: EnvironmentReport,
  task?: TaskAnalysis,
): CapabilityReport {
  const { score, reasons } = scoreHost(env);
  const tier = tierFor(score);

  const ollama = env.localModels.find((r) => r.name === "ollama");
  const canRunLocalModels = !!ollama?.present && ollama.models.length > 0 && env.host.totalMemGb >= 8;

  const complexity: ProjectComplexity = task?.complexity ?? "medium";
  const floor = RAM_FLOOR[complexity];
  let preferCloud = false;

  if (!canRunLocalModels) {
    preferCloud = true;
    reasons.push("no usable local model runtime → cloud");
  } else if (env.host.totalMemGb < floor) {
    preferCloud = true;
    reasons.push(
      `project complexity '${complexity}' wants ~${floor}GB RAM, host has ${env.host.totalMemGb}GB → cloud for reliability`,
    );
  } else {
    reasons.push(`local models viable for '${complexity}' project`);
  }

  if (!hasTool(env, "git")) reasons.push("git missing: version control + GitHub stage will be skipped");

  return { score, tier, canRunLocalModels, preferCloud, reasons };
}
