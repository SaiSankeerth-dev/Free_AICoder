/**
 * Screenshot vision check. Judges whether a rendered screenshot plausibly
 * matches the user's request — the last line of defence against a build that
 * compiles and mounts but looks nothing like what was asked (or is a blank /
 * error page that slipped past the DOM checks).
 *
 * Uses a vision model, best-effort and free-first:
 *   Claude vision (if ANTHROPIC_API_KEY) → local Ollama vision model → skip.
 *
 * It is intentionally conservative: it only returns a FAIL when a vision model
 * clearly says the render does not match. Any infrastructure problem (no model,
 * parse error, network) returns null so the build is never blocked by the
 * vision layer itself.
 */

import { readFile } from "node:fs/promises";

export interface VisionVerdict {
  pass: boolean;
  reason: string;
}

const OLLAMA_HOST = (process.env["OLLAMA_HOST"] ?? "http://localhost:11434").replace(/\/$/, "");

/** Vision-capable Ollama model families to look for. */
const VISION_FAMILIES = ["llama3.2-vision", "llava", "bakllava", "moondream", "qwen2.5-vl", "qwen2-vl", "minicpm-v", "-vl", "vision"];

function buildPrompt(expectation: string): string {
  return [
    `An application was generated to satisfy this request:`,
    `"${expectation}"`,
    ``,
    `You are looking at a screenshot of the rendered application in a browser.`,
    `Decide if it plausibly matches the request AND shows a real, styled, non-blank UI`,
    `(NOT a blank white page, NOT an error page, NOT just unstyled text).`,
    `Respond with ONLY a JSON object: {"pass": true|false, "reason": "<one short sentence>"}.`,
  ].join("\n");
}

function parseVerdict(text: string): VisionVerdict | null {
  const m = text.match(/\{[\s\S]*?\}/);
  if (!m) return null;
  try {
    const obj = JSON.parse(m[0]) as { pass?: unknown; reason?: unknown };
    if (typeof obj.pass !== "boolean") return null;
    return { pass: obj.pass, reason: typeof obj.reason === "string" ? obj.reason : "" };
  } catch {
    return null;
  }
}

async function anthropicVision(b64: string, expectation: string): Promise<VisionVerdict | null> {
  const key = process.env["ANTHROPIC_API_KEY"];
  if (!key) return null;
  try {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({
        model: "claude-sonnet-4-6",
        max_tokens: 200,
        messages: [
          {
            role: "user",
            content: [
              { type: "image", source: { type: "base64", media_type: "image/png", data: b64 } },
              { type: "text", text: buildPrompt(expectation) },
            ],
          },
        ],
      }),
      signal: AbortSignal.timeout(60_000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { content?: Array<{ type: string; text?: string }> };
    const text = (data.content ?? []).filter((b) => b.type === "text").map((b) => b.text ?? "").join("");
    return parseVerdict(text);
  } catch {
    return null;
  }
}

async function findOllamaVisionModel(): Promise<string | null> {
  try {
    const res = await fetch(`${OLLAMA_HOST}/api/tags`, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) return null;
    const data = (await res.json()) as { models?: Array<{ name: string }> };
    const names = data.models?.map((m) => m.name) ?? [];
    for (const fam of VISION_FAMILIES) {
      const hit = names.find((n) => n.toLowerCase().includes(fam));
      if (hit) return hit;
    }
    return null;
  } catch {
    return null;
  }
}

async function ollamaVision(b64: string, expectation: string): Promise<VisionVerdict | null> {
  const model = await findOllamaVisionModel();
  if (!model) return null;
  try {
    const res = await fetch(`${OLLAMA_HOST}/api/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        model,
        stream: false,
        think: false,
        messages: [{ role: "user", content: buildPrompt(expectation), images: [b64] }],
      }),
      signal: AbortSignal.timeout(180_000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { message?: { content?: string } };
    return parseVerdict(data.message?.content ?? "");
  } catch {
    return null;
  }
}

/**
 * Judge a screenshot against the request. Returns a verdict, or null when no
 * vision model is available or anything goes wrong (so the build is never
 * blocked by the vision layer itself).
 */
export async function judgeScreenshot(imagePath: string, expectation: string): Promise<VisionVerdict | null> {
  let b64: string;
  try {
    b64 = (await readFile(imagePath)).toString("base64");
  } catch {
    return null;
  }
  // Prefer Claude vision (stronger) when a key is present, else local model.
  return (await anthropicVision(b64, expectation)) ?? (await ollamaVision(b64, expectation));
}
