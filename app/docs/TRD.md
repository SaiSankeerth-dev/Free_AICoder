# Technical Requirements Document — 3d-galaxy

## Architecture
TypeScript Vite + React 19 unknown. Quality targets: high design bar.

## Stack
- Language: TypeScript
- Runtime: Node.js
- Framework: Vite + React 19
- UI: React 19
- Styling: CSS
- Testing: Vitest
- Extras: three.js / @react-three/fiber / drei

## Dependencies
- react@^19.0.0 — UI library
- react-dom@^19.0.0 — React DOM renderer
- vite@^6.0.0 (dev) — Build tool + dev server
- @vitejs/plugin-react@^4.3.0 (dev) — React fast refresh + JSX
- typescript@^5.7.0 (dev) — Type safety
- @types/react@^19.0.0 (dev) — React types
- @types/react-dom@^19.0.0 (dev) — React DOM types
- three@^0.171.0 — 3D rendering
- @react-three/fiber@^9.1.0 — React 19 renderer for three.js
- @react-three/drei@^10.0.0 — R3F v9 helpers (cameras, loaders, controls)

## Run commands
- install: `npm install --no-audit --no-fund --legacy-peer-deps`
- dev: `npm run dev`
- build: `npm run build`
- start: `npm run preview`
- test: `npm run test`
