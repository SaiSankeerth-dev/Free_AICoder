# Vendored Agent Library

The agent persona files in this directory are vendored from:

**agency-agents** — https://github.com/msitarzewski/agency-agents
Copyright (c) 2025 AgentLand Contributors — MIT License (see `LICENSE`).

They are used unmodified as the specialist persona library powering AI_CODE's
Multi-Agent Engineering stage. Each file is a Markdown document with YAML
frontmatter (`name`, `description`, `color`, `emoji`, `vibe`) followed by a
system-prompt body. `divisions.json` is the source of truth for the division set.

AI_CODE loads these at runtime (see `src/agents/`) and selects the relevant
agents per blueprint; it does not copy their code, only their personas/prompts.
