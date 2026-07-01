/**
 * Provider factory. Maps a selected ModelSpec to a concrete LlmProvider and
 * resolves a working provider at runtime, with graceful fallback:
 *
 *   cloud Anthropic (if ANTHROPIC_API_KEY)  →  local Ollama coder  →  error
 *
 * This lets the platform run end-to-end with no cloud credentials whenever the
 * host has a usable local coding model pulled.
 */

import type { ModelSpec } from "../models/registry.js";
import { AnthropicProvider } from "./anthropic.js";
import { OllamaProvider } from "./ollama.js";
import { LlmError, type LlmProvider } from "./provider.js";

/** Local models are slow; give them a generous per-call timeout. */
const LOCAL_TIMEOUT_MS = 600_000;

export function providerFor(model: ModelSpec): LlmProvider {
  if (model.hosting === "cloud" && model.provider === "anthropic") {
    return new AnthropicProvider(model.id);
  }
  if (model.hosting === "local" && model.provider === "ollama") {
    return new OllamaProvider(model.id, { timeout: LOCAL_TIMEOUT_MS });
  }
  // Default: treat unknown cloud as anthropic, unknown local as ollama.
  return model.hosting === "cloud"
    ? new AnthropicProvider(model.id)
    : new OllamaProvider(model.id, { timeout: LOCAL_TIMEOUT_MS });
}

/** Preference order of local coding model families to fall back to. */
const LOCAL_CODER_PREFERENCE = ["qwen3-coder", "qwen2.5-coder", "deepseek-coder", "qwen3", "llama3"];

/**
 * Resolve a usable provider for a chosen model. If the chosen provider is not
 * available (e.g. no API key), fall back to the best available local coder from
 * `localTags`. Throws if nothing is reachable.
 */
export async function resolveProvider(
  chosen: ModelSpec,
  localTags: string[],
): Promise<LlmProvider> {
  const primary = providerFor(chosen);
  if (await primary.available()) return primary;

  // Fallback: find a local coding model the host actually has.
  for (const family of LOCAL_CODER_PREFERENCE) {
    const tag = localTags.find((t) => t.toLowerCase().includes(family));
    if (tag) {
      const p = new OllamaProvider(tag, { timeout: LOCAL_TIMEOUT_MS });
      if (await p.available()) return p;
    }
  }

  throw new LlmError(
    `no usable LLM provider: ${chosen.label} unavailable and no local coder among [${localTags.join(", ")}]`,
    primary.id,
  );
}
