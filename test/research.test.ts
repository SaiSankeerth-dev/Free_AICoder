import { test } from "node:test";
import assert from "node:assert/strict";
import { buildQueries, runResearch } from "../src/research/planner.js";
import { FirecrawlClient } from "../src/research/firecrawl.js";
import { parseDuckDuckGoHtml, DuckDuckGoProvider } from "../src/research/duckduckgo.js";
import { analyzeTask } from "../src/analysis/taskAnalyzer.js";
import type { WebSearchProvider } from "../src/research/provider.js";

test("buildQueries derives focused queries from the task", () => {
  const task = analyzeTask("Build a food delivery web app with authentication, cart and payments");
  const qs = buildQueries(task);
  assert.ok(qs.length >= 2 && qs.length <= 5);
  assert.ok(qs.some((q) => /tech stack/i.test(q)));
  assert.ok(qs.some((q) => /authentication|payments|cart|order/i.test(q)));
  assert.equal(qs.length, new Set(qs).size);
});

test("FirecrawlClient is unavailable without an API key", () => {
  assert.equal(new FirecrawlClient({ apiKey: undefined }).available(), false);
});

test("DuckDuckGo provider is always available (no key)", () => {
  assert.equal(new DuckDuckGoProvider().available(), true);
});

test("parseDuckDuckGoHtml extracts results and decodes redirect URLs", () => {
  const html = `
    <a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fnextjs.org%2Fdocs&rut=x">Next.js Docs</a>
    <a class="result__snippet">Official Next.js documentation.</a>
    <a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fgithub.com%2Fvercel%2Fnext.js">Vercel Next on GitHub</a>
    <a class="result__snippet">The React framework.</a>`;
  const results = parseDuckDuckGoHtml(html, 5);
  assert.equal(results.length, 2);
  assert.equal(results[0]!.url, "https://nextjs.org/docs");
  assert.equal(results[0]!.title, "Next.js Docs");
  assert.match(results[0]!.description, /Official Next/);
  assert.equal(results[1]!.url, "https://github.com/vercel/next.js");
});

test("runResearch is provider-agnostic and scores findings", async () => {
  const fake: WebSearchProvider = {
    id: "fake",
    available: () => true,
    async search() {
      return [
        { url: "https://nextjs.org/docs", title: "Next docs", description: "official documentation" },
      ];
    },
  };
  const task = analyzeTask("Build a web app with authentication");
  const bundle = await runResearch(fake, task, { perQuery: 1 });
  assert.ok(bundle.findings.length >= 1);
  assert.ok(bundle.findings[0]!.relevance > 0.4);
});

test("runResearch tolerates provider failures", async () => {
  const broken: WebSearchProvider = {
    id: "broken",
    available: () => true,
    async search() {
      throw new Error("network down");
    },
  };
  const bundle = await runResearch(broken, analyzeTask("A blog"), { perQuery: 1 });
  assert.equal(bundle.findings.length, 0);
});
