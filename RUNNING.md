# How to Run AI_CODE

A practical guide to running the platform on your machine.

## 1. Prerequisites

Already present on this machine (auto-detected by the Environment stage):

| Tool | Needed for |
|------|-----------|
| Node.js ≥ 20 | Running AI_CODE itself + Node/TS targets |
| npm | Installing target-project dependencies |
| Git | The (optional) GitHub delivery stage |
| Ollama + a coding model | **Free** local code generation (no API key) |

Optional upgrades:

| Set this | To get |
|----------|--------|
| `ANTHROPIC_API_KEY` | Claude cloud models (faster, stronger codegen/repair) |
| `FIRECRAWL_API_KEY` | Richer research (default is free DuckDuckGo) |
| `npm i -D playwright && npx playwright install chromium` | Real browser validation of web apps |

## 2. One-time setup

```bash
cd C:\AI_Coder\AIcoder
npm install          # installs AI_CODE's own dev deps (tsx, typescript)
```

Check it runs:

```bash
npm run dev -- help
```

## 3. The three ways to run

AI_CODE has three modes. `npm run dev --` forwards args to the CLI.

### a) Plan — analysis + blueprint only (instant, no build)

```bash
npm run dev -- plan "Build a food delivery web app with auth, cart and payments"
```

Produces `output/<slug>/blueprint.json` + `output/<slug>/docs/` (PRD, TRD,
Backend Schema, UI/UX Spec, App Flow, Implementation Plan). No code is built.

### b) Dry run (default) — plan + scaffold + structural check

```bash
npm run dev -- "Create a premium 3D SaaS marketing site"
```

Runs the whole pipeline, scaffolds the file plan, and verifies structure — but
does **not** install/build/run. Fast way to preview what AI_CODE intends to do.

### c) Execute — the real build/run/validate/repair loop

```bash
npm run dev -- build "a tiny Node TypeScript CLI that prints a random quote" --out ./my-app --execute
```

This generates real code with the selected model, then loops:
**install → build → run → validate → repair** until it converges or hits the
retry cap. A run only succeeds when build, run, and validation all pass.

> Local models (Ollama 30B) are slow — expect a few minutes per iteration.
> With `ANTHROPIC_API_KEY` set, iterations are much faster.

## 4. Useful flags

| Flag | Meaning |
|------|---------|
| `--out, -o <dir>` | Output directory (default `output/<slug>`) |
| `--execute` | Run the real install/build/run/validate/repair loop |
| `--max-loops <n>` | Loop iteration cap (default 10) |
| `--github` | Allow local `git init` in the delivery stage |
| `--verbose, -v` | Debug logging (shows per-file codegen + failure diagnostics) |

## 5. Browse the specialist agents

```bash
npm run dev -- agents                      # list 16 divisions + counts
npm run dev -- agents "penetration testing" # search 217 personas
```

The relevant agents are auto-selected per project and author the matching files.

## 6. What you get in the output directory

```
output/<slug>/
  blueprint.json        # single source of truth
  docs/                 # PRD, TRD, Backend Schema, UI/UX, App Flow, Plan
  <generated project>   # package.json, src/, etc. (after --execute)
```

A run record is appended to `~/.aicode/learning.jsonl` for continuous learning.

## 7. Recommended first runs

```bash
# Free, fast, converges locally — good smoke test:
npm run dev -- build "a Node TS CLI that prints a random motivational quote" --execute

# Web app with browser validation (install Playwright first):
npm run dev -- build "a simple Express API with a /health endpoint" --execute --verbose
```

## 8. Dev / maintenance

```bash
npm run typecheck   # tsc --noEmit
npm test            # node:test suite
npm run build       # compile to dist/
npm start -- ...    # run the compiled CLI
```

## Troubleshooting

- **"no usable LLM provider"** — start Ollama and pull a coding model
  (`ollama pull qwen2.5-coder`), or set `ANTHROPIC_API_KEY`.
- **Loop won't converge locally** — raise `--max-loops`, use `--verbose` to see
  build diagnostics, or set `ANTHROPIC_API_KEY` for a stronger model.
- **Browser validation skipped** — install Playwright (section 1); without it,
  validation is HTTP-only.
- **Research shows "heuristic"** — you're offline or DuckDuckGo was unreachable;
  set `FIRECRAWL_API_KEY` for a more reliable provider.
