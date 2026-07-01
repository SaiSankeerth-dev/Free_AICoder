/**
 * Stage 7–8: Blueprint Generation and Engineering Documents.
 */

import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Stage } from "../core/types.js";
import { generateBlueprint } from "../blueprint/generator.js";
import { generateDocuments } from "../blueprint/documents.js";
import { hasBlockingIssues, validateBlueprint } from "../blueprint/schema.js";

export const blueprintGenerationStage: Stage = {
  id: "blueprint-generation",
  title: "Blueprint Generation",
  async run(ctx) {
    if (!ctx.task || !ctx.environment) throw new Error("blueprint requires task analysis + environment");

    const bp = generateBlueprint(ctx.task, ctx.environment);
    const issues = validateBlueprint(bp);
    if (hasBlockingIssues(issues)) {
      const errs = issues.filter((i) => i.severity === "error").map((i) => `${i.path}: ${i.message}`);
      throw new Error(`generated blueprint is invalid:\n- ${errs.join("\n- ")}`);
    }

    ctx.blueprint = bp;

    await mkdir(ctx.workdir, { recursive: true });
    const file = path.join(ctx.workdir, "blueprint.json");
    await writeFile(file, JSON.stringify(bp, null, 2), "utf8");

    const log = ctx.logger.child("blueprint-generation");
    log.success(`blueprint.json written → ${file}`);
    log.info(`stack: ${bp.stack.language}/${bp.stack.framework ?? bp.stack.runtime}, ${bp.files.length} files planned`);
    const warns = issues.filter((i) => i.severity === "warning");
    if (warns.length) log.warn("warnings:\n- " + warns.map((w) => `${w.path}: ${w.message}`).join("\n- "));
  },
};

export const engineeringDocumentsStage: Stage = {
  id: "engineering-documents",
  title: "Engineering Documents",
  async run(ctx) {
    if (!ctx.blueprint) throw new Error("engineering documents require a blueprint");
    const docs = generateDocuments(ctx.blueprint);
    const docsDir = path.join(ctx.workdir, "docs");
    await mkdir(docsDir, { recursive: true });
    for (const doc of docs) {
      await writeFile(path.join(docsDir, doc.filename), doc.content, "utf8");
    }
    ctx.logger.child("engineering-documents").success(
      `${docs.length} docs written → ${docsDir} (${docs.map((d) => d.filename).join(", ")})`,
    );
  },
};
