/**
 * blueprint.json — the single source of truth for a generated project.
 *
 * Per the vision: "Every medium or large project should be driven by a single
 * blueprint.json containing the project architecture, technology stack,
 * dependencies, routes, APIs, database, run commands, and per-file purpose.
 * From this blueprint, AI_CODE should generate PRD, TRD, Backend Schema, UI/UX
 * Specification, Application Flow, and an Implementation Plan."
 *
 * All specialized agents read this object so their decisions never conflict.
 */

import type { ProjectComplexity, ProjectKind } from "../core/types.js";

export const BLUEPRINT_VERSION = "1.0" as const;

export interface DependencySpec {
  name: string;
  /** Semver range or tag. */
  version: string;
  /** True for build/test-only dependencies. */
  dev?: boolean;
  /** Why this dependency is in the project. */
  purpose: string;
}

export interface RouteSpec {
  path: string;
  /** e.g. "page", "layout", "api". */
  kind: string;
  purpose: string;
}

export interface ApiEndpointSpec {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  path: string;
  purpose: string;
  /** Names of request fields, if a body is expected. */
  request?: string[];
  /** Shape note for the response. */
  response?: string;
  /** True if the endpoint requires authentication. */
  auth?: boolean;
}

export interface DbFieldSpec {
  name: string;
  type: string;
  /** e.g. "primary key", "unique", "nullable", "fk:User.id". */
  constraints?: string[];
}

export interface DbEntitySpec {
  name: string;
  fields: DbFieldSpec[];
  purpose: string;
}

export interface DatabaseSpec {
  engine: string; // "postgres" | "sqlite" | "mongodb" | "none" | ...
  /** ORM/driver, e.g. "prisma", "drizzle", "none". */
  access: string;
  entities: DbEntitySpec[];
}

export interface FilePlanEntry {
  /** Path relative to project root. */
  path: string;
  /** What this file is for. Drives generation and review. */
  purpose: string;
  /** Other file paths this one depends on. */
  dependsOn?: string[];
}

export interface RunCommands {
  install: string;
  dev?: string;
  build: string;
  start: string;
  test?: string;
  lint?: string;
}

export interface TechStack {
  language: string;
  runtime: string;
  framework?: string;
  ui?: string;
  styling?: string;
  testing?: string;
  /** Anything else notable: state mgmt, auth provider, etc. */
  extras?: string[];
}

export interface Blueprint {
  blueprintVersion: typeof BLUEPRINT_VERSION;
  name: string;
  description: string;
  kind: ProjectKind;
  complexity: ProjectComplexity;
  /** One-paragraph architecture overview. */
  architecture: string;
  stack: TechStack;
  dependencies: DependencySpec[];
  routes: RouteSpec[];
  api: ApiEndpointSpec[];
  database: DatabaseSpec;
  runCommands: RunCommands;
  /**
   * Real package.json script bodies (e.g. { dev: "vite", build: "vite build" }).
   * The manifest is generated deterministically from this + dependencies, so the
   * model never authors package.json (the #1 cause of install failures).
   */
  packageScripts?: Record<string, string>;
  files: FilePlanEntry[];
  /** Free-form constraints/qualities carried from task analysis. */
  constraints: string[];
  qualities: string[];
  createdAt: number;
}

export interface BlueprintIssue {
  path: string; // dotted location, e.g. "runCommands.build"
  message: string;
  severity: "error" | "warning";
}

/**
 * Structural validation. Returns issues; an empty `error`-severity list means
 * the blueprint is well-formed enough to drive generation. This is deliberately
 * dependency-free (no JSON-schema lib) to keep the core lean.
 */
export function validateBlueprint(bp: unknown): BlueprintIssue[] {
  const issues: BlueprintIssue[] = [];
  const err = (path: string, message: string) =>
    issues.push({ path, message, severity: "error" });
  const warn = (path: string, message: string) =>
    issues.push({ path, message, severity: "warning" });

  if (typeof bp !== "object" || bp === null) {
    err("$", "blueprint must be an object");
    return issues;
  }
  const b = bp as Partial<Blueprint>;

  if (b.blueprintVersion !== BLUEPRINT_VERSION)
    err("blueprintVersion", `expected '${BLUEPRINT_VERSION}'`);
  if (!b.name) err("name", "required");
  if (!b.description) warn("description", "missing project description");
  if (!b.stack?.language) err("stack.language", "required");
  if (!b.runCommands?.build) err("runCommands.build", "required — build is part of success criteria");
  if (!b.runCommands?.start) err("runCommands.start", "required");
  if (!b.runCommands?.install) err("runCommands.install", "required");

  if (!Array.isArray(b.files) || b.files.length === 0) {
    err("files", "at least one file plan entry required");
  } else {
    const seen = new Set<string>();
    for (const f of b.files) {
      if (!f.path) err("files[].path", "file entry missing path");
      else if (seen.has(f.path)) warn("files[].path", `duplicate file path '${f.path}'`);
      else seen.add(f.path);
      if (f.path && !f.purpose) warn(`files[${f.path}].purpose`, "file has no stated purpose");
    }
  }

  // API endpoints declared but no database is allowed (stateless), but flag
  // a database with entities and zero endpoints as suspicious for an app.
  if (b.database && b.database.engine !== "none" && (b.api?.length ?? 0) === 0 && b.kind === "api-service") {
    warn("api", "api-service has a database but no endpoints declared");
  }

  return issues;
}

export function hasBlockingIssues(issues: BlueprintIssue[]): boolean {
  return issues.some((i) => i.severity === "error");
}
