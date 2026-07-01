# Implementation Plan — 3d-galaxy

Build order derived from the blueprint file plan and dependencies.

1. **package.json** — Manifest with vite scripts (dev/build/preview) + deps
2. **tsconfig.json** — TypeScript config for a Vite React app (bundler resolution, jsx react-jsx, allow importing .tsx)
3. **vite.config.ts** — Vite config registering @vitejs/plugin-react
4. **index.html** — HTML entry with <div id="root"></div> and a module script importing /src/main.tsx
5. **src/index.css** — Global styles (reset, body background, layout)
6. **src/components/Navbar.tsx** — Top navigation bar component (~80 lines), renders a <nav>. Exports default Navbar.
7. **src/components/Hero.tsx** — Hero section component (~120 lines) with a prominent <h1>. Exports default Hero.
8. **src/components/Features.tsx** — Features section component (~110 lines). Exports default Features.
9. **src/components/Pricing.tsx** — Pricing section component (~110 lines) with plan cards. Exports default Pricing.
10. **src/components/FAQ.tsx** — FAQ section component (~100 lines) with question/answer items. Exports default FAQ.
11. **src/components/Footer.tsx** — Footer component (~70 lines), renders a <footer>. Exports default Footer.
12. **src/components/Scene.tsx** — React-three-fiber <Canvas> scene (~180 lines): galaxy/planets via @react-three/drei, OrbitControls, lighting. Exports default Scene. MUST render a visible <canvas>.
13. **src/components/Particles.tsx** — Particle-field effect component (~150 lines) using points in r3f. Exports default Particles.
14. **src/App.tsx** — Root component. Import and compose the section components (Navbar, Hero, Features, Pricing, FAQ, Footer, Scene, Particles). Each must be rendered so the page is NOT blank. Exports default App. (after: src/components/Navbar.tsx, src/components/Hero.tsx, src/components/Features.tsx, src/components/Pricing.tsx, src/components/FAQ.tsx, src/components/Footer.tsx, src/components/Scene.tsx, src/components/Particles.tsx)
15. **src/main.tsx** — React entry: createRoot(document.getElementById('root')!).render(<App/>). Imports ./index.css. (after: src/App.tsx)

## Definition of done
A build is complete only when: `npm install --no-audit --no-fund --legacy-peer-deps` succeeds, `npm run build`
succeeds, the app runs via `npm run preview`, validation passes, and the
result matches the requested functionality and design. Starting a server alone
is **not** success.
