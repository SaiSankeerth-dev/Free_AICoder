/**
 * LLM provider abstraction. The platform routes role-assigned models
 * (reasoning/coding/docs/debug) to a concrete provider behind this interface,
 * so the generation/repair logic is model- and vendor-agnostic.
 */

export type LlmRole = "system" | "user" | "assistant";

export interface LlmMessage {
  role: LlmRole;
  content: string;
}

export interface LlmRequest {
  messages: LlmMessage[];
  /** 0..1; lower = more deterministic. Default 0.2 for codegen. */
  temperature?: number;
  /** Hard cap on output tokens. */
  maxTokens?: number;
  /** Stop sequences, if supported. */
  stop?: string[];
}

export interface LlmResponse {
  text: string;
  model: string;
  provider: string;
  /** Best-effort token usage when the backend reports it. */
  usage?: { input?: number; output?: number };
}

export interface LlmProvider {
  readonly id: string;
  readonly model: string;
  /** Cheap reachability/credential check. */
  available(): Promise<boolean>;
  complete(req: LlmRequest): Promise<LlmResponse>;
}

export class LlmError extends Error {
  constructor(
    message: string,
    readonly provider: string,
    override readonly cause?: unknown,
  ) {
    super(message);
    this.name = "LlmError";
  }
}
