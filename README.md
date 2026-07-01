<div align="center">

# Free AICoder

![License](https://img.shields.io/github/license/SaiSankeerth-dev/Free_AICoder) ![Language](https://img.shields.io/github/languages/top/SaiSankeerth-dev/Free_AICoder) ![Free](https://img.shields.io/badge/cost-100%25%20free-brightgreen)

**An autonomous software-engineering platform that turns a one-line idea into a real, verified, running application — using 100% free AI tools.**

No paid API key required. Runs on local Ollama models and free cloud coding agents, with a self-repairing build loop that keeps iterating until the app actually builds, runs, and matches what you asked for.

![Free AICoder — generated 3D galaxy site](assets/galaxy-demo.png)

*Above: a premium 3D galaxy marketing site (React + Vite + Three.js) generated end-to-end by Free AICoder from the prompt “a 3D galaxy website”, then auto-repaired and browser-validated until it rendered correctly.*

</div>

---

## ✨ What it does

You give it an idea. It does the rest:

```
Idea → Research → Blueprint → Docs → Multi-agent codegen →
Install → Build → Run → Browser validation → Self-repair → Working app
```

- **Free by default.** Local **Ollama** models or **OpenCode** free cloud models. Optional `ANTHROPIC_API_KEY` for stronger/faster results.
- **Real validation, not "it compiled".** For web apps it launches the app in a real browser (Playwright) and checks it *actually renders* — no blank pages, no console/runtime errors, required sections present, requirement coverage, performance, and accessibility.
- **Self-repairing loop.** On any failure a **failure analyzer** categorizes the problem, routes it to the right specialist persona, and a repair worker fixes only the affected files — then rebuilds and re-validates, up to N iterations.
- **Never fakes success.** A project is "done" only when build + run + validation all pass.
- **Full project workspace.** Every build lands in `projects/<name>/` with blueprint, PRD/TRD/UX docs, README, build logs, validation report, and a registry (`projects/index.json`).

## 🚀 Quick start

```bash
# 1. Clone
git clone https://github.com/SaiSankeerth-dev/Free_AICoder.git
cd Free_AICoder

# 2. Install the platform's own deps
npm install

# 3. (Free local engine) install Ollama + a coding model
#    https://ollama.com  →  then:
ollama pull qwen2.5-coder

# 4. (Recommended) enable browser validation for web apps
npm i -D playwright && npx playwright install chromium

# 5. Build something
npm run dev -- build "a 3D galaxy website with pricing and FAQ" --execute
```

Your generated project appears in `projects/<name>/`. Open it, run `npm run dev`, and you're live.

## 🧰 Requirements

| Tool | Why | Required? |
|------|-----|-----------|
| **Node.js ≥ 20** | Runs the platform + Node/TS targets | ✅ |
| **npm** | Installs generated-project deps | ✅ |
| **Ollama** + a coding model | Free local code generation | one engine needed |
| **OpenCode** CLI | Free cloud coding agent (`--backend opencode`) | alternative engine |
| **Playwright** | Real browser validation of web apps | recommended |
| **Git** | Optional GitHub delivery stage | optional |

## 🔌 Free engines (pick one)

Free AICoder runs with no paid key using either backend:

```bash
# Local: Ollama model (default)
npm run dev -- build "<idea>" --execute

# Free cloud: OpenCode agent (often stronger/faster than a local 30B)
npm run dev -- build "<idea>" --execute --backend opencode
```

Install OpenCode from https://opencode.ai. Pick its model with
`AICODE_OPENCODE_MODEL` (default `opencode/deepseek-v4-flash-free`).

Optional paid upgrade — set `ANTHROPIC_API_KEY` to use Claude for the strongest, fastest generation and repair.

## 📖 How to use

`npm run dev --` forwards to the CLI. Three modes:

```bash
npm run dev -- plan  "<idea>"              # blueprint + docs only (instant)
npm run dev -- "<idea>"                     # full pipeline, scaffold only (dry)
npm run dev -- build "<idea>" --execute     # real build/run/validate/repair loop
```

Useful flags:

| Flag | Meaning |
|------|---------|
| `--out, -o <dir>` | Output directory (default `projects/<name>`) |
| `--execute` | Run the real install → build → run → validate → repair loop |
| `--backend <name>` | `model` (default) or `opencode` (free cloud agent) |
| `--max-loops <n>` | Repair iteration cap (default 10) |
| `--verbose, -v` | Debug logging (per-file codegen + failure diagnostics) |

Extras:

```bash
npm run dev -- agents "security"   # search 217 specialist personas
npm run dev -- projects            # list everything you've generated
```

See [RUNNING.md](RUNNING.md) for the full guide and troubleshooting.

## 🏗️ How it works

Free AICoder runs a professional engineering pipeline over a single source of
truth (`blueprint.json`):

1. **Task analysis** — extract intent, features, complexity, stack.
2. **Research** — live web research (free DuckDuckGo, or Firecrawl) feeds real
   best-practices into generation.
3. **Environment + capability** — detect tools, decide local vs cloud.
4. **Blueprint + docs** — architecture, per-file plan, PRD/TRD/UX/flow/plan.
5. **Agent selection** — pick a specialist roster (frontend, backend, database,
   security, QA, …) from a 217-persona library.
6. **Loop engineering (the heart)** — generate → install → build → run →
   **validate** → analyze failures → **repair** → repeat until it works.
7. **Continuous learning** — every run records prompts, errors, root causes,
   and repair plans to improve future builds.

### The validation gauntlet (web targets)

```
load → console/runtime/network errors? → blank page? → 3D <canvas>? →
required sections (nav/hero/footer)? → requirement coverage ≥ threshold? →
interaction (nav/buttons/forms) → animations → responsive → performance →
accessibility → AI-vision screenshot match → PASS
```

Any failure feeds the repair loop. Build success alone is never "done".

## 🧠 Tech

TypeScript · Node.js · Playwright · Ollama · OpenCode · react-three-fiber (for
generated 3D sites). No runtime dependencies in the core — lean by design.

## 🤝 Credits

- Specialist agent personas vendored from
  [agency-agents](https://github.com/msitarzewski/agency-agents) (MIT).
- UI guidelines adapted from Vercel's
  [Web Interface Guidelines](https://github.com/vercel-labs/web-interface-guidelines).

## 📜 License

MIT — see [LICENSE](LICENSE).
