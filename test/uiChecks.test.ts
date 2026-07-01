import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluatePerf, evaluateA11y, defaultPerfTargets } from "../src/loop/uiChecks.js";

test("evaluatePerf passes within targets, fails when slow/heavy", () => {
  const t = { maxLoadMs: 20000, maxJsBytes: 8_000_000 };
  assert.equal(evaluatePerf({ loadMs: 1200, dclMs: 800, resources: 10, bytes: 500000, jsBytes: 300000 }, t).length, 0);
  const slow = evaluatePerf({ loadMs: 30000, dclMs: 1000, resources: 5, bytes: 1, jsBytes: 1 }, t);
  assert.match(slow.join(), /load time/);
  const heavy = evaluatePerf({ loadMs: 100, dclMs: 50, resources: 5, bytes: 1, jsBytes: 9_000_000 }, t);
  assert.match(heavy.join(), /JS payload/);
});

test("evaluatePerf ignores loadMs when unavailable (0)", () => {
  const t = { maxLoadMs: 1, maxJsBytes: 8_000_000 };
  assert.equal(evaluatePerf({ loadMs: 0, dclMs: 0, resources: 0, bytes: 0, jsBytes: 0 }, t).length, 0);
});

test("evaluateA11y flags missing lang, unnamed buttons, unlabeled inputs", () => {
  const bad = evaluateA11y(
    { htmlLang: false, imgTotal: 2, imgsMissingAlt: 1, buttonsNoName: 2, linksNoName: 0, inputsNoLabel: 1 },
    true,
  );
  assert.ok(bad.some((p) => /lang/.test(p)));
  assert.ok(bad.some((p) => /button/.test(p)));
  assert.ok(bad.some((p) => /input/.test(p)));
  assert.ok(bad.some((p) => /alt/.test(p)));
});

test("evaluateA11y clean page passes", () => {
  assert.equal(
    evaluateA11y({ htmlLang: true, imgTotal: 3, imgsMissingAlt: 0, buttonsNoName: 0, linksNoName: 0, inputsNoLabel: 0 }, true).length,
    0,
  );
});

test("evaluateA11y non-strict ignores missing alt", () => {
  const probs = evaluateA11y({ htmlLang: true, imgTotal: 2, imgsMissingAlt: 2, buttonsNoName: 0, linksNoName: 0, inputsNoLabel: 0 }, false);
  assert.equal(probs.length, 0);
});

test("defaultPerfTargets returns sane defaults", () => {
  const t = defaultPerfTargets();
  assert.ok(t.maxLoadMs >= 1000);
  assert.ok(t.maxJsBytes >= 100000);
});
