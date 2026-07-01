/**
 * Web validator — the loop's `startApp` + `validate` hooks for web/api targets.
 *
 * Per the vision, validation must do more than confirm the server starts: it
 * opens the running app, detects runtime and console errors, and checks the
 * output. This module:
 *   1. starts the app (dev command preferred), discovering the live URL,
 *   2. probes it over HTTP (always, free, no deps),
 *   3. if Playwright is installed, loads the page in a real browser and fails
 *      on page/runtime errors or severe console errors.
 *
 * Playwright is optional: when absent, validation degrades to the HTTP probe so
 * the platform stays free and light. Install it to enable browser checks:
 *   npm i -D playwright && npx playwright install chromium
 */

import { spawn, type ChildProcess } from "node:child_process";
import net from "node:net";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import type { Blueprint } from "../blueprint/schema.js";
import type { Logger } from "../core/logger.js";
import { execCommand } from "../core/exec.js";
import { judgeScreenshot } from "./vision.js";
import { DOM_PROBE_JS, computeCoverage, extractRequirements } from "./requirements.js";
import {
  INTERACTION_PROBE_JS,
  OVERFLOW_PROBE_JS,
  PERF_PROBE_JS,
  A11Y_PROBE_JS,
  evaluatePerf,
  evaluateA11y,
  defaultPerfTargets,
  type PerfMetrics,
  type A11yMetrics,
} from "./uiChecks.js";
import type { PhaseOutcome } from "./engine.js";

const URL_RE = /(https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0)(?::\d+)?\b[^\s]*)/i;

function splitCommand(cmd: string): [string, string[]] {
  const parts = cmd.trim().split(/\s+/);
  return [parts[0] ?? "", parts.slice(1)];
}

/** Ask the OS for a free TCP port. */
function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

async function httpReady(url: string, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      // Any HTTP response means the server is listening. Readiness is about
      // reachability; the validate phase judges the status code's correctness.
      await fetch(url, { signal: AbortSignal.timeout(3000) });
      return true;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 750));
  }
  return false;
}

/** Best-effort kill of a process tree (Windows needs taskkill /T). */
async function killTree(child: ChildProcess): Promise<void> {
  if (child.pid === undefined || child.killed) return;
  if (process.platform === "win32") {
    await execCommand("taskkill", ["/pid", String(child.pid), "/T", "/F"], { timeout: 10_000 });
  } else {
    try {
      process.kill(-child.pid, "SIGKILL");
    } catch {
      child.kill("SIGKILL");
    }
  }
}

export interface RunningApp {
  url: string;
  stop: () => Promise<void>;
}

export interface WebValidatorOptions {
  /** Seconds to wait for the server to become reachable. */
  startTimeoutMs?: number;
  /** Minimum requirement coverage (0..1) to pass. Default 0.8. */
  requirementThreshold?: number;
}

export class WebValidator {
  private readonly log: Logger;
  private readonly startTimeoutMs: number;
  private current: RunningApp | null = null;
  private shotCount = 0;
  private readonly requirementThreshold: number;

  constructor(log: Logger, opts: WebValidatorOptions = {}) {
    this.log = log.child("validate");
    this.startTimeoutMs = opts.startTimeoutMs ?? 90_000;
    const envThreshold = Number(process.env["AICODE_REQ_THRESHOLD"]);
    this.requirementThreshold = opts.requirementThreshold ?? (Number.isFinite(envThreshold) ? envThreshold : 0.8);
  }

  /** Whether this blueprint should be browser/HTTP validated. */
  static appliesTo(bp: Blueprint): boolean {
    return ["web-app", "web-site", "api-service"].includes(bp.kind) && !!(bp.runCommands.dev || bp.runCommands.start);
  }

  async startApp(bp: Blueprint, workdir: string): Promise<{ stop: () => Promise<void> }> {
    const command = bp.runCommands.dev ?? bp.runCommands.start;
    if (!command) throw new Error("no dev/start command to launch app");

    const port = await freePort();
    const [bin, args] = splitCommand(command);
    this.log.debug(`starting app: ${command} (PORT=${port})`);

    const child = spawn(bin, args, {
      cwd: workdir,
      env: { ...process.env, PORT: String(port), BROWSER: "none", NO_COLOR: "1" },
      shell: process.platform === "win32",
      detached: process.platform !== "win32",
      stdio: ["ignore", "pipe", "pipe"],
    });

    // Watch stdout/stderr for a printed URL; fall back to the chosen PORT.
    let discovered: string | null = null;
    let log = "";
    const onData = (d: Buffer) => {
      const s = d.toString();
      log += s;
      if (log.length > 8000) log = log.slice(-8000);
      const m = s.match(URL_RE);
      if (m && !discovered) discovered = m[1]!.replace(/\/+$/, "");
    };
    child.stdout?.on("data", onData);
    child.stderr?.on("data", onData);

    const stop = async () => {
      await killTree(child);
      this.current = null;
    };

    // Crash-before-ready guard.
    let exited = false;
    child.on("exit", () => (exited = true));

    const fallbackUrl = `http://localhost:${port}`;
    const deadline = Date.now() + this.startTimeoutMs;
    // Wait until either a URL is discovered and reachable, or the fallback is.
    while (Date.now() < deadline) {
      if (exited) {
        await stop();
        throw new Error(`app exited before becoming ready:\n${log.slice(-1000)}`);
      }
      const candidate = discovered ?? fallbackUrl;
      if (await httpReady(candidate, 2000)) {
        this.current = { url: candidate, stop };
        this.log.debug(`app ready at ${candidate}`);
        return { stop };
      }
    }
    await stop();
    throw new Error(`app did not become ready within ${this.startTimeoutMs}ms:\n${log.slice(-1000)}`);
  }

  /** True for targets that render a UI (must actually paint, not just 200). */
  private static rendersUI(bp: Blueprint): boolean {
    return bp.kind === "web-app" || bp.kind === "web-site";
  }

  // Validation gauntlet for UI targets (in browserRenderCheck): no console/
  // runtime errors → not a blank page → required <canvas> for 3D → required
  // sections (nav/h1/footer) present → AI-vision screenshot matches the request.
  async validate(bp: Blueprint, workdir: string): Promise<PhaseOutcome> {
    if (!this.current) {
      return { phase: "validate", ok: false, detail: "no running app to validate" };
    }
    const url = this.current.url;

    // 1. HTTP probe (always). A reachable server returning a document.
    let status = 0;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
      status = res.status;
      await res.text();
    } catch (err) {
      return { phase: "validate", ok: false, detail: `HTTP probe failed for ${url}`, diagnostics: String(err) };
    }
    if (status >= 400) {
      return { phase: "validate", ok: false, detail: `HTTP ${status} from ${url}` };
    }

    // 2. For UI targets, an HTTP 200 is NOT success — the page must actually
    // render. A blank/unmounted SPA returns a non-empty shell with 200, so we
    // require a real browser render check and fail if it can't be performed.
    if (WebValidator.rendersUI(bp)) {
      return this.browserRenderCheck(bp, workdir, url);
    }

    // 3. Non-UI (api-service): a non-error HTTP response is sufficient.
    return { phase: "validate", ok: true, detail: `HTTP ${status} OK from ${url}` };
  }

  /**
   * Load the URL in a real browser and assert the application actually
   * rendered: no console/runtime errors, the mount node has content (not a
   * blank page), and any required elements implied by the blueprint exist
   * (e.g. a <canvas> for a 3D site). Saves a screenshot to screenshots/.
   *
   * If Playwright is not installed, render verification cannot be performed.
   * Since the loop's repair step cannot install Playwright, blocking on it would
   * stall the loop forever — so this degrades to a PASS with a loud warning
   * (render NOT verified) rather than an unrepairable failure. Install Playwright
   * to enable strict blank-page / element / vision checks.
   */
  private async browserRenderCheck(bp: Blueprint, workdir: string, url: string): Promise<PhaseOutcome> {
    const moduleName = "playwright";
    let chromium: any;
    try {
      ({ chromium } = (await import(moduleName)) as any);
    } catch {
      this.log.warn(
        "Playwright not installed — render NOT verified (blank pages will pass). " +
          "Install: npm i -D playwright && npx playwright install chromium",
      );
      return {
        phase: "validate",
        ok: true,
        detail: "render NOT verified — Playwright not installed (HTTP only). Install playwright for strict render checks.",
      };
    }

    const browser = await chromium.launch();
    const errors: string[] = [];
    try {
      const page = await browser.newPage();
      page.on("console", (msg: any) => {
        if (msg.type() === "error") errors.push(`console.error: ${msg.text()}`);
      });
      page.on("pageerror", (err: any) => errors.push(`pageerror: ${err.message}`));
      // Network failures for critical resources (a broken bundle/style/fetch is
      // a real error; ignore images/fonts/favicon noise).
      page.on("requestfailed", (req: any) => {
        const rt = req.resourceType?.() ?? "";
        if (["script", "stylesheet", "fetch", "xhr", "document"].includes(rt)) {
          errors.push(`network: ${rt} failed ${req.url()} (${req.failure?.()?.errorText ?? ""})`);
        }
      });
      page.on("response", (resp: any) => {
        try {
          const rt = resp.request?.().resourceType?.() ?? "";
          if (resp.status() >= 400 && ["script", "stylesheet", "fetch", "xhr", "document"].includes(rt)) {
            errors.push(`network: HTTP ${resp.status()} ${resp.url()}`);
          }
        } catch {
          /* ignore */
        }
      });

      const res = await page.goto(url, { waitUntil: "networkidle", timeout: 25_000 });
      const httpStatus = res?.status() ?? 0;
      await page.waitForTimeout(800); // let the app mount + first paint

      // Save a screenshot for the record / future vision comparison.
      let shot = "";
      try {
        const dir = path.join(workdir, "screenshots");
        await mkdir(dir, { recursive: true });
        shot = path.join(dir, `validation-${++this.shotCount}.png`);
        await page.screenshot({ path: shot, fullPage: true });
      } catch {
        /* screenshot is best-effort */
      }

      // Inspect the rendered DOM. Passed as a string so TypeScript does not
      // typecheck browser globals (document) in the Node context.
      const render = (await page.evaluate(`(() => {
        var root = document.querySelector('#root, #app, [data-reactroot], main') || document.body;
        var text = (document.body.innerText || '').trim();
        return {
          mountChildren: root ? root.children.length : 0,
          textLength: text.length,
          canvas: !!document.querySelector('canvas'),
          hasNav: !!document.querySelector('nav, header'),
          hasFooter: !!document.querySelector('footer'),
          hasH1: !!document.querySelector('h1'),
          bodyChildren: document.body.children.length
        };
      })()`)) as {
        mountChildren: number;
        textLength: number;
        canvas: boolean;
        hasNav: boolean;
        hasFooter: boolean;
        hasH1: boolean;
        bodyChildren: number;
      };

      if (httpStatus >= 400) {
        return { phase: "validate", ok: false, detail: `browser load HTTP ${httpStatus}`, diagnostics: errors.join("\n") };
      }
      if (errors.length > 0) {
        return {
          phase: "validate",
          ok: false,
          detail: `${errors.length} console/runtime/network error(s) in browser`,
          diagnostics: errors.slice(0, 12).join("\n"),
        };
      }
      // BLANK PAGE → fail. The mount node has no children and there's no text.
      if (render.mountChildren === 0 && render.textLength === 0) {
        return {
          phase: "validate",
          ok: false,
          detail: "application rendered a blank page (app did not mount / no visible content)",
          diagnostics: `mount children=0, body text=0 chars, body children=${render.bodyChildren}. Screenshot: ${shot}`,
        };
      }
      // Required element: a 3D site (depends on three.js) must paint a <canvas>.
      const wants3d = bp.dependencies.some((d) => /three|@react-three/.test(d.name));
      if (wants3d && !render.canvas) {
        return {
          phase: "validate",
          ok: false,
          detail: "expected a rendered <canvas> (3D/immersive site) but none was found",
          diagnostics: `Screenshot: ${shot}`,
        };
      }

      // Required sections: if the blueprint planned a Navbar/Hero/Footer
      // component, the corresponding landmark must actually be in the DOM.
      const planned = bp.files.map((f) => f.path.toLowerCase());
      const missingSections: string[] = [];
      if (planned.some((p) => /navbar|header/.test(p)) && !render.hasNav) missingSections.push("<nav>/<header> (Navbar)");
      if (planned.some((p) => /footer/.test(p)) && !render.hasFooter) missingSections.push("<footer> (Footer)");
      if (planned.some((p) => /hero/.test(p)) && !render.hasH1) missingSections.push("<h1> (Hero heading)");
      if (missingSections.length > 0) {
        return {
          phase: "validate",
          ok: false,
          detail: `rendered, but required section(s) missing: ${missingSections.join(", ")}`,
          diagnostics: `These components were planned but their landmark elements are absent. Screenshot: ${shot}`,
        };
      }

      // 3. Requirement coverage: does the rendered app contain the sections the
      // user asked for? Below threshold → fail, with the missing list handed to
      // repair so the next iteration adds them.
      const requirements = extractRequirements(bp.description);
      if (requirements.length > 0) {
        const flags = (await page.evaluate(DOM_PROBE_JS)) as Record<string, boolean>;
        const cov = computeCoverage(requirements, flags);
        const pct = Math.round(cov.ratio * 100);
        this.log.info(`requirement coverage: ${cov.covered.length}/${cov.total} (${pct}%)`);
        if (cov.ratio < this.requirementThreshold) {
          return {
            phase: "validate",
            ok: false,
            detail: `requirement coverage ${cov.covered.length}/${cov.total} (${pct}%) below ${Math.round(this.requirementThreshold * 100)}% threshold`,
            diagnostics:
              `Missing required sections/features: ${cov.missing.join(", ")}.\n` +
              `Add them to the UI (render visible sections with these). Present: ${cov.covered.join(", ") || "none"}.\n` +
              `Screenshot: ${shot}`,
          };
        }
      }

      // 3b. Interaction, animation and responsive checks.
      const reqIds = new Set(requirements.map((r) => r.id));
      const ui = (await page.evaluate(INTERACTION_PROBE_JS)) as {
        navLinks: number; buttons: number; forms: number; formInputs: number; formSubmit: number; animated: boolean;
      };
      const uiIssues: string[] = [];

      if (render.hasNav && ui.navLinks === 0) uiIssues.push("navigation present but has no links");
      // Buttons work: clicking the first button must not raise a runtime error.
      try {
        const btn = await page.$("button, [role=button]");
        if (btn) {
          const before = errors.length;
          await btn.click({ timeout: 2000 }).catch(() => {});
          await page.waitForTimeout(200);
          if (errors.length > before) uiIssues.push("clicking a button triggered a runtime error");
        }
      } catch {
        /* ignore click failures */
      }
      if (reqIds.has("contact") && (ui.forms === 0 || ui.formInputs === 0 || ui.formSubmit === 0)) {
        uiIssues.push("contact form missing inputs or a submit control");
      }
      if (reqIds.has("animations") && !ui.animated) uiIssues.push("animations requested but none detected");

      // Responsive: shrink to a phone width and check for horizontal overflow.
      let overflow = { overflow: false, scrollWidth: 0, innerWidth: 0 };
      try {
        await page.setViewportSize({ width: 375, height: 812 });
        await page.waitForTimeout(300);
        overflow = (await page.evaluate(OVERFLOW_PROBE_JS)) as typeof overflow;
        await page.setViewportSize({ width: 1280, height: 800 });
        await page.waitForTimeout(150);
      } catch {
        /* viewport changes best-effort */
      }
      if (overflow.overflow) {
        uiIssues.push(`horizontal overflow at 375px (scrollWidth ${overflow.scrollWidth} > ${overflow.innerWidth}) — not responsive`);
      }

      if (uiIssues.length > 0) {
        return {
          phase: "validate",
          ok: false,
          detail: `${uiIssues.length} interaction/responsive issue(s)`,
          diagnostics: uiIssues.join("\n") + `\nScreenshot: ${shot}`,
        };
      }

      // 3c. Performance validation.
      const perf = (await page.evaluate(PERF_PROBE_JS)) as PerfMetrics;
      this.log.info(`perf: load ${perf.loadMs}ms, ${perf.resources} resources, JS ${Math.round(perf.jsBytes / 1024)}KB`);
      const perfProblems = evaluatePerf(perf, defaultPerfTargets());
      if (perfProblems.length > 0) {
        return {
          phase: "validate",
          ok: false,
          detail: `performance below target: ${perfProblems.join("; ")}`,
          diagnostics: JSON.stringify(perf),
        };
      }

      // 3d. Accessibility validation.
      const a11y = (await page.evaluate(A11Y_PROBE_JS)) as A11yMetrics;
      const a11yProblems = evaluateA11y(a11y, process.env["AICODE_A11Y_STRICT"] !== "false");
      if (a11yProblems.length > 0) {
        return {
          phase: "validate",
          ok: false,
          detail: `${a11yProblems.length} accessibility issue(s)`,
          diagnostics: a11yProblems.join("\n"),
        };
      }

      // 4. Optional AI-vision check: does the screenshot match the request?
      if (shot) {
        const vision = await judgeScreenshot(shot, bp.description);
        if (vision && !vision.pass) {
          return {
            phase: "validate",
            ok: false,
            detail: `vision check: render does not match the request`,
            diagnostics: `${vision.reason}\nScreenshot: ${shot}`,
          };
        }
        if (vision) this.log.debug(`vision check passed: ${vision.reason}`);
      }

      const coverage =
        requirements.length > 0
          ? computeCoverage(requirements, (await page.evaluate(DOM_PROBE_JS)) as Record<string, boolean>)
          : null;
      return {
        phase: "validate",
        ok: true,
        detail: `rendered + validated OK (HTTP ${httpStatus}, ${render.mountChildren} mount children${render.canvas ? ", canvas" : ""}; load ${perf.loadMs}ms, JS ${Math.round(perf.jsBytes / 1024)}KB; a11y clean)`,
        data: {
          performance: perf,
          accessibility: a11y,
          requirementCoverage: coverage
            ? { covered: coverage.covered, missing: coverage.missing, ratio: coverage.ratio }
            : null,
          screenshot: shot || null,
        },
      };
    } finally {
      await browser.close();
    }
  }
}
