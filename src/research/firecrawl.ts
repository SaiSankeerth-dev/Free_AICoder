/**
 * Firecrawl client — live web research for the Research stage. Wraps the
 * Firecrawl v1 REST API (search + scrape) with no SDK dependency. Gated on
 * FIRECRAWL_API_KEY; when absent, `available()` is false and the Research stage
 * falls back to heuristic recommendations.
 *
 * API: https://docs.firecrawl.dev — POST /v1/search, POST /v1/scrape,
 * Authorization: Bearer <key>.
 */

import type { WebSearchProvider, WebSearchResult } from "./provider.js";

const BASE = "https://api.firecrawl.dev/v1";

export interface FirecrawlSearchResult {
  url: string;
  title: string;
  description: string;
  /** Page content as markdown when the search was asked to scrape. */
  markdown?: string;
}

export interface FirecrawlScrapeResult {
  url: string;
  markdown: string;
  title?: string;
}

export interface FirecrawlOptions {
  apiKey?: string;
  timeout?: number;
}

export class FirecrawlError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
    this.name = "FirecrawlError";
  }
}

export class FirecrawlClient {
  private readonly apiKey: string | undefined;
  private readonly timeout: number;

  constructor(opts: FirecrawlOptions = {}) {
    this.apiKey = opts.apiKey ?? process.env["FIRECRAWL_API_KEY"];
    this.timeout = opts.timeout ?? 60_000;
  }

  available(): boolean {
    return !!this.apiKey;
  }

  private async post<T>(path: string, body: unknown): Promise<T> {
    if (!this.apiKey) throw new FirecrawlError("FIRECRAWL_API_KEY not set");
    let res: Response;
    try {
      res = await fetch(`${BASE}${path}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(this.timeout),
      });
    } catch (err) {
      throw new FirecrawlError(`request failed: ${String(err)}`);
    }
    if (!res.ok) {
      throw new FirecrawlError(`HTTP ${res.status}: ${await res.text()}`, res.status);
    }
    return (await res.json()) as T;
  }

  /**
   * Web search. `scrape` true asks Firecrawl to also return page markdown for
   * each hit (slower, richer). Returns at most `limit` results.
   */
  async search(
    query: string,
    opts: { limit?: number; scrape?: boolean } = {},
  ): Promise<FirecrawlSearchResult[]> {
    const body: Record<string, unknown> = { query, limit: opts.limit ?? 5 };
    if (opts.scrape) body["scrapeOptions"] = { formats: ["markdown"] };

    const data = await this.post<{
      success?: boolean;
      data?: Array<{ url: string; title?: string; description?: string; markdown?: string }>;
    }>("/search", body);

    return (data.data ?? []).map((r) => ({
      url: r.url,
      title: r.title ?? r.url,
      description: r.description ?? "",
      markdown: r.markdown,
    }));
  }

  /** Adapt this client to the generic WebSearchProvider interface. */
  asProvider(): WebSearchProvider {
    return {
      id: "firecrawl",
      available: () => this.available(),
      search: async (query: string, limit: number): Promise<WebSearchResult[]> => {
        const hits = await this.search(query, { limit });
        return hits.map((h) => ({ url: h.url, title: h.title, description: h.description }));
      },
    };
  }

  /** Scrape a single URL to markdown. */
  async scrape(url: string): Promise<FirecrawlScrapeResult> {
    const data = await this.post<{
      success?: boolean;
      data?: { markdown?: string; metadata?: { title?: string } };
    }>("/scrape", { url, formats: ["markdown"] });

    return {
      url,
      markdown: data.data?.markdown ?? "",
      title: data.data?.metadata?.title,
    };
  }
}
