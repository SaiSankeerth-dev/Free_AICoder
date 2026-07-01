#!/usr/bin/env node
/**
 * AI_CODE CLI. Usage:
 *
 *   aicode "build a food delivery app"            # plan + scaffold (dry)
 *   aicode build "..." --out ./my-app --execute   # run the real loop
 *   aicode plan "..."                             # analysis-only summary
 *
 * Flags:
 *   --out <dir>      target directory for the generated project
 *   --execute        run the real install/build/run/validate loop
 *   --github         allow local git init in the delivery stage
 *   --max-loops <n>  loop iteration cap (default 10)
 *   --verbose        debug logging
 */

import path from "node:path";
import { Logger } from "./core/logger.js";
import { runPipeline } from "./index.js";
import type { LogLevel } from "./core/logger.js";
import { deriveProjectName, uniqueProjectName } from "./workspace/naming.js";

interface ParsedArgs {
  command: string;
  prompt: string;
  out: string;
  execute: boolean;
  github: boolean;
  maxLoops: number;
  verbose: boolean;
  backend: "model" | "opencode";
}

function parseArgs(argv: string[]): ParsedArgs {
  const args = [...argv];
  const flags = {
    out: "",
    execute: false,
    github: false,
    maxLoops: 10,
    verbose: false,
    backend: "model" as "model" | "opencode",
  };
  const positionals: string[] = [];

  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    switch (a) {
      case "--out":
      case "-o":
        flags.out = args[++i] ?? "";
        break;
      case "--execute":
        flags.execute = true;
        break;
      case "--github":
        flags.github = true;
        break;
      case "--max-loops":
        flags.maxLoops = Number(args[++i] ?? "10") || 10;
        break;
      case "--backend":
        flags.backend = args[++i] === "opencode" ? "opencode" : "model";
        break;
      case "--verbose":
      case "-v":
        flags.verbose = true;
        break;
      default:
        positionals.push(a);
    }
  }

  const known = ["plan", "build", "run", "agents", "projects", "help"];
  let command = "build";
  let promptParts = positionals;
  if (positionals[0] && known.includes(positionals[0])) {
    command = positionals[0];
    promptParts = positionals.slice(1);
  }
  const prompt = promptParts.join(" ").trim();

  // `out` is the raw --out value (may be empty); the final project directory is
  // resolved in main() so it can use smart naming + collision handling.
  return { command, prompt, out: flags.out, execute: flags.execute, github: flags.github, maxLoops: flags.maxLoops, verbose: flags.verbose, backend: flags.backend };
}

const HELP = `AI_CODE — Autonomous Software Engineering Platform

Usage:
  aicode "<idea>"                 Plan + scaffold a project (dry run)
  aicode build "<idea>" --execute Run the full build/validate loop
  aicode plan "<idea>"            Analysis + blueprint only
  aicode agents ["<keywords>"]    List/search the specialist agent library
  aicode projects                 List all generated projects (from index.json)
  aicode help                     Show this help

Flags:
  --out, -o <dir>   Output directory (default: output/<slug>)
  --execute         Run the real install/build/run/validate loop
  --github          Allow local git init in delivery
  --max-loops <n>   Loop iteration cap (default 10)
  --backend <name>  Code engine: 'model' (default) or 'opencode' (OpenCode CLI agent)
  --verbose, -v     Debug logging
`;

async function agentsCommand(query: string, verbose: boolean): Promise<void> {
  const { AgentRegistry } = await import("./agents/registry.js");
  const registry = await AgentRegistry.load();
  const out = process.stdout;

  if (!query) {
    out.write(`Agent library: ${registry.size} agents across ${registry.divisionsList().length} divisions\n\n`);
    for (const div of registry.divisionsList()) {
      const agents = registry.inDivision(div);
      out.write(`  ${div.padEnd(20)} ${String(agents.length).padStart(3)} agents\n`);
    }
    out.write(`\nSearch: aicode agents "<keywords>"\n`);
    return;
  }

  const hits = registry.search(query, { limit: verbose ? 25 : 10 });
  out.write(`Top matches for "${query}":\n\n`);
  for (const a of hits) {
    out.write(`  ${a.emoji ?? "•"} ${a.name}  [${a.division}]  (${a.slug})\n`);
    if (verbose) out.write(`      ${a.description.slice(0, 100)}\n`);
  }
  if (hits.length === 0) out.write("  no matches\n");
}

async function projectsCommand(): Promise<void> {
  const { readFile } = await import("node:fs/promises");
  const file = path.resolve("projects", "index.json");
  const out = process.stdout;
  try {
    const index = JSON.parse(await readFile(file, "utf8")) as {
      projects: Array<{ folder: string; type: string; techStack: string; status: string; prompt: string }>;
    };
    if (!index.projects?.length) {
      out.write("No projects yet. Run: aicode build \"<idea>\" --execute\n");
      return;
    }
    out.write(`${index.projects.length} project(s) in ./projects:\n\n`);
    for (const p of index.projects) {
      out.write(`  ${p.folder.padEnd(24)} ${p.status.padEnd(10)} ${p.type.padEnd(11)} ${p.techStack}\n`);
      out.write(`  ${" ".repeat(24)} ${p.prompt.slice(0, 70)}\n`);
    }
  } catch {
    out.write("No projects/index.json found. Generate a project first.\n");
  }
}

async function main(): Promise<void> {
  const parsed = parseArgs(process.argv.slice(2));

  if (parsed.command === "agents") {
    await agentsCommand(parsed.prompt, parsed.verbose);
    return;
  }

  if (parsed.command === "projects") {
    await projectsCommand();
    return;
  }

  if (parsed.command === "help" || (!parsed.prompt && parsed.command !== "help")) {
    process.stdout.write(HELP);
    if (!parsed.prompt) process.exitCode = parsed.command === "help" ? 0 : 1;
    return;
  }

  const level: LogLevel = parsed.verbose ? "debug" : "info";
  const logger = new Logger({ minLevel: level });

  // Resolve the project directory. By default every project lives under
  // ./projects/<smart-name>, with collision handling (-v2, -v3, …). An explicit
  // --out overrides this.
  let workdir: string;
  if (parsed.out) {
    workdir = path.resolve(parsed.out);
  } else {
    const projectsRoot = path.resolve("projects");
    const base = deriveProjectName(parsed.prompt);
    const name = await uniqueProjectName(projectsRoot, base);
    workdir = path.join(projectsRoot, name);
  }

  logger.info(`AI_CODE — idea: "${parsed.prompt}"`);
  logger.info(`project: ${path.basename(workdir)}  |  ${workdir}  |  mode: ${parsed.execute ? "execute" : "dry"}`);

  const { result, context } = await runPipeline({
    prompt: parsed.prompt,
    workdir,
    flags: {
      executeBuild: parsed.command === "plan" ? false : parsed.execute,
      allowGithub: parsed.github,
      maxLoops: parsed.maxLoops,
      backend: parsed.backend,
    },
    logger,
  });

  // Final report.
  logger.info("─".repeat(48));
  for (const r of result.results) {
    const mark = r.status === "ok" ? "✔" : r.status === "skipped" ? "⏭" : r.status === "failed" ? "x" : "•";
    const ms = r.finishedAt ? `${r.finishedAt - r.startedAt}ms` : "";
    logger.info(`${mark} ${r.stage.padEnd(24)} ${r.status.padEnd(8)} ${ms}${r.error ? "  " + r.error : ""}`);
  }

  if (result.ok) {
    logger.success(`Pipeline complete. Blueprint + docs in ${path.resolve(context.workdir)}`);
    if (!parsed.execute && parsed.command !== "plan") {
      logger.info("Dry run: re-run with --execute to build, run, validate, and repair.");
    }
  } else {
    logger.error(`Pipeline failed${result.abortedAt ? ` at ${result.abortedAt}` : ""}.`);
    process.exitCode = 1;
  }
}

main().catch((err) => {
  process.stderr.write(`fatal: ${err instanceof Error ? err.stack : String(err)}\n`);
  process.exitCode = 1;
});
