/**
 * Project naming. Derives a clean, lowercase, kebab-case folder name from the
 * primary intent of a user prompt — not the whole prompt, not random strings.
 *
 *   "Build a futuristic AI Galaxy website" → "ai-galaxy"
 *   "Create an Expense Tracker"            → "expense-tracker"
 *   "Build a Food Delivery App"            → "food-delivery"
 *   "Create a Portfolio Website"           → "portfolio"
 *   "Build a Notes App"                    → "notes-app"
 */

import { access, readdir } from "node:fs/promises";
import path from "node:path";

/** Action verbs that start prompts. */
const VERBS = new Set([
  "build", "create", "make", "develop", "design", "generate", "implement",
  "code", "write", "produce", "set", "setup", "scaffold", "give", "want",
]);

/** Articles, conjunctions, fillers. */
const FILLERS = new Set([
  "a", "an", "the", "my", "our", "your", "this", "that", "for", "with", "and",
  "or", "to", "of", "in", "on", "using", "featuring", "please", "me", "us",
  "some", "into", "as", "by", "it", "its", "their",
]);

/** Marketing/quality adjectives that aren't part of the project identity. */
const DESCRIPTORS = new Set([
  "futuristic", "premium", "modern", "cinematic", "production", "ready",
  "simple", "basic", "beautiful", "stunning", "advanced", "responsive",
  "sleek", "minimal", "minimalistic", "clean", "professional", "awesome",
  "cool", "nice", "elegant", "immersive", "interactive", "dynamic", "fancy",
  "complete", "full", "fullstack", "robust", "scalable", "secure", "fast",
  "high", "end", "next", "gen", "smooth", "real", "time",
]);

/** Tech/stack tokens — describe HOW, not WHAT the project is. */
const TECH_WORDS = new Set([
  "react", "typescript", "ts", "javascript", "js", "vite", "nextjs", "next",
  "node", "nodejs", "python", "django", "flask", "fastapi", "vue", "svelte",
  "angular", "tailwind", "tailwindcss", "css", "html", "express", "graphql",
  "rest", "api", "sql", "postgres", "postgresql", "mysql", "mongodb", "mongo",
  "sqlite", "prisma", "threejs", "webgl", "three",
]);

/** Generic site nouns: always dropped from the name. */
const GENERIC_ALWAYS = new Set(["website", "site", "webpage", "page", "web", "landing"]);

/** Generic app nouns: dropped only when other intent words remain. */
const GENERIC_MAYBE = new Set(["app", "application", "tool", "platform", "system", "service"]);

function tokenize(prompt: string): string[] {
  return prompt
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ") // punctuation → space (handles "+", ":", "-")
    .split(/\s+/)
    .filter(Boolean);
}

/**
 * Derive a kebab-case project name from a prompt. Returns "project" if no
 * meaningful intent words can be extracted.
 */
export function deriveProjectName(prompt: string): string {
  const tokens = tokenize(prompt);

  // Keep only intent-bearing words.
  let words = tokens.filter(
    (w) =>
      !VERBS.has(w) &&
      !FILLERS.has(w) &&
      !DESCRIPTORS.has(w) &&
      !TECH_WORDS.has(w) &&
      !GENERIC_ALWAYS.has(w) &&
      w.length > 1,
  );

  // Drop a generic app noun only if it isn't the sole remaining word
  // ("food delivery app" → food-delivery; "notes app" → notes-app).
  const nonGeneric = words.filter((w) => !GENERIC_MAYBE.has(w));
  if (nonGeneric.length >= 2) {
    words = nonGeneric;
  }

  // Cap length for a clean folder name.
  const name = words.slice(0, 3).join("-");
  return name || "project";
}

async function exists(p: string): Promise<boolean> {
  try {
    await access(p);
    return true;
  } catch {
    return false;
  }
}

/**
 * Resolve a unique folder name within `projectsRoot`. If `base` is free, returns
 * it; otherwise appends -v2, -v3, … and finally a timestamp suffix as a last
 * resort. Returns the name only (not the full path).
 */
export async function uniqueProjectName(projectsRoot: string, base: string): Promise<string> {
  if (!(await exists(path.join(projectsRoot, base)))) return base;

  for (let v = 2; v <= 99; v++) {
    const candidate = `${base}-v${v}`;
    if (!(await exists(path.join(projectsRoot, candidate)))) return candidate;
  }

  // Extremely unlikely fallback: timestamped name.
  const d = new Date();
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}-${String(d.getHours()).padStart(2, "0")}${String(d.getMinutes()).padStart(2, "0")}`;
  return `${base}-${stamp}`;
}

/** Keywords extracted from the prompt (the name's components), for metadata. */
export function projectKeywords(prompt: string): string[] {
  return deriveProjectName(prompt).split("-").filter((w) => w !== "project");
}

/** List existing project folder names under projectsRoot (best-effort). */
export async function listProjectFolders(projectsRoot: string): Promise<string[]> {
  try {
    const entries = await readdir(projectsRoot, { withFileTypes: true });
    return entries.filter((e) => e.isDirectory()).map((e) => e.name);
  } catch {
    return [];
  }
}
