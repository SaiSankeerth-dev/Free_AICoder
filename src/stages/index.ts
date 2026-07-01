/**
 * The canonical AI_CODE pipeline, in the order defined by the vision:
 *
 *   Task Analysis → Research → Environment Analysis → Capability Analysis →
 *   Model Selection → MCP Discovery → Blueprint Generation →
 *   Engineering Documents → Multi-Agent Engineering → Loop Engineering →
 *   Testing → Repair → GitHub → Deployment → Continuous Learning.
 */

import type { Stage } from "../core/types.js";
import { researchStage, taskAnalysisStage } from "./analysis.js";
import {
  capabilityAnalysisStage,
  environmentAnalysisStage,
  mcpDiscoveryStage,
  modelSelectionStage,
} from "./environment.js";
import { blueprintGenerationStage, engineeringDocumentsStage } from "./blueprint.js";
import { agentSelectionStage } from "./agents.js";
import { engineeringStage, loopEngineeringStage, testingStage } from "./build.js";
import { deploymentStage, githubStage, learningStage } from "./delivery.js";

export function buildPipeline(): Stage[] {
  return [
    taskAnalysisStage,
    researchStage,
    environmentAnalysisStage,
    capabilityAnalysisStage,
    modelSelectionStage,
    mcpDiscoveryStage,
    blueprintGenerationStage,
    engineeringDocumentsStage,
    agentSelectionStage,
    engineeringStage,
    loopEngineeringStage,
    testingStage,
    githubStage,
    deploymentStage,
    learningStage,
  ];
}

export {
  taskAnalysisStage,
  researchStage,
  environmentAnalysisStage,
  capabilityAnalysisStage,
  modelSelectionStage,
  mcpDiscoveryStage,
  blueprintGenerationStage,
  engineeringDocumentsStage,
  agentSelectionStage,
  engineeringStage,
  loopEngineeringStage,
  testingStage,
  githubStage,
  deploymentStage,
  learningStage,
};
