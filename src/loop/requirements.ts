/**
 * Requirement Validator. Compares the generated, rendered application against
 * the features the user actually asked for, producing a coverage score.
 *
 * Requested:  Hero, Pricing, FAQ, Portfolio, Contact, 3D Galaxy, Glass UI
 * Detected:   Hero ✓  Pricing ✓  FAQ ✓  Portfolio ✗  Contact ✗  3D ✓  Glass ✓
 * Coverage:   5/7 (71%)  → below threshold → back to the repair loop.
 *
 * Extraction is keyword-based over the prompt; detection is a single DOM probe
 * run in the validating browser. Both halves are pure/deterministic and unit
 * tested; the browser-eval string lives here as the contract between them.
 */

export interface RequirementSpec {
  /** Stable id, also the key returned by the DOM probe. */
  id: string;
  label: string;
  /** Matches the prompt to decide if the user requested this. */
  promptRe: RegExp;
}

/**
 * Catalog of recognizable requirements. Order is display order. The DOM probe
 * (below) must return a boolean under each `id`.
 */
export const REQUIREMENTS: RequirementSpec[] = [
  { id: "navbar", label: "Navbar", promptRe: /\b(nav|navbar|navigation|menu|header)\b/i },
  { id: "hero", label: "Hero section", promptRe: /\b(hero|landing|banner|headline)\b/i },
  { id: "features", label: "Features", promptRe: /\b(features?|capabilities|benefits)\b/i },
  { id: "pricing", label: "Pricing", promptRe: /\b(pricing|plans?|subscription|tiers?)\b/i },
  { id: "faq", label: "FAQ", promptRe: /\b(faq|frequently asked|questions)\b/i },
  { id: "portfolio", label: "Portfolio/Projects", promptRe: /\b(portfolio|projects?|work|showcase|gallery)\b/i },
  { id: "testimonials", label: "Testimonials", promptRe: /\b(testimonials?|reviews?|quotes)\b/i },
  { id: "about", label: "About", promptRe: /\b(about|story|team)\b/i },
  { id: "contact", label: "Contact", promptRe: /\b(contact|get in touch|email form|sign[- ]?up form)\b/i },
  { id: "footer", label: "Footer", promptRe: /\b(footer)\b/i },
  { id: "threeD", label: "3D scene", promptRe: /\b(3d|galaxy|three\.?js|webgl|planet\w*|particle\w*|shader\w*)\b/i },
  { id: "glass", label: "Glassmorphism UI", promptRe: /\b(glass|glassmorphism|frosted|blur)\b/i },
  { id: "animations", label: "Animations", promptRe: /\b(animation\w*|animated|motion|gsap|parallax|scroll\w*)\b/i },
];

/** Which requirements the prompt explicitly asks for. */
export function extractRequirements(prompt: string): RequirementSpec[] {
  return REQUIREMENTS.filter((r) => r.promptRe.test(prompt));
}

/**
 * Browser-side probe. Returns `{ [id]: boolean }` for every requirement id.
 * Passed to page.evaluate as a string so TypeScript never typechecks DOM
 * globals in the Node context.
 */
export const DOM_PROBE_JS = `(() => {
  var bodyText = (document.body.innerText || '').toLowerCase();
  var has = function (re) { return re.test(bodyText); };
  var sel = function (s) { return !!document.querySelector(s); };
  // Glass: any element with a real backdrop-filter.
  var glass = false;
  try {
    var els = document.querySelectorAll('*');
    for (var i = 0; i < els.length && i < 4000; i++) {
      var cs = getComputedStyle(els[i]);
      var bf = cs.backdropFilter || cs.webkitBackdropFilter || '';
      if (bf && bf !== 'none') { glass = true; break; }
    }
  } catch (e) {}
  // Animations: any element with a CSS animation or non-zero transition.
  var animated = false;
  try {
    var all = document.querySelectorAll('*');
    for (var j = 0; j < all.length && j < 4000; j++) {
      var c = getComputedStyle(all[j]);
      if ((c.animationName && c.animationName !== 'none') ||
          (c.transitionDuration && c.transitionDuration !== '0s' && c.transitionDuration !== '')) {
        animated = true; break;
      }
    }
  } catch (e) {}
  return {
    navbar: sel('nav, header'),
    hero: sel('h1'),
    features: has(/features?|benefits|capabilit/),
    pricing: has(/pricing|\\bplan\\b|\\bplans\\b|subscription|\\/mo\\b|per month/),
    faq: has(/faq|frequently asked|question/),
    portfolio: has(/portfolio|projects|showcase|gallery|\\bwork\\b/),
    testimonials: has(/testimonial|review|\\u201c|"/),
    about: has(/about/),
    contact: sel('form, input[type=email], textarea') || has(/contact|get in touch/),
    footer: sel('footer'),
    threeD: sel('canvas'),
    glass: glass,
    animations: animated
  };
})()`;

export interface CoverageResult {
  total: number;
  covered: string[]; // labels
  missing: string[]; // labels
  ratio: number; // 0..1
}

export function computeCoverage(
  requirements: RequirementSpec[],
  flags: Record<string, boolean>,
): CoverageResult {
  const covered: string[] = [];
  const missing: string[] = [];
  for (const r of requirements) {
    if (flags[r.id]) covered.push(r.label);
    else missing.push(r.label);
  }
  const total = requirements.length;
  return { total, covered, missing, ratio: total === 0 ? 1 : covered.length / total };
}
