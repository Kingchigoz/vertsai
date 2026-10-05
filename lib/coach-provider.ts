import "server-only";

import { geminiRequest, readGeminiResponse, type ModelTurn, type ReplyResult } from "@/lib/coach-ai";

/**
 * The coach's language model: Google Gemini, called over its REST API from the server.
 *
 * Configured by two server-only environment variables, never exposed to the browser:
 *   GEMINI_API_KEY   required; without it the coach cannot reply, and says so
 *   GEMINI_MODEL     optional; defaults to DEFAULT_MODEL
 *
 * There is no fallback text. When the model is not configured, or fails, the trader is
 * told plainly and nothing is written in the coach's name.
 */
export const DEFAULT_MODEL = "gemini-2.5-flash";
export const DAILY_REPLY_LIMIT = 60;
const TIMEOUT_MS = 30_000;
const MODEL_NAME = /^[a-z0-9][a-z0-9.\-]{1,62}$/u;

export function coachModelConfigured(): boolean {
  return typeof process.env.GEMINI_API_KEY === "string" && process.env.GEMINI_API_KEY.trim().length > 0;
}

function modelName(): string {
  const configured = process.env.GEMINI_MODEL?.trim();
  return configured && MODEL_NAME.test(configured) ? configured : DEFAULT_MODEL;
}

export async function generateCoachReply(system: string, turns: readonly ModelTurn[], fetcher: typeof fetch = fetch): Promise<ReplyResult> {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) return { ok: false, reason: "unconfigured" };
  try {
    const response = await fetcher(`https://generativelanguage.googleapis.com/v1beta/models/${modelName()}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify(geminiRequest(system, turns)),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
    if (!response.ok) {
      // Status only: the body can echo the prompt, which holds the trader's words.
      console.error(`[coach] model request failed with status ${response.status}`);
      return { ok: false, reason: "failed" };
    }
    return readGeminiResponse(await response.json());
  } catch (error) {
    console.error(`[coach] model request failed: ${error instanceof Error ? error.name : "unknown"}`);
    return { ok: false, reason: "failed" };
  }
}
