/**
 * Heuristic blueprint generator. Produces a well-formed blueprint.json from the
 * task analysis + environment. Like the task analyzer, this is the deterministic
 * floor: a reasoning/coding model can later expand or replace the file plan and
 * API surface, but the platform always has a valid, buildable blueprint to work
 * from.
 *
 * Stack choices favor the host's detected toolchain and the project kind.
 */

import type { EnvironmentReport } from "../env/detector.js";
import { hasTool } from "../env/detector.js";
import type { TaskAnalysis } from "../core/types.js";
import {
  BLUEPRINT_VERSION,
  type ApiEndpointSpec,
  type Blueprint,
  type DatabaseSpec,
  type DependencySpec,
  type FilePlanEntry,
  type RouteSpec,
  type TechStack,
} from "./schema.js";

function constraintValue(task: TaskAnalysis, prefix: string): string | undefined {
  const hit = task.constraints.find((c) => c.startsWith(prefix));
  return hit?.split(":")[1]?.trim();
}

function chooseDatabase(task: TaskAnalysis): DatabaseSpec {
  const requested = constraintValue(task, "database");
  const needsData =
    task.features.includes("authentication") ||
    task.features.includes("ordering/cart") ||
    task.features.includes("admin panel") ||
    task.kind === "api-service" ||
    task.kind === "web-app";

  if (task.constraints.includes("no backend") || !needsData) {
    return { engine: "none", access: "none", entities: [] };
  }

  const engine = requested?.toLowerCase().includes("postgres")
    ? "postgres"
    : requested?.toLowerCase().includes("mongo")
      ? "mongodb"
      : requested?.toLowerCase().includes("mysql")
        ? "mysql"
        : "sqlite"; // safe local default

  const entities = [];
  if (task.features.includes("authentication")) {
    entities.push({
      name: "User",
      purpose: "Application user account",
      fields: [
        { name: "id", type: "string", constraints: ["primary key"] },
        { name: "email", type: "string", constraints: ["unique"] },
        { name: "passwordHash", type: "string" },
        { name: "createdAt", type: "datetime" },
      ],
    });
  }
  if (task.features.includes("ordering/cart")) {
    entities.push({
      name: "Order",
      purpose: "A customer order",
      fields: [
        { name: "id", type: "string", constraints: ["primary key"] },
        { name: "userId", type: "string", constraints: ["fk:User.id"] },
        { name: "total", type: "decimal" },
        { name: "status", type: "string" },
        { name: "createdAt", type: "datetime" },
      ],
    });
  }

  return { engine, access: engine === "mongodb" ? "mongoose" : "prisma", entities };
}

interface StackChoice {
  stack: TechStack;
  dependencies: DependencySpec[];
  routes: RouteSpec[];
  files: FilePlanEntry[];
  api: ApiEndpointSpec[];
  build: string;
  start: string;
  dev: string;
  test: string;
  /** Real package.json script bodies (deterministic manifest source). */
  scripts?: Record<string, string>;
}

/** Pick a Node/Next-based web stack (default for web-app/web-site). */
function webStack(task: TaskAnalysis, db: DatabaseSpec): StackChoice {
  const wants3d = task.features.includes("3D graphics") || task.qualities.includes("high design bar");
  const deps: DependencySpec[] = [
    { name: "next", version: "^15.0.0", purpose: "React framework with routing + SSR" },
    { name: "react", version: "^19.0.0", purpose: "UI library" },
    { name: "react-dom", version: "^19.0.0", purpose: "React DOM renderer" },
    { name: "tailwindcss", version: "^4.0.0", dev: true, purpose: "Utility-first styling" },
    { name: "typescript", version: "^5.7.0", dev: true, purpose: "Type safety" },
  ];
  if (wants3d) {
    deps.push({ name: "three", version: "^0.171.0", purpose: "3D rendering" });
    deps.push({ name: "@react-three/fiber", version: "^9.1.0", purpose: "React renderer for three.js" });
    deps.push({ name: "@react-three/drei", version: "^10.0.0", purpose: "R3F helpers (cameras, controls, loaders)" });
  }
  if (db.engine !== "none" && db.access === "prisma") {
    deps.push({ name: "prisma", version: "^6.0.0", dev: true, purpose: "DB schema + migrations" });
    deps.push({ name: "@prisma/client", version: "^6.0.0", purpose: "Typed DB client" });
  }

  const files: FilePlanEntry[] = [
    { path: "package.json", purpose: "Project manifest, scripts, dependencies" },
    { path: "tsconfig.json", purpose: "TypeScript compiler config" },
    { path: "next.config.ts", purpose: "Next.js configuration" },
    { path: "app/layout.tsx", purpose: "Root layout, global providers, fonts" },
    { path: "app/page.tsx", purpose: "Home page", dependsOn: ["app/layout.tsx"] },
    { path: "app/globals.css", purpose: "Global + Tailwind styles" },
    { path: "components/README.md", purpose: "Component directory marker" },
  ];
  const routes: RouteSpec[] = [
    { path: "/", kind: "page", purpose: "Landing/home page" },
  ];
  const api: ApiEndpointSpec[] = [];

  if (task.features.includes("authentication")) {
    files.push({ path: "app/login/page.tsx", purpose: "Login page UI" });
    files.push({ path: "app/api/auth/route.ts", purpose: "Auth API handler" });
    routes.push({ path: "/login", kind: "page", purpose: "User login" });
    api.push({ method: "POST", path: "/api/auth", purpose: "Authenticate user", request: ["email", "password"], response: "session token" });
  }
  if (db.engine !== "none") {
    files.push({ path: "prisma/schema.prisma", purpose: "Database schema (entities from blueprint)" });
    files.push({ path: "lib/db.ts", purpose: "Database client singleton" });
  }

  return {
    stack: {
      language: "TypeScript",
      runtime: "Node.js",
      framework: "Next.js 15 (App Router)",
      ui: "React 19",
      styling: "Tailwind CSS",
      testing: "Vitest",
      extras: wants3d ? ["three.js / react-three-fiber"] : [],
    },
    dependencies: deps,
    routes,
    files,
    api,
    build: "npm run build",
    start: "npm run start",
    dev: "npm run dev",
    test: "npm run test",
    scripts: { dev: "next dev", build: "next build", start: "next start" },
  };
}

/** Pick a Vite + React + TypeScript SPA stack (when Vite/React is requested). */
function viteReactStack(task: TaskAnalysis): StackChoice {
  const wants3d = task.features.includes("3D graphics") || task.qualities.includes("high design bar");
  const deps: DependencySpec[] = [
    { name: "react", version: "^19.0.0", purpose: "UI library" },
    { name: "react-dom", version: "^19.0.0", purpose: "React DOM renderer" },
    { name: "vite", version: "^6.0.0", dev: true, purpose: "Build tool + dev server" },
    { name: "@vitejs/plugin-react", version: "^4.3.0", dev: true, purpose: "React fast refresh + JSX" },
    { name: "typescript", version: "^5.7.0", dev: true, purpose: "Type safety" },
    { name: "@types/react", version: "^19.0.0", dev: true, purpose: "React types" },
    { name: "@types/react-dom", version: "^19.0.0", dev: true, purpose: "React DOM types" },
  ];
  if (wants3d) {
    deps.push({ name: "three", version: "^0.171.0", purpose: "3D rendering" });
    deps.push({ name: "@react-three/fiber", version: "^9.1.0", purpose: "React 19 renderer for three.js" });
    deps.push({ name: "@react-three/drei", version: "^10.0.0", purpose: "R3F v9 helpers (cameras, loaders, controls)" });
  }

  // Decompose the UI into small, independently-generated component files. Large
  // monolithic files cause local models to truncate or drift; ~100-line
  // components are far more reliable and let App.tsx just compose them.
  const componentFiles: FilePlanEntry[] = [
    { path: "src/components/Navbar.tsx", purpose: "Top navigation bar component (~80 lines), renders a <nav>. Exports default Navbar." },
    { path: "src/components/Hero.tsx", purpose: "Hero section component (~120 lines) with a prominent <h1>. Exports default Hero." },
    { path: "src/components/Features.tsx", purpose: "Features section component (~110 lines). Exports default Features." },
    { path: "src/components/Pricing.tsx", purpose: "Pricing section component (~110 lines) with plan cards. Exports default Pricing." },
    { path: "src/components/FAQ.tsx", purpose: "FAQ section component (~100 lines) with question/answer items. Exports default FAQ." },
    { path: "src/components/Footer.tsx", purpose: "Footer component (~70 lines), renders a <footer>. Exports default Footer." },
  ];
  if (wants3d) {
    componentFiles.push({
      path: "src/components/Scene.tsx",
      purpose:
        "React-three-fiber <Canvas> scene (~180 lines): galaxy/planets via @react-three/drei, OrbitControls, lighting. Exports default Scene. MUST render a visible <canvas>.",
    });
    componentFiles.push({
      path: "src/components/Particles.tsx",
      purpose: "Particle-field effect component (~150 lines) using points in r3f. Exports default Particles.",
    });
  }

  const componentPaths = componentFiles.map((f) => f.path);
  const files: FilePlanEntry[] = [
    { path: "package.json", purpose: "Manifest with vite scripts (dev/build/preview) + deps" },
    { path: "tsconfig.json", purpose: "TypeScript config for a Vite React app (bundler resolution, jsx react-jsx, allow importing .tsx)" },
    { path: "vite.config.ts", purpose: "Vite config registering @vitejs/plugin-react" },
    { path: "index.html", purpose: "HTML entry with <div id=\"root\"></div> and a module script importing /src/main.tsx" },
    { path: "src/index.css", purpose: "Global styles (reset, body background, layout)" },
    ...componentFiles,
    {
      path: "src/App.tsx",
      purpose:
        "Root component. Import and compose the section components (Navbar, Hero, Features, Pricing, FAQ, Footer" +
        (wants3d ? ", Scene, Particles" : "") +
        "). Each must be rendered so the page is NOT blank. Exports default App.",
      dependsOn: componentPaths,
    },
    {
      path: "src/main.tsx",
      purpose: "React entry: createRoot(document.getElementById('root')!).render(<App/>). Imports ./index.css.",
      dependsOn: ["src/App.tsx"],
    },
  ];

  return {
    stack: {
      language: "TypeScript",
      runtime: "Node.js",
      framework: "Vite + React 19",
      ui: "React 19",
      styling: "CSS",
      testing: "Vitest",
      extras: wants3d ? ["three.js / @react-three/fiber / drei"] : [],
    },
    dependencies: deps,
    routes: [{ path: "/", kind: "page", purpose: "Single-page app entry" }],
    files,
    api: [],
    // Commands go through npm so locally-installed bins (vite) resolve.
    build: "npm run build",
    start: "npm run preview",
    dev: "npm run dev",
    test: "npm run test",
    scripts: { dev: "vite", build: "vite build", preview: "vite preview" },
  };
}

/** Pick a Node CLI stack. */
function cliStack(_task: TaskAnalysis): StackChoice {
  return {
    stack: {
      language: "TypeScript",
      runtime: "Node.js",
      testing: "node:test",
      extras: [],
    },
    dependencies: [
      { name: "typescript", version: "^5.7.0", dev: true, purpose: "Type safety" },
      { name: "tsx", version: "^4.19.0", dev: true, purpose: "Run TS directly" },
    ],
    routes: [],
    api: [],
    files: [
      { path: "package.json", purpose: "Manifest with bin entry + scripts" },
      { path: "tsconfig.json", purpose: "TypeScript config" },
      { path: "src/cli.ts", purpose: "CLI entry point + argument parsing" },
      { path: "src/index.ts", purpose: "Core library logic" },
    ],
    build: "npm run build",
    start: "node dist/cli.js",
    dev: "tsx src/cli.ts",
    test: "node --test",
    scripts: { build: "tsc", dev: "tsx src/cli.ts" },
  };
}

/** Pick a Python FastAPI stack when Python is the constraint. */
function pythonApiStack(_task: TaskAnalysis): StackChoice {
  return {
    stack: {
      language: "Python",
      runtime: "CPython 3.x",
      framework: "FastAPI",
      testing: "pytest",
      extras: ["uvicorn"],
    },
    dependencies: [
      { name: "fastapi", version: "*", purpose: "Web framework" },
      { name: "uvicorn", version: "*", purpose: "ASGI server" },
      { name: "pydantic", version: "*", purpose: "Validation/models" },
      { name: "pytest", version: "*", dev: true, purpose: "Testing" },
    ],
    routes: [],
    api: [{ method: "GET", path: "/health", purpose: "Health check", response: "{status:ok}" }],
    files: [
      { path: "requirements.txt", purpose: "Python dependencies" },
      { path: "app/main.py", purpose: "FastAPI app + routes" },
      { path: "app/__init__.py", purpose: "Package marker" },
      { path: "tests/test_health.py", purpose: "Smoke test for /health" },
    ],
    build: "pip install -r requirements.txt",
    start: "uvicorn app.main:app --host 0.0.0.0 --port 8000",
    dev: "uvicorn app.main:app --reload",
    test: "pytest",
  };
}

function chooseStack(task: TaskAnalysis, env: EnvironmentReport, db: DatabaseSpec): StackChoice {
  const pythonRequested = task.constraints.includes("language: Python");
  if (pythonRequested && hasTool(env, "python") && (task.kind === "api-service" || task.kind === "data-pipeline")) {
    return pythonApiStack(task);
  }
  if (task.kind === "cli-tool" || task.kind === "library") return cliStack(task);

  // Honor an explicitly requested frontend tool. Vite (or React without Next,
  // e.g. a static marketing/SPA site) → Vite+React; otherwise default to Next.
  const wantsVite = task.constraints.includes("framework: Vite");
  const wantsReact = task.constraints.includes("framework: React");
  const wantsNext = task.constraints.includes("framework: Next.js");
  // 3D / immersive sites build far more reliably as a client-only Vite SPA than
  // on Next's App Router (no SSR "use client" pitfalls for three.js/r3f), and
  // the Vite stack ships the full r3f + drei dependency set.
  const has3d = task.features.includes("3D graphics") || task.features.includes("immersive visuals");
  if (wantsVite || (wantsReact && !wantsNext) || (has3d && !wantsNext)) return viteReactStack(task);

  // Default everything web-ish to the Next stack.
  return webStack(task, db);
}

export function generateBlueprint(task: TaskAnalysis, env: EnvironmentReport): Blueprint {
  const database = chooseDatabase(task);
  const choice = chooseStack(task, env, database);

  const name = deriveName(task.summary);

  return {
    blueprintVersion: BLUEPRINT_VERSION,
    name,
    description: task.summary,
    kind: task.kind === "unknown" ? "web-app" : task.kind,
    complexity: task.complexity,
    architecture: describeArchitecture(task, choice, database),
    stack: choice.stack,
    dependencies: choice.dependencies,
    routes: choice.routes,
    api: choice.api,
    database,
    runCommands: {
      // --legacy-peer-deps avoids ERESOLVE peer conflicts that are common in
      // the React 19 + three.js ecosystem; --no-audit/--no-fund keep it quiet.
      install:
        choice.stack.language === "Python"
          ? choice.build
          : "npm install --no-audit --no-fund --legacy-peer-deps",
      dev: choice.dev,
      build: choice.build,
      start: choice.start,
      test: choice.test,
    },
    packageScripts: choice.scripts,
    files: choice.files,
    constraints: task.constraints,
    qualities: task.qualities,
    createdAt: Date.now(),
  };
}

function deriveName(summary: string): string {
  const words = summary
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w && !["a", "an", "the", "build", "create", "make", "app", "for", "with"].includes(w))
    .slice(0, 3);
  return (words.join("-") || "app").slice(0, 40);
}

function describeArchitecture(task: TaskAnalysis, choice: StackChoice, db: DatabaseSpec): string {
  const parts = [
    `${choice.stack.language} ${choice.stack.framework ?? choice.stack.runtime} ${task.kind}.`,
  ];
  if (db.engine !== "none") parts.push(`Persistence via ${db.engine} (${db.access}).`);
  if (choice.api.length > 0) parts.push(`${choice.api.length} API endpoint(s).`);
  if (task.qualities.length > 0) parts.push(`Quality targets: ${task.qualities.join(", ")}.`);
  return parts.join(" ");
}
