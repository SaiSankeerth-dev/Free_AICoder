/**
 * Browser-side probes and target evaluation for the deeper Playwright checks:
 * interaction (nav/forms/buttons), animations, responsive layout, performance
 * metrics, and accessibility. The probe strings run inside page.evaluate; the
 * evaluate* helpers turn raw results into pass/fail against configurable targets.
 */

/** Presence of interactive elements + whether anything is animated. */
export const INTERACTION_PROBE_JS = `(() => {
  var navLinks = document.querySelectorAll('nav a, header a, a[href^="#"]').length;
  var buttons = document.querySelectorAll('button, [role=button], a.btn, .button').length;
  var forms = document.querySelectorAll('form').length;
  var formInputs = document.querySelectorAll('form input, form textarea, form select').length;
  var formSubmit = document.querySelectorAll('form button, form [type=submit], button[type=submit]').length;
  var animated = false;
  try {
    var all = document.querySelectorAll('*');
    for (var i = 0; i < all.length && i < 4000; i++) {
      var c = getComputedStyle(all[i]);
      if ((c.animationName && c.animationName !== 'none') ||
          (c.transitionDuration && c.transitionDuration !== '0s' && c.transitionDuration !== '')) { animated = true; break; }
    }
  } catch (e) {}
  return { navLinks: navLinks, buttons: buttons, forms: forms, formInputs: formInputs, formSubmit: formSubmit, animated: animated };
})()`;

/** Horizontal overflow check (run after shrinking the viewport). */
export const OVERFLOW_PROBE_JS = `(() => {
  var sw = document.documentElement.scrollWidth;
  var iw = window.innerWidth;
  return { scrollWidth: sw, innerWidth: iw, overflow: sw > iw + 4 };
})()`;

/** Navigation-timing performance metrics + resource sizes. */
export const PERF_PROBE_JS = `(() => {
  var loadMs = 0, dclMs = 0;
  try {
    var nav = performance.getEntriesByType('navigation')[0];
    if (nav) { loadMs = Math.round(nav.loadEventEnd); dclMs = Math.round(nav.domContentLoadedEventEnd); }
  } catch (e) {}
  var resources = 0, bytes = 0, jsBytes = 0;
  try {
    var rs = performance.getEntriesByType('resource');
    resources = rs.length;
    for (var i = 0; i < rs.length; i++) {
      var sz = rs[i].transferSize || rs[i].encodedBodySize || 0;
      bytes += sz;
      if (/\\.(m?js)(\\?|$)/.test(rs[i].name)) jsBytes += sz;
    }
  } catch (e) {}
  return { loadMs: loadMs, dclMs: dclMs, resources: resources, bytes: bytes, jsBytes: jsBytes };
})()`;

/** Basic accessibility audit. */
export const A11Y_PROBE_JS = `(() => {
  var htmlLang = !!(document.documentElement.getAttribute('lang') || '').trim();
  var imgs = document.querySelectorAll('img');
  var imgTotal = imgs.length, imgsMissingAlt = 0;
  for (var i = 0; i < imgs.length; i++) { if (!imgs[i].getAttribute('alt') && imgs[i].getAttribute('alt') !== '') imgsMissingAlt++; }
  var accessibleName = function (el) {
    return !!((el.textContent || '').trim() || el.getAttribute('aria-label') || el.getAttribute('title') ||
      el.querySelector('img[alt]'));
  };
  var btns = document.querySelectorAll('button, [role=button]');
  var buttonsNoName = 0;
  for (var b = 0; b < btns.length; b++) { if (!accessibleName(btns[b])) buttonsNoName++; }
  var links = document.querySelectorAll('a[href]');
  var linksNoName = 0;
  for (var l = 0; l < links.length; l++) { if (!accessibleName(links[l])) linksNoName++; }
  var inputs = document.querySelectorAll('input:not([type=hidden]), textarea, select');
  var inputsNoLabel = 0;
  for (var n = 0; n < inputs.length; n++) {
    var el = inputs[n];
    var id = el.getAttribute('id');
    var labelled = !!(el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') ||
      el.getAttribute('placeholder') || (id && document.querySelector('label[for="' + id + '"]')) ||
      el.closest('label'));
    if (!labelled) inputsNoLabel++;
  }
  return { htmlLang: htmlLang, imgTotal: imgTotal, imgsMissingAlt: imgsMissingAlt,
    buttonsNoName: buttonsNoName, linksNoName: linksNoName, inputsNoLabel: inputsNoLabel };
})()`;

export interface PerfMetrics {
  loadMs: number;
  dclMs: number;
  resources: number;
  bytes: number;
  jsBytes: number;
}

export interface A11yMetrics {
  htmlLang: boolean;
  imgTotal: number;
  imgsMissingAlt: number;
  buttonsNoName: number;
  linksNoName: number;
  inputsNoLabel: number;
}

export interface PerfTargets {
  maxLoadMs: number;
  maxJsBytes: number;
}

export function defaultPerfTargets(): PerfTargets {
  const envLoad = Number(process.env["AICODE_PERF_MAX_LOAD_MS"]);
  const envJs = Number(process.env["AICODE_PERF_MAX_JS_BYTES"]);
  return {
    // Dev servers serve unminified modules, so the bar is lenient by default.
    maxLoadMs: Number.isFinite(envLoad) ? envLoad : 20_000,
    maxJsBytes: Number.isFinite(envJs) ? envJs : 8_000_000,
  };
}

/** Returns a list of performance problems (empty = passes targets). */
export function evaluatePerf(m: PerfMetrics, t: PerfTargets): string[] {
  const problems: string[] = [];
  if (m.loadMs > 0 && m.loadMs > t.maxLoadMs) problems.push(`load time ${m.loadMs}ms exceeds ${t.maxLoadMs}ms`);
  if (m.jsBytes > t.maxJsBytes) problems.push(`JS payload ${Math.round(m.jsBytes / 1024)}KB exceeds ${Math.round(t.maxJsBytes / 1024)}KB`);
  return problems;
}

/** Returns a list of accessibility problems (empty = passes). Strict by default. */
export function evaluateA11y(m: A11yMetrics, strict = true): string[] {
  const problems: string[] = [];
  if (!m.htmlLang) problems.push("<html> missing lang attribute");
  if (m.buttonsNoName > 0) problems.push(`${m.buttonsNoName} button(s) without an accessible name`);
  if (m.inputsNoLabel > 0) problems.push(`${m.inputsNoLabel} form input(s) without a label`);
  if (strict && m.imgsMissingAlt > 0) problems.push(`${m.imgsMissingAlt}/${m.imgTotal} image(s) missing alt text`);
  return problems;
}
