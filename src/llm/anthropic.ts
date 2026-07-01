/**
 * Anthropic provider — calls the Claude Messages API. Gated on ANTHROPIC_API_KEY;
 * when no key is present, available() returns false and the factory falls back
 * to a local provider. Uses fetch (no SDK dependency) to keep the core lean.
 */

import { LlmError, type LlmProvider, type LlmRequest, type LlmResponse } from "./provider.js";

const API_URL = "https://api.anthropic.com/v1/messages";
const API_VERSION = "2023-06-01";

interface AnthropicResponse {
  content?: Array<{ type: string; text?: string }>;
  model?: string;
  usage?: { input_tokens?: number; output_tokens?: number };
  error?: { message?: string };
}

export interface AnthropicOptions {
  apiKey?: string;
  timeout?: number;
}

export class AnthropicProvider implements LlmProvider {
  readonly id = "anthropic";
  readonly model: string;
  private readonly apiKey: string | undefined;
  private readonly timeout: number;

  constructor(model: string, opts: AnthropicOptions = {}) {
    this.model = model;
    this.apiKey = opts.apiKey ?? process.env["ANTHROPIC_API_KEY"];
    this.timeout = opts.timeout ?? 120_000;
  }

  async available(): Promise<boolean> {
    return !!this.apiKey;
  }

  async complete(req: LlmRequest): Promise<LlmResponse> {
    if (!this.apiKey) {
      throw new LlmError("ANTHROPIC_API_KEY not set", this.id);
    }

    // Claude takes a top-level `system` string; other messages are user/assistant.
    const system = req.messages
      .filter((m) => m.role === "system")
      .map((m) => m.content)
      .join("\n\n");
    const messages = req.messages
      .filter((m) => m.role !== "system")
      .map((m) => ({ role: m.role, content: m.content }));

    let res: Response;
    try {
      res = await fetch(API_URL, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": this.apiKey,
          "anthropic-version": API_VERSION,
        },
        body: JSON.stringify({
          model: this.model,
          max_tokens: req.maxTokens ?? 4096,
          temperature: req.temperature ?? 0.2,
          ...(system ? { system } : {}),
          messages,
          ...(req.stop ? { stop_sequences: req.stop } : {}),
        }),
        signal: AbortSignal.timeout(this.timeout),
      });
    } catch (err) {
      throw new LlmError(`anthropic request failed: ${String(err)}`, this.id, err);
    }

    const data = (await res.json()) as AnthropicResponse;
    if (!res.ok || data.error) {
      throw new LlmError(`anthropic HTTP ${res.status}: ${data.error?.message ?? "unknown"}`, this.id);
    }

    const text = (data.content ?? [])
      .filter((b) => b.type === "text")
      .map((b) => b.text ?? "")
      .join("");

    return {
      text,
      model: data.model ?? this.model,
      provider: this.id,
      usage: { input: data.usage?.input_tokens, output: data.usage?.output_tokens },
    };
  }
}
