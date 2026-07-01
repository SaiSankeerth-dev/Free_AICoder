/**
 * Web search provider abstraction for the Research stage. Lets AI_CODE research
 * before coding using whatever backend is available, free-first:
 *
 *   Firecrawl (paid, rich, FIRECRAWL_API_KEY)  →  DuckDuckGo (free, no key)
 *
 * Both return the same WebSearchResult shape, so the research planner is
 * provider-agnostic.
 */

export interface WebSearchResult {
  url: string;
  title: string;
  description: string;
}

export interface WebSearchProvider {
  readonly id: string;
  /** Whether this provider can be used right now (creds/reachability). */
  available(): boolean | Promise<boolean>;
  search(query: string, limit: number): Promise<WebSearchResult[]>;
}
