/**
 * DuckDuckGo provider — free web search, no API key. Uses the no-JS HTML
 * endpoint (https://html.duckduckgo.com/html/) and parses result anchors and
 * snippets. Best-effort: the endpoint can rate-limit or change markup, so
 * callers treat a failure as "no results" and fall back to heuristics.
 */

import type { WebSearchProvider, WebSearchResult } from "./provider.js";

const ENDPOINT = "https://html.duckduckgo.com/html/";
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";

/** DDG result links are redirect URLs carrying the real target in `uddg`. */
function resolveTarget(href: string): string {
  try {
    const u = href.startsWith("http") ? new URL(href) : new URL(href, "https://duckduckgo.com");
    const uddg = u.searchParams.get("uddg");
    return uddg ? decodeURIComponent(uddg) : u.toString();
  } catch {
    return href;
  }
}

function stripTags(html: string): string {
  return html
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function parseDuckDuckGoHtml(html: string, limit: number): WebSearchResult[] {
  const results: WebSearchResult[] = [];
  // Each result: <a class="result__a" href="...">title</a> ... <a class="result__snippet">snippet</a>
  const linkRe = /<a[^>]+class="[^"]*result__a[^"]*"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g;
  const snippetRe = /<a[^>]+class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/a>/g;

  const snippets: string[] = [];
  let sm: RegExpExecArray | null;
  while ((sm = snippetRe.exec(html))) snippets.push(stripTags(sm[1]!));

  let lm: RegExpExecArray | null;
  let i = 0;
  while ((lm = linkRe.exec(html)) && results.length < limit) {
    const url = resolveTarget(lm[1]!);
    const title = stripTags(lm[2]!);
    if (!title || !/^https?:/.test(url)) {
      i++;
      continue;
    }
    results.push({ url, title, description: snippets[i] ?? "" });
    i++;
  }
  return results;
}

export class DuckDuckGoProvider implements WebSearchProvider {
  readonly id = "duckduckgo";
  private readonly timeout: number;

  constructor(opts: { timeout?: number } = {}) {
    this.timeout = opts.timeout ?? 15_000;
  }

  available(): boolean {
    return true; // no credentials required
  }

  async search(query: string, limit: number): Promise<WebSearchResult[]> {
    const res = await fetch(ENDPOINT, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        "user-agent": UA,
        accept: "text/html",
      },
      body: new URLSearchParams({ q: query }).toString(),
      signal: AbortSignal.timeout(this.timeout),
    });
    if (!res.ok) throw new Error(`duckduckgo HTTP ${res.status}`);
    return parseDuckDuckGoHtml(await res.text(), limit);
  }
}
