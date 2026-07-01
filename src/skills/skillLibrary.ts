/**
 * Skill library. Loads Anthropic-format SKILL.md skills installed via OpenSkills
 * (https://github.com/numman-ali/openskills) or Claude Code into `.claude/skills`
 * (project) and `~/.claude/skills` (global), and selects the ones relevant to a
 * project so their guidance can be injected into code generation.
 *
 * This is how AI_CODE "learns" new capabilities: `npx openskills install <repo>`
 * drops SKILL.md files on disk, and AI_CODE picks up the relevant ones and feeds
 * their guidance to the coding model — no fine-tuning required.
 *
 * SKILL.md uses the same frontmatter+body format as the vendored agent personas,
 * so we reuse that parser.
 */

import { readdir, readFile, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { parseAgentFile } from "../agents/loader.js";
import type { Blueprint } from "../blueprint/schema.js";

export interface Skill {
  name: string;
  slug: string;
  description: string;
  body: string;
  file: string;
}

async function isDir(p: string): Promise<boolean> {
  try {
    return (await stat(p)).isDirectory();
  } catch {
    return false;
  }
}

/** Read SKILL.md files under a skills root: <root>/<skill-name>/SKILL.md. */
async function loadFromRoot(root: string): Promise<Skill[]> {
  if (!(await isDir(root))) return [];
  const out: Skill[] = [];
  let entries: string[] = [];
  try {
    entries = await readdir(root);
  } catch {
    return [];
  }
  for (const name of entries) {
    const dir = path.join(root, name);
    if (!(await isDir(dir))) continue;
    const skillFile = path.join(dir, "SKILL.md");
    let content: string;
    try {
      content = await readFile(skillFile, "utf8");
    } catch {
      continue; // no SKILL.md in this dir
    }
    // Reuse the agent frontmatter parser; pass the skill folder name as the
    // synthetic filename so the slug is the skill's name, not "SKILL".
    const parsed = parseAgentFile(content, `${name}.md`, "skill");
    if (parsed) {
      out.push({
        name: parsed.name,
        slug: parsed.slug,
        description: parsed.description,
        body: parsed.systemPrompt,
        file: skillFile,
      });
    }
  }
  return out;
}

/** Candidate skill roots, project-first. */
export function skillRoots(projectDir?: string): string[] {
  const roots: string[] = [];
  if (projectDir) {
    roots.push(path.join(projectDir, ".claude", "skills"));
    roots.push(path.join(projectDir, ".agent", "skills"));
  }
  roots.push(path.join(process.cwd(), ".claude", "skills"));
  roots.push(path.join(os.homedir(), ".claude", "skills"));
  return [...new Set(roots)];
}

/** Load all installed skills (project + global), de-duplicated by slug. */
export async function loadInstalledSkills(projectDir?: string): Promise<Skill[]> {
  const seen = new Set<string>();
  const all: Skill[] = [];
  for (const root of skillRoots(projectDir)) {
    for (const s of await loadFromRoot(root)) {
      if (seen.has(s.slug)) continue;
      seen.add(s.slug);
      all.push(s);
    }
  }
  return all;
}

/** Terms describing what the project is about, for matching skills. */
function projectTerms(bp: Blueprint): string[] {
  const terms = [
    bp.kind,
    bp.stack.language,
    bp.stack.framework ?? "",
    bp.stack.ui ?? "",
    bp.stack.styling ?? "",
    ...bp.qualities,
    ...bp.constraints,
    ...bp.dependencies.map((d) => d.name),
  ];
  return terms
    .join(" ")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2);
}

/** Select the skills most relevant to a blueprint (description keyword match). */
export function selectSkills(skills: Skill[], bp: Blueprint, max = 3): Skill[] {
  const terms = new Set(projectTerms(bp));
  const scored = skills
    .map((s) => {
      const hay = `${s.name} ${s.description}`.toLowerCase();
      let score = 0;
      for (const t of terms) if (hay.includes(t)) score += 1;
      return { s, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);
  return scored.slice(0, max).map((x) => x.s);
}

/** Condensed guidance block from selected skills for the codegen prompt. */
export function skillsGuidance(skills: Skill[]): string {
  if (skills.length === 0) return "";
  const blocks = skills.map((s) => {
    const excerpt = s.body.replace(/\s+/g, " ").slice(0, 700);
    return `### Skill: ${s.name}\n${s.description}\n${excerpt}`;
  });
  return `RELEVANT INSTALLED SKILLS (apply their guidance):\n${blocks.join("\n\n")}`;
}
