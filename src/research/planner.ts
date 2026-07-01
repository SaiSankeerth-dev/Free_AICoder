/**
 * Research planner. Turns a TaskAnalysis into a small set of focused web
 * queries, runs them through Firecrawl, and distills the hits into
 * ResearchFindings. Kept intentionally small (few queries, few hits each) to
 * bound latency and API cost — the goal is grounding, not exhaustive crawling.
 */

import type { ResearchFinding, TaskAnalysis } from "../core/types.js";
import type { WebSearchProvider, WebSearchResult } from "./provider.js";

/** Build up to ~5 targeted queries from the task analysis. */
export function buildQueries(task: TaskAnalysis): string[] {
  const year = new Date().getFullYear();
  const queries: string[] = [];

  const kindLabel = task.kind === "unknown" ? "web application" : task.kind.replace(/-/g, " ");
  queries.push(`best tech stack and architecture for a ${kindLabel} ${year}`);

  // One query per top feature (cap at 3 to stay cheap).
  for (const feature of task.features.slice(0, 3)) {
    queries.push(`${feature} implementation best practices ${kindLabel}`);
  }

  // One quality-focused query if any high-bar quality is present.
  const quality = task.qualities.find((q) => /design|perf|secur|accessib|scal/i.test(q));
  if (quality) queries.push(`${quality} guidelines for ${kindLabel} ${year}`);

  // Database guidance if a DB constraint was stated.
  const db = task.constraints.find((c) => c.startsWith("database"));
  if (db) queries.push(`${db.replace("database:", "").trim()} schema design best practices`);

  return [...new Set(queries)].slice(0, 5);
}

function scoreRelevance(r: WebSearchResult, task: TaskAnalysis): number {
  const hay = `${r.title} ${r.description}`.toLowerCase();
  let score = 0.4;
  for (const f of task.features) if (hay.includes(f.split("/")[0]!.toLowerCase())) score += 0.1;
  if (/official|docs|documentation/.test(hay)) score += 0.15;
  if (/github\.com/.test(r.url)) score += 0.1;
  return Math.min(1, score);
}

export interface ResearchResultBundle {
  findings: ResearchFinding[];
  /** Distinct source URLs gathered, best-first. */
  sources: string[];
}

export async function runResearch(
  provider: WebSearchProvider,
  task: TaskAnalysis,
  opts: { perQuery?: number } = {},
): Promise<ResearchResultBundle> {
  const queries = buildQueries(task);
  const perQuery = opts.perQuery ?? 3;
  const findings: ResearchFinding[] = [];
  const seen = new Set<string>();

  for (const query of queries) {
    let hits: WebSearchResult[] = [];
    try {
      hits = await provider.search(query, perQuery);
    } catch {
      continue; // skip a failed query, keep the rest
    }
    for (const hit of hits) {
      if (seen.has(hit.url)) continue;
      seen.add(hit.url);
      findings.push({
        topic: query,
        source: hit.url,
        summary: hit.description || hit.title,
        relevance: scoreRelevance(hit, task),
      });
    }
  }

  findings.sort((a, b) => b.relevance - a.relevance);
  return { findings, sources: [...seen] };
}
