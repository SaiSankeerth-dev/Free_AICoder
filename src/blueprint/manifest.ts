/**
 * Deterministic project manifests (package.json / requirements.txt) generated
 * straight from the blueprint. These files encode the dependency contract and
 * run scripts — letting an LLM author them invites invalid versions, peer
 * conflicts, and script drift, which is the single biggest cause of install
 * failures. So AI_CODE always writes them itself; the model authors only source.
 */

import type { Blueprint } from "./schema.js";

/** True if this path is a manifest AI_CODE should own (not the model). */
export function isManifestPath(path: string, language: string): boolean {
  if (language === "Python") return /(^|\/)requirements\.txt$/.test(path);
  return /(^|\/)package\.json$/.test(path);
}

/** Default script bodies when a blueprint doesn't specify packageScripts. */
function fallbackScripts(bp: Blueprint): Record<string, string> {
  const isVite = bp.stack.framework?.toLowerCase().includes("vite");
  const isNext = bp.stack.framework?.toLowerCase().includes("next");
  if (isVite) return { dev: "vite", build: "vite build", preview: "vite preview" };
  if (isNext) return { dev: "next dev", build: "next build", start: "next start" };
  // Generic Node/TS (CLI/library): compile with tsc.
  return { build: "tsc", dev: "tsx src/index.ts" };
}

export function nodePackageJson(bp: Blueprint): string {
  const dependencies: Record<string, string> = {};
  const devDependencies: Record<string, string> = {};
  for (const d of bp.dependencies) {
    (d.dev ? devDependencies : dependencies)[d.name] = d.version;
  }

  const scripts = bp.packageScripts ?? fallbackScripts(bp);

  // ESM ("type":"module") for bundler stacks (Vite/Next handle ESM natively).
  // A plain `tsc` CLI compiles to CommonJS by default, so forcing ESM there
  // breaks `node dist/cli.js` ("exports is not defined"). Omit type → CJS.
  const isBundler = /vite|next/i.test(bp.stack.framework ?? "") || /vite|next/.test(scripts["build"] ?? "");
  const manifest: Record<string, unknown> = {
    name: bp.name,
    version: "0.1.0",
    private: true,
    ...(isBundler ? { type: "module" } : {}),
    scripts,
    dependencies,
    devDependencies,
  };
  return JSON.stringify(manifest, null, 2) + "\n";
}

export function pythonRequirements(bp: Blueprint): string {
  const lines = bp.dependencies.map((d) => (d.version && d.version !== "*" ? `${d.name}${d.version}` : d.name));
  return lines.join("\n") + "\n";
}

/** Render whichever manifest matches this path, or null if not a manifest. */
export function renderManifest(bp: Blueprint, path: string): string | null {
  if (!isManifestPath(path, bp.stack.language)) return null;
  return bp.stack.language === "Python" ? pythonRequirements(bp) : nodePackageJson(bp);
}
