/**
 * Core type vocabulary shared across the AI_CODE pipeline.
 * Every stage reads from and writes to a single PipelineContext so that
 * downstream stages (and specialized agents) make decisions from the same
 * source of truth — never re-deriving facts another stage already established.
 */

import type { Blueprint } from "../blueprint/schema.js";
import type { RosterEntry } from "../agents/selector.js";
import type { LoopResult } from "../loop/engine.js";
import type { EnvironmentReport } from "../env/detector.js";
import type { CapabilityReport } from "../env/capability.js";
import type { ModelSelection } from "../models/selector.js";
import type { Logger } from "./logger.js";

/** Coarse project size; drives model selection and how much process to apply. */
export type ProjectComplexity = "trivial" | "small" | "medium" | "large";

/** High-level kind of thing the user asked for. Guides stack + research. */
export type ProjectKind =
  | "web-app"
  | "web-site"
  | "api-service"
  | "cli-tool"
  | "library"
  | "mobile-app"
  | "desktop-app"
  | "data-pipeline"
  | "unknown";

/** Structured understanding of the user's idea (output of Task Analysis). */
export interface TaskAnalysis {
  rawPrompt: string;
  /** One-line restatement of intent. */
  summary: string;
  kind: ProjectKind;
  complexity: ProjectComplexity;
  /** Explicit features requested or strongly implied. */
  features: string[];
  /** Hard constraints (e.g. "must use Postgres", "offline only"). */
  constraints: string[];
  /** Non-functional asks: performance, accessibility, security, design bar. */
  qualities: string[];
  /** Open questions worth clarifying before/around build. */
  unknowns: string[];
}

/** A single research finding gathered before coding. */
export interface ResearchFinding {
  topic: string;
  source: string;
  summary: string;
  /** 0..1 confidence the finding is relevant + accurate. */
  relevance: number;
}

export interface ResearchReport {
  findings: ResearchFinding[];
  /** Stack/library recommendations distilled from research. */
  recommendations: string[];
}

/** A recommended MCP server with justification (output of MCP Discovery). */
export interface McpRecommendation {
  name: string;
  purpose: string;
  /** Why it adds measurable value for THIS project. */
  rationale: string;
  /** True if the server needs elevated permissions and user approval. */
  requiresApproval: boolean;
  /** 0..1 expected value for this project. */
  value: number;
}

/** Outcome status for any stage. */
export type StageStatus = "pending" | "running" | "ok" | "skipped" | "failed";

export interface StageResult {
  stage: string;
  status: StageStatus;
  startedAt: number;
  finishedAt?: number;
  /** Human-readable note about what happened. */
  note?: string;
  error?: string;
}

/**
 * The single shared object threaded through every stage. Stages mutate the
 * fields they own; everything is optional until the producing stage runs.
 */
export interface PipelineContext {
  /** Original user idea. */
  prompt: string;
  /** Absolute path to the workspace where the target app is built. */
  workdir: string;
  logger: Logger;
  /** When true, do not perform irreversible/outward actions without asking. */
  interactive: boolean;
  /** Runtime flags controlling how far the pipeline goes. */
  flags: PipelineFlags;

  task?: TaskAnalysis;
  research?: ResearchReport;
  environment?: EnvironmentReport;
  capability?: CapabilityReport;
  models?: ModelSelection;
  mcp?: McpRecommendation[];
  blueprint?: Blueprint;
  /** Specialist agent roster selected from the vendored library. */
  roster?: RosterEntry[];
  /** Loop-engineering result (per-iteration phase outcomes) for learning. */
  loop?: LoopResult;

  /** Per-stage execution record, in run order. */
  results: StageResult[];
}

/** Runtime flags that gate expensive or outward-facing stages. */
export interface PipelineFlags {
  /** Run the real loop (install/build/run) instead of a structural dry check. */
  executeBuild: boolean;
  /** Allow the GitHub delivery stage to push. */
  allowGithub: boolean;
  /** Max loop-engineering iterations. */
  maxLoops: number;
  /** Code generation/repair backend: raw model, or the OpenCode CLI agent. */
  backend: "model" | "opencode";
}

/** A pipeline stage: a named, idempotent-ish unit of work over the context. */
export interface Stage {
  /** Stable identifier, e.g. "environment-analysis". */
  readonly id: string;
  /** Human label for logs. */
  readonly title: string;
  /** Whether this stage may be skipped when its prerequisites are absent. */
  readonly optional?: boolean;
  /** Decide at runtime whether to run (e.g. skip GitHub if no remote). */
  shouldRun?(ctx: PipelineContext): boolean | Promise<boolean>;
  /** Do the work, mutating ctx. Throw to signal failure. */
  run(ctx: PipelineContext): Promise<void>;
}
