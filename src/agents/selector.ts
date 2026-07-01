/**
 * Agent selection. Picks a specialist roster from the vendored library for a
 * given blueprint, realizing the vision's named agents (Research, Architect,
 * Frontend, Backend, Database, QA, Security, Performance, Deployment, Review).
 *
 * Each role resolves to a concrete library agent by trying preferred slugs
 * first, then a keyword fallback, then a division default. Roles that don't
 * apply to the project (e.g. Frontend for a CLI tool) are omitted.
 */

import type { Blueprint } from "../blueprint/schema.js";
import type { Agent } from "./loader.js";
import type { AgentRegistry } from "./registry.js";

export type AgentRole =
  | "research"
  | "architect"
  | "frontend"
  | "backend"
  | "database"
  | "security"
  | "qa"
  | "performance"
  | "deployment"
  | "review";

interface RoleRule {
  role: AgentRole;
  /** Preferred agent slugs, best-first. */
  prefer: string[];
  /** Keyword fallback query. */
  query: string;
  /** Division to bias the fallback search. */
  division?: string;
  /** Decide whether this role applies to the blueprint. */
  applies(bp: Blueprint): boolean;
}

const hasFrontend = (bp: Blueprint) =>
  bp.kind === "web-app" || bp.kind === "web-site" || bp.kind === "mobile-app" || bp.kind === "desktop-app";
const hasBackend = (bp: Blueprint) =>
  bp.api.length > 0 || bp.database.engine !== "none" || bp.kind === "api-service";

const RULES: RoleRule[] = [
  {
    role: "research",
    prefer: ["product-trend-researcher", "design-ux-researcher"],
    query: "research analysis",
    applies: () => true,
  },
  {
    role: "architect",
    prefer: ["engineering-software-architect", "engineering-backend-architect"],
    query: "software architect system design",
    division: "engineering",
    applies: () => true,
  },
  {
    role: "frontend",
    prefer: ["engineering-frontend-developer", "engineering-mobile-app-builder"],
    query: "frontend developer ui",
    division: "engineering",
    applies: hasFrontend,
  },
  {
    role: "backend",
    prefer: ["engineering-backend-architect", "engineering-senior-developer"],
    query: "backend api server",
    division: "engineering",
    applies: hasBackend,
  },
  {
    role: "database",
    prefer: ["engineering-database-optimizer", "engineering-data-engineer"],
    query: "database schema optimization",
    division: "engineering",
    applies: (bp) => bp.database.engine !== "none",
  },
  {
    role: "security",
    prefer: ["security-architect", "security-appsec-engineer"],
    query: "application security",
    division: "security",
    applies: (bp) => bp.qualities.some((q) => /secur/i.test(q)) || hasBackend(bp),
  },
  {
    role: "qa",
    prefer: ["testing-api-tester", "testing-reality-checker"],
    query: "test quality assurance",
    division: "testing",
    applies: () => true,
  },
  {
    role: "performance",
    prefer: ["testing-performance-benchmarker", "engineering-autonomous-optimization-architect"],
    query: "performance benchmark optimization",
    applies: (bp) => bp.qualities.some((q) => /perf|scal/i.test(q)),
  },
  {
    role: "deployment",
    prefer: ["engineering-devops-automator", "engineering-sre"],
    query: "devops deployment ci cd",
    division: "engineering",
    applies: () => true,
  },
  {
    role: "review",
    prefer: ["engineering-code-reviewer", "engineering-minimal-change-engineer"],
    query: "code review",
    division: "engineering",
    applies: () => true,
  },
];

export interface RosterEntry {
  role: AgentRole;
  agent: Agent;
  reason: string;
}

export function selectRoster(registry: AgentRegistry, bp: Blueprint): RosterEntry[] {
  const roster: RosterEntry[] = [];
  for (const rule of RULES) {
    if (!rule.applies(bp)) continue;

    let agent = registry.firstBySlug(rule.prefer);
    let reason = agent ? `preferred slug ${agent.slug}` : "";
    if (!agent) {
      const hits = registry.search(rule.query, { division: rule.division, limit: 1 });
      agent = hits[0];
      reason = agent ? `keyword match '${rule.query}'` : "";
    }
    if (!agent && rule.division) {
      agent = registry.inDivision(rule.division)[0];
      reason = agent ? `division default ${rule.division}` : "";
    }
    if (agent) roster.push({ role: rule.role, agent, reason });
  }
  return roster;
}

/** Pick the most relevant roster agent to author a given file path. */
export function agentForFile(roster: RosterEntry[], filePath: string): RosterEntry | undefined {
  const p = filePath.toLowerCase();
  const pick = (role: AgentRole) => roster.find((r) => r.role === role);

  // Order matters: API/database/test paths are checked before the broad
  // frontend rule, since e.g. "app/api/x/route.ts" lives under app/ but is
  // backend, not UI.
  if (/(^|\/)(prisma|migrations|db|models?)\//.test(p) || /schema\.(prisma|sql)$/.test(p)) {
    return pick("database") ?? pick("backend");
  }
  if (/(^|\/)api\//.test(p) || /route\.ts$/.test(p) || /(^|\/)(server|controllers?|services?)\//.test(p)) {
    return pick("backend") ?? pick("architect");
  }
  if (/(test|spec)\./.test(p) || /(^|\/)(tests?|__tests__)\//.test(p)) {
    return pick("qa");
  }
  if (/\.(css|scss)$/.test(p) || /(^|\/)(app|pages|components|ui)\//.test(p) || /\.(tsx|jsx)$/.test(p)) {
    return pick("frontend") ?? pick("architect");
  }
  if (/(dockerfile|\.ya?ml$|\.github\/)/.test(p) || /deploy/.test(p)) {
    return pick("deployment");
  }
  // Config/manifest/entry → architect owns the overall structure.
  return pick("architect") ?? pick("backend") ?? roster[0];
}
