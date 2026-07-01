/**
 * Design + engineering guidelines injected into code generation so generated
 * frontends follow professional best practices out of the gate. Condensed from
 * Vercel's Web Interface Guidelines and React/Next performance rules.
 *
 * These deliberately mirror what the validator enforces (accessibility,
 * animation, performance), so following them also helps the generated app pass
 * validation on the first try — fewer repair iterations.
 *
 * Source: https://github.com/vercel-labs/web-interface-guidelines (MIT),
 *         https://github.com/vercel-labs/agent-skills
 */

/** High-signal web UI rules (accessibility, forms, animation, perf, typography). */
export const WEB_INTERFACE_GUIDELINES = `WEB INTERFACE GUIDELINES (follow all that apply):
Accessibility:
- <html lang="en">. Semantic HTML (<button>, <a>, <nav>, <header>, <footer>, <main>, <label>) before ARIA.
- Icon-only buttons need aria-label; decorative icons aria-hidden="true". Images need alt (alt="" if decorative).
- <button> for actions, <a> for navigation — never <div onClick>. Headings hierarchical h1..h6 (one h1).
Focus:
- Visible focus on interactive elements (focus-visible ring). Never remove outline without a replacement.
Forms:
- Inputs have <label> (or aria-label), correct type (email/tel/url/number), name + autocomplete. Submit stays enabled until request starts. Never block paste.
Animation:
- Honor prefers-reduced-motion. Animate only transform/opacity (never "transition: all"). Animations interruptible.
Performance:
- <img> has explicit width/height (avoid CLS); below-fold loading="lazy". Avoid layout reads in render. Keep JS bundle lean.
Typography & content:
- Use … not "...". text-wrap: balance on headings. Handle empty states and very long text (truncate/line-clamp, min-w-0 on flex children).
Theming:
- color-scheme on <html> for dark mode.`;

/** React / Vite performance + composition rules. */
export const REACT_GUIDELINES = `REACT GUIDELINES:
- React 19: no forwardRef needed (ref is a normal prop). Function components only.
- Prefer composition (children) over boolean prop proliferation; compound components for related UI.
- Keep keys stable in lists; never use array index as key for dynamic lists.
- Lazy-load heavy/below-fold pieces (React.lazy / dynamic import). Avoid barrel imports that pull whole libraries.
- For react-three-fiber: do NOT wrap the app in React.StrictMode — in dev it double-mounts the <Canvas>, loses the WebGL context, and the 3D scene flashes once then goes black. Render <App/> directly in main.tsx.
- For a persistent 3D background, the <Canvas> wrapper must be position:fixed, inset:0, zIndex:0, pointerEvents:none, with page content above it (z-index >= 1). Don't place the 3D scene as an inline section in document flow.
- For react-three-fiber: dispose geometries/materials, cap pixel ratio (dpr={[1,1.5]}), keep the scene mounted.
- Effects: correct dependency arrays; cleanup listeners; avoid setState loops.`;

/** Return the guideline block relevant to a project kind (empty for non-web). */
export function guidelinesFor(kind: string, isReact: boolean): string {
  const parts: string[] = [];
  if (kind === "web-app" || kind === "web-site" || kind === "mobile-app") {
    parts.push(WEB_INTERFACE_GUIDELINES);
    if (isReact) parts.push(REACT_GUIDELINES);
  }
  return parts.join("\n\n");
}
