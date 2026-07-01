/**
 * Thin promise wrapper around child_process for running external commands.
 * Captures stdout/stderr, never throws on non-zero exit (returns code), and
 * supports a timeout. Used by env detection and the loop-engineering engine.
 */

import { spawn } from "node:child_process";

export interface ExecOptions {
  cwd?: string;
  /** Milliseconds before the process is killed. Default 60_000. */
  timeout?: number;
  /** Extra environment variables merged over process.env. */
  env?: Record<string, string>;
  /** Pipe child output live to this process's stdio. Default false. */
  inherit?: boolean;
}

export interface ExecResult {
  command: string;
  code: number | null;
  stdout: string;
  stderr: string;
  /** True when the process was killed by the timeout. */
  timedOut: boolean;
  durationMs: number;
}

export function execCommand(
  command: string,
  args: string[] = [],
  opts: ExecOptions = {},
): Promise<ExecResult> {
  const { cwd, timeout = 60_000, env, inherit = false } = opts;
  const start = Date.now();

  return new Promise((resolve) => {
    // On Windows, package-manager launchers are .cmd shims that require a shell
    // to resolve. To avoid Node's DEP0190 (passing an args array with
    // shell:true is deprecated and unescaped), we pass the whole invocation as
    // a single command string and an empty args array when a shell is used.
    const needsShell = process.platform === "win32" && /^(npm|npx|yarn|pnpm|opencode|aider)$/.test(command);
    const spawnCommand = needsShell ? [command, ...args].join(" ") : command;
    const spawnArgs = needsShell ? [] : args;

    const child = spawn(spawnCommand, spawnArgs, {
      cwd,
      env: { ...process.env, ...env },
      shell: needsShell,
      stdio: inherit ? "inherit" : ["ignore", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";
    let timedOut = false;

    if (!inherit) {
      child.stdout?.on("data", (d) => (stdout += d.toString()));
      child.stderr?.on("data", (d) => (stderr += d.toString()));
    }

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, timeout);

    child.on("error", (err) => {
      clearTimeout(timer);
      resolve({
        command: `${command} ${args.join(" ")}`.trim(),
        code: null,
        stdout,
        stderr: stderr || String(err),
        timedOut,
        durationMs: Date.now() - start,
      });
    });

    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({
        command: `${command} ${args.join(" ")}`.trim(),
        code,
        stdout: stdout.trim(),
        stderr: stderr.trim(),
        timedOut,
        durationMs: Date.now() - start,
      });
    });
  });
}

/** Run a command purely to read its version string; returns null if missing. */
export async function probeVersion(
  command: string,
  args: string[] = ["--version"],
): Promise<string | null> {
  const res = await execCommand(command, args, { timeout: 10_000 });
  if (res.code !== 0 && !res.stdout) return null;
  const out = (res.stdout || res.stderr).split("\n")[0]?.trim();
  return out || null;
}
