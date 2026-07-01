/**
 * Minimal structured logger. No deps. Supports levels, stage scoping, and
 * timing. Output is human-readable in a terminal; can be made JSON later.
 */

export type LogLevel = "debug" | "info" | "warn" | "error" | "success";

const LEVEL_ORDER: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  success: 25,
  warn: 30,
  error: 40,
};

const COLOR: Record<LogLevel, string> = {
  debug: "\x1b[90m", // gray
  info: "\x1b[36m", // cyan
  success: "\x1b[32m", // green
  warn: "\x1b[33m", // yellow
  error: "\x1b[31m", // red
};
const RESET = "\x1b[0m";
const DIM = "\x1b[2m";

export interface LoggerOptions {
  minLevel?: LogLevel;
  color?: boolean;
  scope?: string;
}

export class Logger {
  private minLevel: LogLevel;
  private color: boolean;
  private scope: string | undefined;

  constructor(opts: LoggerOptions = {}) {
    this.minLevel = opts.minLevel ?? "info";
    this.color = opts.color ?? !process.env["NO_COLOR"];
    this.scope = opts.scope;
  }

  child(scope: string): Logger {
    return new Logger({
      minLevel: this.minLevel,
      color: this.color,
      scope: this.scope ? `${this.scope}:${scope}` : scope,
    });
  }

  setLevel(level: LogLevel): void {
    this.minLevel = level;
  }

  private emit(level: LogLevel, msg: string, meta?: unknown): void {
    if (LEVEL_ORDER[level] < LEVEL_ORDER[this.minLevel]) return;
    const tag = level.toUpperCase().padEnd(7);
    const scope = this.scope ? `${DIM}[${this.scope}]${RESET} ` : "";
    const head = this.color ? `${COLOR[level]}${tag}${RESET}` : tag;
    const line = `${head} ${scope}${msg}`;
    const stream = level === "error" || level === "warn" ? process.stderr : process.stdout;
    stream.write(line + "\n");
    if (meta !== undefined) {
      const text = typeof meta === "string" ? meta : JSON.stringify(meta, null, 2);
      stream.write(`${DIM}${indent(text)}${RESET}\n`);
    }
  }

  debug(msg: string, meta?: unknown): void {
    this.emit("debug", msg, meta);
  }
  info(msg: string, meta?: unknown): void {
    this.emit("info", msg, meta);
  }
  success(msg: string, meta?: unknown): void {
    this.emit("success", msg, meta);
  }
  warn(msg: string, meta?: unknown): void {
    this.emit("warn", msg, meta);
  }
  error(msg: string, meta?: unknown): void {
    this.emit("error", msg, meta);
  }

  /** Run an async fn, logging start/finish and elapsed ms. */
  async time<T>(label: string, fn: () => Promise<T>): Promise<T> {
    const start = Date.now();
    this.info(`▶ ${label}`);
    try {
      const result = await fn();
      this.success(`✔ ${label} ${DIM}(${Date.now() - start}ms)${RESET}`);
      return result;
    } catch (err) {
      this.error(`x ${label} failed ${DIM}(${Date.now() - start}ms)${RESET}`);
      throw err;
    }
  }
}

function indent(text: string, pad = "    "): string {
  return text
    .split("\n")
    .map((l) => pad + l)
    .join("\n");
}

export const logger = new Logger({
  minLevel: (process.env["AICODE_LOG_LEVEL"] as LogLevel) || "info",
});
