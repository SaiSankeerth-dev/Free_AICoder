/**
 * Scaffold generator. The deterministic floor for the loop's `generate` hook:
 * it materializes the blueprint's file plan as real files in the workdir —
 * a correct package.json/manifest plus stub source files annotated with their
 * stated purpose.
 *
 * This is NOT a substitute for code synthesis by a coding model; it produces a
 * buildable skeleton and a faithful project structure. The repair hook here is
 * intentionally honest: without a coding model it cannot author fixes, so it
 * throws — the loop will then stop and report rather than fake convergence.
 */

import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Blueprint } from "../blueprint/schema.js";
import { renderManifest } from "../blueprint/manifest.js";
import type { LoopHooks, RepairContext } from "./engine.js";

function stubFor(filePath: string, purpose: string, bp: Blueprint): string {
  const ext = path.extname(filePath);
  const header = `${purpose} — scaffolded by AI_CODE for ${bp.name}. Replace with real implementation.`;
  switch (ext) {
    case ".ts":
    case ".tsx":
    case ".js":
    case ".jsx":
      return `// ${header}\nexport {};\n`;
    case ".py":
      return `"""${header}"""\n`;
    case ".css":
      return `/* ${header} */\n`;
    case ".md":
      return `# ${path.basename(filePath)}\n\n${purpose}\n`;
    case ".prisma":
      return `// ${header}\n`;
    case ".json":
      return `{}\n`;
    default:
      return `${header}\n`;
  }
}

export class ScaffoldGenerator implements LoopHooks {
  async generate(blueprint: Blueprint, workdir: string, _iteration: number): Promise<string> {
    let written = 0;
    for (const entry of blueprint.files) {
      const abs = path.join(workdir, entry.path);
      await mkdir(path.dirname(abs), { recursive: true });

      const content =
        renderManifest(blueprint, entry.path) ?? stubFor(entry.path, entry.purpose, blueprint);
      await writeFile(abs, content, "utf8");
      written++;
    }
    return `scaffolded ${written} file(s) from blueprint`;
  }

  async repair(ctx: RepairContext): Promise<string> {
    const phases = ctx.failures.map((f) => f.phase).join(", ");
    throw new Error(
      `scaffold generator cannot repair (failed: ${phases}). Wire a coding/debug model to author fixes.`,
    );
  }
}
