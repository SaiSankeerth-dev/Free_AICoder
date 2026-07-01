/**
 * Failure Analyzer. Categorizes the failing phase outcomes from a loop
 * iteration into structured failure types, and maps the dominant category to
 * the specialist role best suited to fix it. This realizes the "Failure
 * Analyzer → Specialist Analysis" step of the repair architecture: instead of a
 * generic repair, the worker is steered by the relevant specialist persona and
 * category-specific guidance.
 */

import type { AgentRole } from "../agents/selector.js";
import type { PhaseOutcome } from "./engine.js";

export type FailureCategory =
  | "install"
  | "build"
  | "runtime"
  | "console"
  | "network"
  | "missing-ui"
  | "requirement"
  | "visual"
  | "unknown";

interface CategoryRule {
  category: FailureCategory;
  /** Patterns over the failure phase + detail + diagnostics. */
  patterns: RegExp[];
  /** Phase whose failure strongly implies this category. */
  phase?: PhaseOutcome["phase"];
}

const RULES: CategoryRule[] = [
  { category: "install", phase: "install", patterns: [/ERESOLVE|npm err|peer dep|ENOENT.*node_modules|install/i] },
  { category: "build", phase: "build", patterns: [/error TS\d+|cannot find (module|name)|module not found|failed to compile|esbuild|rollup|build/i] },
  { category: "network", patterns: [/network:|requestfailed|HTTP [45]\d\d|failed to fetch/i] },
  { category: "runtime", patterns: [/pageerror|referenceerror|typeerror|uncaught|is not a function|cannot read prop/i] },
  { category: "console", patterns: [/console\.error/i] },
  { category: "requirement", patterns: [/requirement coverage|missing required section|missing required|coverage \d/i] },
  { category: "missing-ui", patterns: [/blank page|did not mount|no visible content|<canvas>|required section\(s\) missing|<nav>|<footer>|<h1>/i] },
  { category: "visual", patterns: [/vision check|does not match the request|screenshot/i] },
];

/** Specialist role best suited to address each category. */
const CATEGORY_ROLE: Record<FailureCategory, AgentRole> = {
  install: "deployment",
  build: "architect",
  runtime: "frontend",
  console: "frontend",
  network: "backend",
  "missing-ui": "frontend",
  requirement: "frontend",
  visual: "frontend",
  unknown: "review",
};

/** Short, category-specific guidance appended to the repair prompt. */
const CATEGORY_GUIDANCE: Record<FailureCategory, string> = {
  install: "Fix dependency/version issues. Do not edit package.json (it is generated); fix imports to match available packages.",
  build: "Resolve compile errors: align imports with exports, fix types, ensure every referenced symbol exists. If a module is 'not found' / 'cannot resolve', that package is NOT installed — remove the import and use only installed packages (or implement the feature without it).",
  runtime: "Fix the uncaught runtime error: guard undefined access, correct hooks usage, fix invalid props.",
  console: "Eliminate the console error at its source.",
  network: "Fix broken asset/module URLs and failed requests so all critical resources load.",
  "missing-ui": "Ensure the app actually mounts and renders visible content; render the required landmark elements.",
  requirement: "Add the MISSING sections/features as real, visible components composed into the page.",
  visual: "Make the UI visually match the request (layout, styling, theme).",
  unknown: "Diagnose the failure and apply a minimal, correct fix.",
};

export interface FailureAnalysis {
  categories: FailureCategory[];
  /** Highest-priority category to drive persona + guidance. */
  primary: FailureCategory;
  role: AgentRole;
  guidance: string;
}

/** Priority order: fix earliest pipeline failures first. */
const PRIORITY: FailureCategory[] = [
  "install",
  "build",
  "runtime",
  "network",
  "console",
  "missing-ui",
  "requirement",
  "visual",
  "unknown",
];

export function analyzeFailures(failures: PhaseOutcome[]): FailureAnalysis {
  const found = new Set<FailureCategory>();
  for (const f of failures) {
    const hay = `${f.phase} ${f.detail} ${f.diagnostics ?? ""}`;
    for (const rule of RULES) {
      if (rule.phase && f.phase === rule.phase) found.add(rule.category);
      if (rule.patterns.some((p) => p.test(hay))) found.add(rule.category);
    }
  }
  if (found.size === 0) found.add("unknown");

  const categories = PRIORITY.filter((c) => found.has(c));
  const primary = categories[0] ?? "unknown";
  return {
    categories,
    primary,
    role: CATEGORY_ROLE[primary],
    guidance: CATEGORY_GUIDANCE[primary],
  };
}
