/**
 * OpenCode backend — an alternative code generation/repair worker that
 * delegates to the OpenCode CLI (https://opencode.ai) instead of raw
 * model-completion + block parsing.
 *
 * OpenCode is a full autonomous coding agent: it reads the project, edits files
 * in place, and runs with a configurable model — including free cloud models
 * (opencode/*-free) and local Ollama. This typically produces more coherent
 * multi-file changes than a single completion call.
 *
 * Opt in with `--backend opencode` (or AICODE_BACKEND=opencode). The model is
 * `AICODE_OPENCODE_MODEL` (default a free OpenCode model). Requires the
 * `opencode` binary on PATH; falls back to the model backend otherwise.
 */

import { writeFile } from "node:fs/promises";
import path from "node:path";
import { execCommand } from "../core/exec.js";
import type { Logger } from "../core/logger.js";
import type { Blueprint } from "../blueprint/schema.js";
import { guidelinesFor } from "../blueprint/designGuidelines.js";
import type { LoopHooks, RepairContext } from "../loop/engine.js";

const DEFAULT_MODEL = process.env["AICODE_OPENCODE_MODEL"] ?? "opencode/deepseek-v4-flash-free";

export interface OpenCodeOptions {
  model?: string;
  /** Per-invocation timeout (ms). Agent runs can be long. */
  timeout?: number;
}

/** Is the opencode CLI available on this host? */
export async function opencodeAvailable(): Promise<boolean> {
  const res = await execCommand("opencode", ["--version"], { timeout: 10_000 });
  return res.code === 0;
}

export class OpenCodeHooks implements LoopHooks {
  private readonly log: Logger;
  private readonly model: string;
  private readonly timeout: number;

  constructor(log: Logger, opts: OpenCodeOptions = {}) {
    this.log = log.child("opencode");
    this.model = opts.model ?? DEFAULT_MODEL;
    this.timeout = opts.timeout ?? 600_000;
  }

  /**
   * Run opencode in the project directory. The full (multi-line) instruction is
   * written to a task file and opencode is given a SHORT message pointing at it
   * — a long multi-line message as a CLI arg breaks shell quoting on Windows.
   */
  private async run(instruction: string, workdir: string): Promise<void> {
    const taskFile = ".aicode-task.md";
    await writeFile(path.join(workdir, taskFile), instruction, "utf8");
    const message = `Read the file ${taskFile} in this directory and fully complete the task it describes. Then stop.`;
    const res = await execCommand(
      "opencode",
      ["run", message, "-m", this.model, "--log-level", "ERROR"],
      { cwd: workdir, timeout: this.timeout },
    );
    if (res.code !== 0) {
      throw new Error(`opencode run failed (exit ${res.code}): ${(res.stderr || res.stdout || "no output").slice(-400)}`);
    }
  }

  async generate(blueprint: Blueprint, workdir: string, iteration: number): Promise<string> {
    const isReact = /react|vite|next/i.test(`${blueprint.stack.framework ?? ""} ${blueprint.stack.ui ?? ""}`);
    const guidelines = guidelinesFor(blueprint.kind, isReact);
    const fileList = blueprint.files.map((f) => `- ${f.path}: ${f.purpose}`).join("\n");
    const deps = blueprint.dependencies.map((d) => d.name).join(", ");

    const message = [
      `Build this project. The blueprint is in blueprint.json. Create EVERY file below with complete, correct, production-quality code.`,
      `Project: ${blueprint.name} — ${blueprint.description}`,
      `Stack: ${blueprint.stack.language}/${blueprint.stack.framework ?? blueprint.stack.runtime}.`,
      `Use ONLY these installed packages (do not add others): ${deps}.`,
      `Do NOT edit package.json — it is already correct.`,
      `Files to create:\n${fileList}`,
      guidelines ? `\n${guidelines}` : "",
    ]
      .filter(Boolean)
      .join("\n");

    await this.run(message, workdir);
    return `generated via opencode (${this.model}, iter ${iteration})`;
  }

  async repair(ctx: RepairContext): Promise<string> {
    const { failures, workdir } = ctx;
    const diagnostics = failures
      .map((f) => `[${f.phase}] ${f.detail}\n${f.diagnostics ?? ""}`)
      .join("\n\n");
    const message = [
      `The build/validation failed. Fix the code so it passes. Diagnostics:`,
      diagnostics,
      `Change only the files needed. Do NOT edit package.json. Use only installed packages — if a module is "not found", remove that import.`,
    ].join("\n");

    await this.run(message, workdir);
    return `repaired via opencode (${this.model})`;
  }
}
