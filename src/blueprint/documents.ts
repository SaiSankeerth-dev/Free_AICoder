/**
 * Engineering document generation. Derives the standard set of engineering docs
 * from a single blueprint so every document is internally consistent (they all
 * read from the same source of truth):
 *   PRD, TRD, Backend Schema, UI/UX Specification, Application Flow,
 *   Implementation Plan.
 *
 * Output is Markdown — deterministic from the blueprint. A docs-role model can
 * later enrich prose, but structure + facts come from the blueprint.
 */

import type { Blueprint } from "./schema.js";

export interface GeneratedDoc {
  /** Filename relative to the docs directory. */
  filename: string;
  title: string;
  content: string;
}

function list(items: string[]): string {
  return items.length ? items.map((i) => `- ${i}`).join("\n") : "_none_";
}

function prd(bp: Blueprint): GeneratedDoc {
  return {
    filename: "PRD.md",
    title: "Product Requirements Document",
    content: `# Product Requirements Document — ${bp.name}

## Summary
${bp.description}

## Project type
${bp.kind} (complexity: ${bp.complexity})

## Goals & features
${list(bp.routes.map((r) => `${r.path} — ${r.purpose}`))}

## Quality targets
${list(bp.qualities)}

## Constraints
${list(bp.constraints)}
`,
  };
}

function trd(bp: Blueprint): GeneratedDoc {
  const deps = bp.dependencies.map((d) => `${d.name}@${d.version}${d.dev ? " (dev)" : ""} — ${d.purpose}`);
  return {
    filename: "TRD.md",
    title: "Technical Requirements Document",
    content: `# Technical Requirements Document — ${bp.name}

## Architecture
${bp.architecture}

## Stack
- Language: ${bp.stack.language}
- Runtime: ${bp.stack.runtime}
- Framework: ${bp.stack.framework ?? "n/a"}
- UI: ${bp.stack.ui ?? "n/a"}
- Styling: ${bp.stack.styling ?? "n/a"}
- Testing: ${bp.stack.testing ?? "n/a"}
- Extras: ${bp.stack.extras?.join(", ") || "n/a"}

## Dependencies
${list(deps)}

## Run commands
- install: \`${bp.runCommands.install}\`
- dev: \`${bp.runCommands.dev ?? "n/a"}\`
- build: \`${bp.runCommands.build}\`
- start: \`${bp.runCommands.start}\`
- test: \`${bp.runCommands.test ?? "n/a"}\`
`,
  };
}

function backendSchema(bp: Blueprint): GeneratedDoc {
  const entities = bp.database.entities
    .map((e) => {
      const fields = e.fields
        .map((f) => `  - ${f.name}: ${f.type}${f.constraints?.length ? ` [${f.constraints.join(", ")}]` : ""}`)
        .join("\n");
      return `### ${e.name}\n_${e.purpose}_\n${fields}`;
    })
    .join("\n\n");

  const endpoints = bp.api
    .map((a) => `- \`${a.method} ${a.path}\`${a.auth ? " (auth)" : ""} — ${a.purpose}`)
    .join("\n");

  return {
    filename: "Backend_Schema.md",
    title: "Backend Schema",
    content: `# Backend Schema — ${bp.name}

## Database
Engine: ${bp.database.engine} | Access: ${bp.database.access}

${entities || "_no entities_"}

## API
${endpoints || "_no endpoints_"}
`,
  };
}

function uiuxSpec(bp: Blueprint): GeneratedDoc {
  return {
    filename: "UI_UX.md",
    title: "UI/UX Specification",
    content: `# UI/UX Specification — ${bp.name}

## Design bar
${list(bp.qualities.filter((q) => /design|responsive|accessib/.test(q)) )}

## Screens / routes
${list(bp.routes.map((r) => `${r.path} (${r.kind}) — ${r.purpose}`))}

## Notes
Styling: ${bp.stack.styling ?? "n/a"}. Follow the stated quality targets and keep
components accessible and responsive by default.
`,
  };
}

function appFlow(bp: Blueprint): GeneratedDoc {
  const flow = bp.routes.length
    ? bp.routes.map((r, i) => `${i + 1}. User reaches **${r.path}** — ${r.purpose}`).join("\n")
    : "1. Entry point runs the program.";
  return {
    filename: "AppFlow.md",
    title: "Application Flow",
    content: `# Application Flow — ${bp.name}

${flow}

## API interactions
${list(bp.api.map((a) => `${a.method} ${a.path} — ${a.purpose}`))}
`,
  };
}

function implementationPlan(bp: Blueprint): GeneratedDoc {
  const steps = bp.files
    .map((f, i) => `${i + 1}. **${f.path}** — ${f.purpose}${f.dependsOn?.length ? ` (after: ${f.dependsOn.join(", ")})` : ""}`)
    .join("\n");
  return {
    filename: "Implementation_Plan.md",
    title: "Implementation Plan",
    content: `# Implementation Plan — ${bp.name}

Build order derived from the blueprint file plan and dependencies.

${steps}

## Definition of done
A build is complete only when: \`${bp.runCommands.install}\` succeeds, \`${bp.runCommands.build}\`
succeeds, the app runs via \`${bp.runCommands.start}\`, validation passes, and the
result matches the requested functionality and design. Starting a server alone
is **not** success.
`,
  };
}

export function generateDocuments(bp: Blueprint): GeneratedDoc[] {
  return [
    prd(bp),
    trd(bp),
    backendSchema(bp),
    uiuxSpec(bp),
    appFlow(bp),
    implementationPlan(bp),
  ];
}
