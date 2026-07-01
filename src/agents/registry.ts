/**
 * Agent registry. Wraps a loaded agent library with fast lookup by slug,
 * division, and keyword. Keeps the library in memory for the duration of a run.
 */

import { loadAgentLibrary, type Agent, type DivisionMeta, type LoadedLibrary } from "./loader.js";

export class AgentRegistry {
  private readonly bySlug = new Map<string, Agent>();
  private readonly byDivision = new Map<string, Agent[]>();
  readonly divisions: Record<string, DivisionMeta>;
  readonly all: Agent[];
  readonly skipped: string[];

  constructor(lib: LoadedLibrary) {
    this.all = lib.agents;
    this.divisions = lib.divisions;
    this.skipped = lib.skipped;
    for (const a of lib.agents) {
      this.bySlug.set(a.slug, a);
      const list = this.byDivision.get(a.division) ?? [];
      list.push(a);
      this.byDivision.set(a.division, list);
    }
  }

  static async load(dir?: string): Promise<AgentRegistry> {
    return new AgentRegistry(await loadAgentLibrary(dir));
  }

  get size(): number {
    return this.all.length;
  }

  divisionsList(): string[] {
    return [...this.byDivision.keys()].sort();
  }

  get(slug: string): Agent | undefined {
    return this.bySlug.get(slug);
  }

  inDivision(division: string): Agent[] {
    return this.byDivision.get(division) ?? [];
  }

  /** First agent whose slug matches any of the candidates, in order. */
  firstBySlug(candidates: string[]): Agent | undefined {
    for (const c of candidates) {
      const a = this.bySlug.get(c);
      if (a) return a;
    }
    return undefined;
  }

  /**
   * Keyword search over slug + name + description. Returns best matches first,
   * scored by number of terms hit (and slug hits weighted higher).
   */
  search(query: string, opts: { division?: string; limit?: number } = {}): Agent[] {
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
    if (terms.length === 0) return [];
    const pool = opts.division ? this.inDivision(opts.division) : this.all;
    const scored = pool
      .map((a) => {
        const slug = a.slug.toLowerCase();
        const hay = `${a.name} ${a.description}`.toLowerCase();
        let score = 0;
        for (const t of terms) {
          if (slug.includes(t)) score += 3;
          if (hay.includes(t)) score += 1;
        }
        return { a, score };
      })
      .filter((s) => s.score > 0)
      .sort((x, y) => y.score - x.score);
    return scored.slice(0, opts.limit ?? 10).map((s) => s.a);
  }
}
