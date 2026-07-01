/**
 * Stage 1–2: Task Analysis and Research.
 */

import type { ResearchFinding, Stage } from "../core/types.js";
import { analyzeTask } from "../analysis/taskAnalyzer.js";
import { FirecrawlClient } from "../research/firecrawl.js";
import { DuckDuckGoProvider } from "../research/duckduckgo.js";
import { runResearch } from "../research/planner.js";
import type { WebSearchProvider } from "../research/provider.js";

export const taskAnalysisStage: Stage = {
  id: "task-analysis",
  title: "Task Analysis",
  async run(ctx) {
    const task = analyzeTask(ctx.prompt);
    ctx.task = task;
    ctx.logger.child("task-analysis").info(
      `kind=${task.kind} complexity=${task.complexity} features=[${task.features.join(", ") || "—"}]`,
    );
    if (task.unknowns.length) {
      ctx.logger.child("task-analysis").warn(`open questions:\n- ${task.unknowns.join("\n- ")}`);
    }
  },
};

/** Stack/security/quality guidance derived purely from the task analysis. */
function heuristicRecommendations(task: {
  qualities: string[];
  features: string[];
}): string[] {
  const recommendations: string[] = [];
  if (task.qualities.includes("high design bar")) {
    recommendations.push("Use a modern component system + motion library; prioritize visual polish.");
  }
  if (task.features.includes("authentication")) {
    recommendations.push("Prefer a vetted auth library over hand-rolled crypto; hash with bcrypt/argon2.");
  }
  if (task.features.includes("payments")) {
    recommendations.push("Integrate Stripe; never store raw card data; use webhooks for fulfillment.");
  }
  if (task.qualities.includes("accessibility")) {
    recommendations.push("Target WCAG 2.1 AA: semantic HTML, focus management, color contrast.");
  }
  if (recommendations.length === 0) {
    recommendations.push("Follow framework official docs and conventional project structure.");
  }
  return recommendations;
}

/**
 * Pick the best available web search provider, free-first:
 *   Firecrawl (paid, rich) if FIRECRAWL_API_KEY  →  DuckDuckGo (free, no key).
 */
function pickProvider(): WebSearchProvider {
  const firecrawl = new FirecrawlClient();
  if (firecrawl.available()) return firecrawl.asProvider();
  return new DuckDuckGoProvider();
}

/**
 * Research stage. Performs live web research (official docs, GitHub best
 * practices, UI/UX inspiration) using the best available provider — Firecrawl
 * when keyed, otherwise free DuckDuckGo. Heuristic recommendations are always
 * attached as a baseline. Both paths populate ctx.research so the pipeline
 * never stalls, and a provider failure degrades to heuristics, not an abort.
 */
export const researchStage: Stage = {
  id: "research",
  title: "Research",
  optional: true,
  async run(ctx) {
    const task = ctx.task;
    if (!task) throw new Error("research requires task analysis");
    const log = ctx.logger.child("research");
    const recommendations = heuristicRecommendations(task);

    const provider = pickProvider();
    let findings: ResearchFinding[] = [];
    try {
      const bundle = await log.time(`live research via ${provider.id}`, () => runResearch(provider, task));
      findings = bundle.findings;
      if (findings.length > 0) {
        log.success(`${provider.id}: ${findings.length} finding(s) from ${bundle.sources.length} source(s)`);
        for (const f of findings.slice(0, 5)) log.info(`  • [${f.relevance.toFixed(2)}] ${f.source}`);
      } else {
        log.warn(`${provider.id} returned no findings; using heuristic recommendations`);
      }
    } catch (err) {
      log.warn(`research provider failed (${provider.id}): ${err instanceof Error ? err.message : String(err)}`);
    }

    if (findings.length === 0) {
      findings = [
        {
          topic: "stack-guidance",
          source: `heuristic (${provider.id} unavailable)`,
          summary: "Recommendations derived from task analysis.",
          relevance: 0.5,
        },
      ];
    }

    ctx.research = { findings, recommendations };
  },
};
