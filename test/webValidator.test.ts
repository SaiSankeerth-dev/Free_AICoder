import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { WebValidator } from "../src/loop/webValidator.js";
import { Logger } from "../src/core/logger.js";
import type { Blueprint } from "../src/blueprint/schema.js";

const silent = new Logger({ minLevel: "error" });

function webBp(dev: string, kind: Blueprint["kind"] = "api-service"): Blueprint {
  return {
    blueprintVersion: "1.0",
    name: "t",
    description: "",
    kind,
    complexity: "trivial",
    architecture: "",
    stack: { language: "TypeScript", runtime: "Node.js" },
    dependencies: [],
    routes: [],
    api: [],
    database: { engine: "none", access: "none", entities: [] },
    runCommands: { install: "node -e 0", build: "node -e 0", start: dev, dev },
    files: [],
    constraints: [],
    qualities: [],
    createdAt: 0,
  };
}

const SERVER = (statusCode: number, body: string) => `
const http = require('http');
const port = process.env.PORT || 3000;
http.createServer((req, res) => {
  res.writeHead(${statusCode}, { 'content-type': 'text/html' });
  res.end(${JSON.stringify(body)});
}).listen(port, () => console.log('listening http://localhost:' + port));
`;

test("appliesTo: web/api yes, cli no", () => {
  assert.equal(WebValidator.appliesTo(webBp("node x")), true);
  const cli = { ...webBp("node x"), kind: "cli-tool" as const };
  assert.equal(WebValidator.appliesTo(cli), false);
});

test("starts a real server and validates HTTP 200", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "aicode-wv-"));
  await writeFile(path.join(dir, "server.cjs"), SERVER(200, "<html><body>ok</body></html>"));
  const v = new WebValidator(silent, { startTimeoutMs: 20_000 });
  const handle = await v.startApp(webBp("node server.cjs"), dir);
  try {
    const out = await v.validate(webBp("node server.cjs"), dir);
    assert.equal(out.ok, true, out.detail);
    assert.match(out.detail, /HTTP 200/);
  } finally {
    await handle.stop();
  }
});

test("UI target render check: degrades to pass-with-warning when Playwright absent", async () => {
  // With Playwright installed this performs a strict render check (blank → fail).
  // Without it (CI), it must NOT block the loop forever — it degrades to a pass
  // that clearly flags render was not verified.
  const dir = await mkdtemp(path.join(os.tmpdir(), "aicode-wv-"));
  await writeFile(path.join(dir, "server.cjs"), SERVER(200, "<html><body><div id=\"root\"></div></body></html>"));
  const v = new WebValidator(silent, { startTimeoutMs: 20_000 });
  const bp = webBp("node server.cjs", "web-app");
  const handle = await v.startApp(bp, dir);
  try {
    const out = await v.validate(bp, dir);
    let hasPlaywright = true;
    try {
      await import("playwright");
    } catch {
      hasPlaywright = false;
    }
    if (hasPlaywright) {
      // Strict check: a blank #root must fail.
      assert.equal(out.ok, false, "blank page must fail when render can be verified");
    } else {
      assert.equal(out.ok, true, "must not block the loop when Playwright is absent");
      assert.match(out.detail, /NOT verified/);
    }
  } finally {
    await handle.stop();
  }
});

test("fails validation on HTTP 500", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "aicode-wv-"));
  await writeFile(path.join(dir, "server.cjs"), SERVER(500, "boom"));
  const v = new WebValidator(silent, { startTimeoutMs: 20_000 });
  const handle = await v.startApp(webBp("node server.cjs"), dir);
  try {
    const out = await v.validate(webBp("node server.cjs"), dir);
    assert.equal(out.ok, false);
    assert.match(out.detail, /HTTP 500/);
  } finally {
    await handle.stop();
  }
});
