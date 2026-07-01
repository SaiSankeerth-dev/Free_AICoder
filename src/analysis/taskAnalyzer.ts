/**
 * Heuristic task analysis. Converts a raw user idea into a structured
 * TaskAnalysis (kind, complexity, features, constraints, qualities).
 *
 * This is a deterministic, dependency-free first pass. It is the seam where an
 * LLM reasoning model plugs in later (see models.assignments.reasoning): the
 * LLM can refine or replace these fields, but the heuristic guarantees the
 * pipeline always has a usable analysis even with no model access.
 */

import type {
  ProjectComplexity,
  ProjectKind,
  TaskAnalysis,
} from "../core/types.js";

interface KindRule {
  kind: ProjectKind;
  patterns: RegExp[];
}

const KIND_RULES: KindRule[] = [
  { kind: "mobile-app", patterns: [/\b(ios|android|mobile app|react native|flutter)\b/i] },
  { kind: "desktop-app", patterns: [/\b(desktop app|electron|tauri|native app)\b/i] },
  { kind: "cli-tool", patterns: [/\b(cli|command[- ]line|terminal tool)\b/i] },
  { kind: "library", patterns: [/\b(library|sdk|npm package|reusable package)\b/i] },
  { kind: "data-pipeline", patterns: [/\b(etl|data pipeline|scraper|ingest|batch job)\b/i] },
  { kind: "api-service", patterns: [/\b(api|rest|graphql|backend service|microservice|webhook)\b/i] },
  { kind: "web-site", patterns: [/\b(landing page|marketing site|portfolio|website|web site|\bsite\b|\bspa\b|blog)\b/i] },
  { kind: "web-app", patterns: [/\b(web app|web application|dashboard|saas|platform|app)\b/i] },
];

/** Feature keywords → canonical feature label. */
// Stems use \w* (not a trailing \b) so plurals/suffixes match:
// "auth" → "authentication", "payment" → "payments".
const FEATURE_SIGNS: Array<[RegExp, string]> = [
  [/\b(auth\w*|login|sign[- ]?up|account)\b/i, "authentication"],
  [/\b(payment\w*|stripe|checkout|billing|subscription\w*)\b/i, "payments"],
  [/\b(chat|messaging|realtime|real[- ]time|websocket\w*)\b/i, "realtime/chat"],
  [/\b(search\w*|filter\w*)\b/i, "search"],
  [/\b(upload\w*|file\w*|image\w*|media)\b/i, "file uploads"],
  [/\b(map\w*|location\w*|geo\w*)\b/i, "maps/geolocation"],
  [/\b(dashboard\w*|analytics|chart\w*|metric\w*)\b/i, "analytics dashboard"],
  [/\b(admin\w*|cms|back[- ]?office)\b/i, "admin panel"],
  [/\b(notification\w*|email\w*|sms)\b/i, "notifications"],
  [/\b(cart|order\w*|delivery|menu\w*|restaurant\w*)\b/i, "ordering/cart"],
  [/\b(3d|three\.?js|webgl|galaxy|planet\w*|cinematic)\b/i, "3D graphics"],
  [/\b(holographic|holo|glassmorphism|glass|particle\w*|parallax|neon|shader\w*)\b/i, "immersive visuals"],
  [/\b(animation\w*|animated|motion|transition\w*|micro[- ]?interaction\w*)\b/i, "animations"],
  [/\b(scroll\w*|storytelling|scrollytelling)\b/i, "scroll storytelling"],
  [/\b(ai|llm|chatbot\w*|recommendation\w*)\b/i, "AI features"],
];

const QUALITY_SIGNS: Array<[RegExp, string]> = [
  [/\b(premium|polished|beautiful|stunning|high[- ]end|3d)\b/i, "high design bar"],
  [/\b(fast|performant|performance|low[- ]latency)\b/i, "performance"],
  [/\b(accessible|a11y|wcag)\b/i, "accessibility"],
  [/\b(secure|security|gdpr|compliance)\b/i, "security"],
  [/\b(scalable|scale|high[- ]traffic)\b/i, "scalability"],
  [/\b(responsive|mobile[- ]friendly)\b/i, "responsive design"],
];

const CONSTRAINT_SIGNS: Array<[RegExp, string]> = [
  [/\b(postgres|postgresql)\b/i, "database: PostgreSQL"],
  [/\b(mysql)\b/i, "database: MySQL"],
  [/\b(mongo|mongodb)\b/i, "database: MongoDB"],
  [/\b(sqlite)\b/i, "database: SQLite"],
  [/\b(offline)\b/i, "offline capable"],
  [/\b(no[- ]?backend|static|frontend[- ]only)\b/i, "no backend"],
  [/\b(next\.?js|nextjs)\b/i, "framework: Next.js"],
  [/\b(vite)\b/i, "framework: Vite"],
  [/\b(react)\b/i, "framework: React"],
  [/\b(vue)\b/i, "framework: Vue"],
  [/\b(svelte)\b/i, "framework: Svelte"],
  [/\b(python|django|flask|fastapi)\b/i, "language: Python"],
];

function matchAll(text: string, signs: Array<[RegExp, string]>): string[] {
  const out: string[] = [];
  for (const [re, label] of signs) if (re.test(text) && !out.includes(label)) out.push(label);
  return out;
}

function detectKind(text: string): ProjectKind {
  for (const rule of KIND_RULES) {
    if (rule.patterns.some((p) => p.test(text))) return rule.kind;
  }
  return "unknown";
}

function estimateComplexity(featureCount: number, qualityCount: number, text: string): ProjectComplexity {
  let signal = featureCount + Math.ceil(qualityCount / 2);
  if (/\b(saas|platform|marketplace|enterprise|multi[- ]tenant)\b/i.test(text)) signal += 2;
  // 3D/immersive design work is engineering-heavy even on a single page.
  if (/\b(3d|galaxy|cinematic|webgl|shader\w*|particle\w*)\b/i.test(text)) signal += 2;
  if (/\b(production[- ]ready|premium|holographic)\b/i.test(text)) signal += 1;
  if (/\b(landing page|simple|basic|todo|hello world)\b/i.test(text)) signal -= 2;

  if (signal <= 0) return "trivial";
  if (signal <= 2) return "small";
  if (signal <= 5) return "medium";
  return "large";
}

export function analyzeTask(prompt: string): TaskAnalysis {
  const text = prompt.trim();
  const features = matchAll(text, FEATURE_SIGNS);
  const qualities = matchAll(text, QUALITY_SIGNS);
  const constraints = matchAll(text, CONSTRAINT_SIGNS);
  const kind = detectKind(text);
  const complexity = estimateComplexity(features.length, qualities.length, text);

  const unknowns: string[] = [];
  if (kind === "unknown") unknowns.push("project kind unclear — confirm web/mobile/CLI/etc.");
  if (features.length === 0) unknowns.push("no explicit features detected — confirm core feature set");
  if (!constraints.some((c) => c.startsWith("database")) && (kind === "web-app" || kind === "api-service")) {
    unknowns.push("data persistence not specified — confirm database choice");
  }

  const summary = text.length > 120 ? text.slice(0, 117).trimEnd() + "..." : text;

  return {
    rawPrompt: text,
    summary,
    kind,
    complexity,
    features,
    constraints,
    qualities,
    unknowns,
  };
}
