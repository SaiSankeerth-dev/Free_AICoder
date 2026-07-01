/**
 * Model registry. A catalog of models AI_CODE can route work to, tagged by the
 * roles they are good at. Cloud entries default to the latest Claude family
 * (the strongest general coding/reasoning models available); local entries are
 * resolved at runtime against what the host actually has pulled.
 *
 * Roles map to the vision: large reasoning models plan, coding models generate
 * source, lightweight models write docs, debugging models repair failures.
 */

export type ModelRole = "reasoning" | "coding" | "docs" | "debug";
export type ModelHosting = "cloud" | "local";

export interface ModelSpec {
  id: string;
  /** Display name. */
  label: string;
  provider: string;
  hosting: ModelHosting;
  /** Roles this model is well-suited to, best-first. */
  roles: ModelRole[];
  /** Relative capability 0..100 for ranking within a role. */
  power: number;
  /** Relative cost 0..100 (0 = free/local). Used to break ties. */
  cost: number;
  /** Approx context window in tokens. */
  contextTokens: number;
  /** Rough RAM (GB) needed to run locally; 0 for cloud. */
  ramGb: number;
}

/**
 * Cloud catalog. Claude model ids per current platform conventions.
 * Opus = deepest reasoning; Sonnet = balanced coding workhorse; Haiku = fast,
 * cheap, great for docs and high-volume repair iterations.
 */
export const CLOUD_MODELS: ModelSpec[] = [
  {
    id: "claude-opus-4-8",
    label: "Claude Opus 4.8",
    provider: "anthropic",
    hosting: "cloud",
    roles: ["reasoning", "debug", "coding"],
    power: 99,
    cost: 80,
    contextTokens: 200_000,
    ramGb: 0,
  },
  {
    id: "claude-sonnet-4-6",
    label: "Claude Sonnet 4.6",
    provider: "anthropic",
    hosting: "cloud",
    roles: ["coding", "reasoning", "debug"],
    power: 92,
    cost: 30,
    contextTokens: 200_000,
    ramGb: 0,
  },
  {
    id: "claude-haiku-4-5-20251001",
    label: "Claude Haiku 4.5",
    provider: "anthropic",
    hosting: "cloud",
    roles: ["docs", "coding", "debug"],
    power: 80,
    cost: 8,
    contextTokens: 200_000,
    ramGb: 0,
  },
];

/**
 * Local catalog templates. `id` is matched (prefix) against tags reported by
 * the local runtime (e.g. ollama). Only those actually present are offered.
 */
export const LOCAL_MODEL_TEMPLATES: ModelSpec[] = [
  {
    id: "qwen2.5-coder",
    label: "Qwen2.5 Coder",
    provider: "ollama",
    hosting: "local",
    roles: ["coding", "debug"],
    power: 72,
    cost: 0,
    contextTokens: 32_000,
    ramGb: 16,
  },
  {
    id: "deepseek-coder",
    label: "DeepSeek Coder",
    provider: "ollama",
    hosting: "local",
    roles: ["coding", "debug"],
    power: 68,
    cost: 0,
    contextTokens: 16_000,
    ramGb: 16,
  },
  {
    id: "llama3.1",
    label: "Llama 3.1",
    provider: "ollama",
    hosting: "local",
    roles: ["reasoning", "docs"],
    power: 65,
    cost: 0,
    contextTokens: 128_000,
    ramGb: 16,
  },
  {
    id: "phi3",
    label: "Phi-3",
    provider: "ollama",
    hosting: "local",
    roles: ["docs"],
    power: 50,
    cost: 0,
    contextTokens: 4_000,
    ramGb: 8,
  },
];

/**
 * Resolve the local templates against the model tags the host actually has.
 * A template matches if any present tag starts with the template id.
 */
export function resolveLocalModels(presentTags: string[]): ModelSpec[] {
  const out: ModelSpec[] = [];
  for (const tmpl of LOCAL_MODEL_TEMPLATES) {
    const match = presentTags.find((tag) => tag.toLowerCase().startsWith(tmpl.id));
    if (match) out.push({ ...tmpl, id: match, label: `${tmpl.label} (${match})` });
  }
  return out;
}
