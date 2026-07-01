/**
 * Environment detection. Probes the host for the tools AI_CODE relies on:
 * language runtimes, package managers, VCS, containers, browsers, and local
 * AI model runtimes (Ollama / LM Studio). Real detection — runs the actual
 * binaries — so downstream stages plan against ground truth, not assumptions.
 */

import os from "node:os";
import { execCommand, probeVersion } from "../core/exec.js";

export interface ToolInfo {
  name: string;
  present: boolean;
  version?: string;
}

export interface LocalModelRuntime {
  name: string;
  present: boolean;
  /** Model tags/ids the runtime reports as locally available. */
  models: string[];
}

export interface HostInfo {
  platform: NodeJS.Platform;
  arch: string;
  /** Logical CPU cores. */
  cpus: number;
  cpuModel: string;
  /** Total system memory in GB (rounded to 1 decimal). */
  totalMemGb: number;
  /** Free system memory in GB at detection time. */
  freeMemGb: number;
}

export interface EnvironmentReport {
  host: HostInfo;
  tools: ToolInfo[];
  localModels: LocalModelRuntime[];
  detectedAt: number;
}

/** Commands probed as { displayName: [bin, ...args] }. */
const TOOL_PROBES: Record<string, [string, string[]]> = {
  node: ["node", ["--version"]],
  npm: ["npm", ["--version"]],
  pnpm: ["pnpm", ["--version"]],
  yarn: ["yarn", ["--version"]],
  python: [process.platform === "win32" ? "python" : "python3", ["--version"]],
  pip: ["pip", ["--version"]],
  git: ["git", ["--version"]],
  docker: ["docker", ["--version"]],
  gh: ["gh", ["--version"]],
};

function toGb(bytes: number): number {
  return Math.round((bytes / 1024 ** 3) * 10) / 10;
}

function readHost(): HostInfo {
  const cpus = os.cpus();
  return {
    platform: process.platform,
    arch: process.arch,
    cpus: cpus.length,
    cpuModel: cpus[0]?.model.trim() ?? "unknown",
    totalMemGb: toGb(os.totalmem()),
    freeMemGb: toGb(os.freemem()),
  };
}

async function probeTools(): Promise<ToolInfo[]> {
  const entries = Object.entries(TOOL_PROBES);
  const infos = await Promise.all(
    entries.map(async ([name, [bin, args]]) => {
      const version = await probeVersion(bin, args);
      return { name, present: version !== null, version: version ?? undefined };
    }),
  );
  return infos;
}

/** Detect browsers in a cross-platform, best-effort way. */
async function probeBrowsers(): Promise<ToolInfo[]> {
  const result: ToolInfo[] = [];
  if (process.platform === "win32") {
    // Look for well-known install paths.
    const { existsSync } = await import("node:fs");
    const candidates: Record<string, string[]> = {
      chrome: [
        "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
        "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
      ],
      edge: ["C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe"],
      firefox: ["C:\\Program Files\\Mozilla Firefox\\firefox.exe"],
    };
    for (const [name, paths] of Object.entries(candidates)) {
      result.push({ name, present: paths.some((p) => existsSync(p)) });
    }
  } else {
    for (const [name, bin] of Object.entries({
      chrome: "google-chrome",
      chromium: "chromium",
      firefox: "firefox",
    })) {
      const which = await execCommand(process.platform === "darwin" ? "which" : "which", [bin], {
        timeout: 5000,
      });
      result.push({ name, present: which.code === 0 });
    }
  }
  return result;
}

async function probeLocalModels(): Promise<LocalModelRuntime[]> {
  const runtimes: LocalModelRuntime[] = [];

  // Ollama — `ollama list` prints a table of installed models.
  const ollama = await execCommand("ollama", ["list"], { timeout: 8000 });
  if (ollama.code === 0) {
    const models = ollama.stdout
      .split("\n")
      .slice(1) // header
      .map((l) => l.split(/\s+/)[0])
      .filter((m): m is string => !!m && m.length > 0);
    runtimes.push({ name: "ollama", present: true, models });
  } else {
    runtimes.push({ name: "ollama", present: false, models: [] });
  }

  return runtimes;
}

export async function detectEnvironment(): Promise<EnvironmentReport> {
  const [tools, browsers, localModels] = await Promise.all([
    probeTools(),
    probeBrowsers(),
    probeLocalModels(),
  ]);

  return {
    host: readHost(),
    tools: [...tools, ...browsers.map((b) => ({ ...b, name: `browser:${b.name}` }))],
    localModels,
    detectedAt: Date.now(),
  };
}

/** Convenience: does the report contain a present tool with this name? */
export function hasTool(report: EnvironmentReport, name: string): boolean {
  return report.tools.some((t) => t.name === name && t.present);
}
