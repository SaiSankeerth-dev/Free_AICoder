/**
 * Ollama provider — talks to a local Ollama daemon over HTTP (default
 * http://localhost:11434). Enables fully-local code generation/repair with no
 * cloud credentials, using whatever coding model the host has pulled.
 */

import { LlmError, type LlmProvider, type LlmRequest, type LlmResponse } from "./provider.js";

interface OllamaChatResponse {
  model: string;
  message?: { role: string; content: string };
  prompt_eval_count?: number;
  eval_count?: number;
  error?: string;
}

export interface OllamaOptions {
  host?: string;
  /** Request timeout in ms. Local 30B models can be slow — default 5 min. */
  timeout?: number;
}

export class OllamaProvider implements LlmProvider {
  readonly id = "ollama";
  readonly model: string;
  private readonly host: string;
  private readonly timeout: number;

  constructor(model: string, opts: OllamaOptions = {}) {
    this.model = model;
    this.host = (opts.host ?? process.env["OLLAMA_HOST"] ?? "http://localhost:11434").replace(/\/$/, "");
    this.timeout = opts.timeout ?? 300_000;
  }

  async available(): Promise<boolean> {
    try {
      const res = await fetch(`${this.host}/api/tags`, { signal: AbortSignal.timeout(5000) });
      if (!res.ok) return false;
      const data = (await res.json()) as { models?: Array<{ name: string }> };
      const names = data.models?.map((m) => m.name) ?? [];
      // Match exact or by family prefix (tags carry :latest etc.).
      return names.some((n) => n === this.model || n.startsWith(this.model.split(":")[0]!));
    } catch {
      return false;
    }
  }

  async complete(req: LlmRequest): Promise<LlmResponse> {
    const body = {
      model: this.model,
      messages: req.messages,
      stream: false,
      // Disable chain-of-thought for "thinking" models (e.g. qwen3) so the
      // response is the answer itself, not reasoning tokens. Ignored by models
      // that don't support it.
      think: false,
      options: {
        temperature: req.temperature ?? 0.2,
        ...(req.maxTokens ? { num_predict: req.maxTokens } : {}),
        ...(req.stop ? { stop: req.stop } : {}),
      },
    };

    // Local daemons drop connections under memory pressure (a large model gets
    // unloaded between calls) and "fetch failed" is transient. Retry network-
    // level failures with backoff before giving up. A non-OK HTTP response is
    // a real error and is not retried.
    const maxAttempts = 3;
    let lastErr: unknown;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      let res: Response;
      try {
        res = await fetch(`${this.host}/api/chat`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(this.timeout),
        });
      } catch (err) {
        lastErr = err;
        if (attempt < maxAttempts) {
          await new Promise((r) => setTimeout(r, 2000 * attempt));
          continue; // retry transient network failure
        }
        throw new LlmError(
          `ollama request failed after ${maxAttempts} attempts: ${String(err)}`,
          this.id,
          err,
        );
      }

      if (!res.ok) {
        throw new LlmError(`ollama HTTP ${res.status}: ${await res.text()}`, this.id);
      }
      const data = (await res.json()) as OllamaChatResponse;
      if (data.error) throw new LlmError(`ollama error: ${data.error}`, this.id);

      return {
        text: data.message?.content ?? "",
        model: data.model,
        provider: this.id,
        usage: { input: data.prompt_eval_count, output: data.eval_count },
      };
    }
    // Unreachable, but satisfies the type checker.
    throw new LlmError(`ollama request failed: ${String(lastErr)}`, this.id, lastErr);
  }
}
