/**
 * Repair Planner. Compares every specialist proposal, removes duplicates, ranks
 * them by confidence and expected impact, and produces a single repair plan.
 *
 * Proposals that target overlapping files are merged into one step (so the
 * worker rewrites a coherent set together). Steps are ordered by confidence,
 * then by impact (number of files), so the worker fixes the highest-value,
 * highest-confidence changes first.
 */

import type { RepairPlan, RepairProposal, RepairStep } from "./types.js";

/** Minimum confidence for a proposal to be considered. */
const CONFIDENCE_FLOOR = 0.2;

function uniq<T>(arr: T[]): T[] {
  return [...new Set(arr)];
}

export function planRepairs(proposals: RepairProposal[]): RepairPlan {
  const usable = proposals.filter((p) => p.confidence >= CONFIDENCE_FLOOR && p.filesAffected.length > 0);

  // Group proposals that share at least one affected file (union-find-ish).
  const groups: RepairProposal[][] = [];
  for (const p of usable) {
    const target = groups.find((g) => g.some((q) => q.filesAffected.some((f) => p.filesAffected.includes(f))));
    if (target) target.push(p);
    else groups.push([p]);
  }

  const steps: RepairStep[] = groups.map((group) => {
    const files = uniq(group.flatMap((p) => p.filesAffected));
    const agents = uniq(group.map((p) => p.agent));
    // Confidence: max single confidence, nudged up when multiple agents agree.
    const maxConf = Math.max(...group.map((p) => p.confidence));
    const agreement = Math.min(0.15, (group.length - 1) * 0.05);
    const confidence = Math.min(1, maxConf + agreement);
    const instruction = group
      .map((p) => `[${p.agent}] root cause: ${p.rootCause}. Fix: ${p.proposedFix}`)
      .join("\n");
    return { files, agents, confidence, instruction };
  });

  // Rank: confidence desc, then impact (file count) desc.
  steps.sort((a, b) => b.confidence - a.confidence || b.files.length - a.files.length);

  return { steps, files: uniq(steps.flatMap((s) => s.files)) };
}
