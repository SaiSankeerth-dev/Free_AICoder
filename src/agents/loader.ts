/**
 * Agent loader. Reads the vendored agent persona library (Markdown files with
 * YAML frontmatter) into structured Agent objects. Each agent is a specialist
 * persona — name, description, division, and a system-prompt body — used to
 * steer the coding/debug models during Multi-Agent Engineering.
 *
 * Frontmatter parsing is a deliberately small YAML subset (flat `key: value`
 * pairs between `---` fences); the library uses no nested frontmatter, so no
 * YAML dependency is needed.
 */

import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export interface Agent {
  /** Display name from frontmatter, e.g. "Backend Architect". */
  name: string;
  /** Stable slug derived from the filename, e.g. "engineering-backend-architect". */
  slug: string;
  /** Division directory, e.g. "engineering". */
  division: string;
  description: string;
  color?: string;
  emoji?: string;
  vibe?: string;
  /** The Markdown body after the frontmatter — the agent's system prompt. */
  systemPrompt: string;
  /** Absolute source path. */
  file: string;
}

export interface DivisionMeta {
  label: string;
  icon: string;
  color: string;
}

const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/;

/** Parse a flat `key: value` YAML subset. Strips matching surrounding quotes. */
function parseFrontmatter(block: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const raw of block.split(/\r?\n/)) {
    const line = raw.trimEnd();
    if (!line || line.startsWith("#")) continue;
    const idx = line.indexOf(":");
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim();
    let value = line.slice(idx + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    out[key] = value;
  }
  return out;
}

function slugFromFile(file: string): string {
  return path.basename(file, ".md");
}

export function parseAgentFile(content: string, file: string, division: string): Agent | null {
  const m = content.match(FRONTMATTER);
  if (!m) return null; // not a frontmatter agent (e.g. a playbook)
  const fm = parseFrontmatter(m[1]!);
  if (!fm["name"]) return null;
  return {
    name: fm["name"],
    slug: slugFromFile(file),
    division,
    description: fm["description"] ?? "",
    color: fm["color"],
    emoji: fm["emoji"],
    vibe: fm["vibe"],
    systemPrompt: (m[2] ?? "").trim(),
    file,
  };
}

/** Default location of the vendored agent library: <repo>/agents. */
export function defaultAgentsDir(): string {
  // src/agents/loader.ts → ../../agents
  const here = path.dirname(fileURLToPath(import.meta.url));
  return path.resolve(here, "..", "..", "agents");
}

async function isDir(p: string): Promise<boolean> {
  try {
    return (await stat(p)).isDirectory();
  } catch {
    return false;
  }
}

export interface LoadedLibrary {
  agents: Agent[];
  divisions: Record<string, DivisionMeta>;
  /** Files that looked like agents but failed to parse. */
  skipped: string[];
}

export async function loadAgentLibrary(dir = defaultAgentsDir()): Promise<LoadedLibrary> {
  const agents: Agent[] = [];
  const skipped: string[] = [];
  let divisions: Record<string, DivisionMeta> = {};

  // divisions.json (optional).
  try {
    const raw = await readFile(path.join(dir, "divisions.json"), "utf8");
    const parsed = JSON.parse(raw) as { divisions?: Record<string, DivisionMeta> };
    divisions = parsed.divisions ?? {};
  } catch {
    /* no divisions.json — derive from directories */
  }

  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const division = entry.name;
    const divDir = path.join(dir, division);
    if (!(await isDir(divDir))) continue;

    const files = await readdir(divDir);
    for (const f of files) {
      if (!f.endsWith(".md")) continue;
      const full = path.join(divDir, f);
      const content = await readFile(full, "utf8");
      const agent = parseAgentFile(content, full, division);
      if (agent) agents.push(agent);
      else skipped.push(full);
    }

    if (!divisions[division]) {
      divisions[division] = { label: division, icon: "Box", color: "#888888" };
    }
  }

  agents.sort((a, b) => a.slug.localeCompare(b.slug));
  return { agents, divisions, skipped };
}
