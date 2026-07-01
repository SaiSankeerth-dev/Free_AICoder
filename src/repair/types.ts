/**
 * Types for the multi-agent repair subsystem:
 *   Failure Analyzer → Specialist Analysis Agents → Repair Planner → Worker.
 */

import type { AgentRole } from "../agents/selector.js";
import type { FailureCategory } from "../loop/failureAnalyzer.js";

/** A single specialist's analysis of the failure. */
export interface RepairProposal {
  /** Specialist name, e.g. "Build Agent". */
  agent: string;
  role: AgentRole;
  /** Category the specialist addresses. */
  category: FailureCategory;
  rootCause: string;
  /** Files the specialist believes must change. */
  filesAffected: string[];
  /** Description of the fix (the worker turns this into code). */
  proposedFix: string;
  /** 0..1 self-reported confidence. */
  confidence: number;
}

/** One step of the consolidated repair plan. */
export interface RepairStep {
  /** Files this step rewrites. */
  files: string[];
  /** Consolidated instruction for the worker. */
  instruction: string;
  /** Aggregate confidence (0..1). */
  confidence: number;
  /** Specialist names contributing to this step. */
  agents: string[];
}

export interface RepairPlan {
  steps: RepairStep[];
  /** Every file the plan touches, de-duplicated. */
  files: string[];
}

/** Result of running the full repair pipeline for one iteration. */
export interface RepairResult {
  proposals: RepairProposal[];
  plan: RepairPlan;
  filesChanged: string[];
  note: string;
}
