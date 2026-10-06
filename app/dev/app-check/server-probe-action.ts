"use server";

import { getSessionUser } from "@/lib/auth/session";
import { COACHES, EMPTY_PROFILE, type CoachProfile } from "@/lib/coach";
import { buildCoachPrompt, readGeminiResponse, type ReplyResult } from "@/lib/coach-ai";
import { classifyProviderError } from "@/lib/coach-errors";
import { COACH_MODEL } from "@/lib/coach-model";
import { dispatchCoachPrompt, verifyCoachAppCheck } from "@/lib/coach-provider";
import { DEVELOPMENT_PROJECT_ID } from "@/lib/firebase-app-check";

/**
 * Dev-only spike: the server-controlled Coach path, end to end, without touching Coach.
 *
 *   browser mints a limited-use App Check token
 *   → this action (verified session, verified token)
 *   → lib/coach-provider: the same transport, model and settings the real Coach uses
 *   → one reply, parsed by lib/coach-ai.
 *
 * The prompt is Coach's real system instruction built from a fixed synthetic profile with
 * no records attached, so nothing of the trader's is sent. A server action is reachable in
 * any build that compiles it, so this refuses on its own rather than relying on the page's
 * 404.
 */

const SYNTHETIC_PROFILE: CoachProfile = {
  ...EMPTY_PROFILE,
  coachId: "male",
  preferredName: "Test Trader",
  experience: "few-years",
  goal: "profitable",
  focus: ["discipline"],
  style: "direct",
};
const TEST_TURN = "This is a connectivity test. Reply with exactly: Vertsai Gemini server connection successful.";
const TOKEN_MAX = 4096;

let generations = 0;

export type ServerProbeResult =
  | {
      ok: true;
      reply: ReplyResult;
      generation: number;
      finishReason: string | null;
      modelVersion: string | null;
      usage: { prompt: number | null; output: number | null; thoughts: number | null; total: number | null };
      ms: number;
    }
  | { ok: false; error: string };

function devOnlyRefusal(): string | null {
  if (process.env.NODE_ENV !== "development") return "Dev only.";
  if (process.env.VERTSAI_ENV !== "development") return "VERTSAI_ENV is not development.";
  if (process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID !== DEVELOPMENT_PROJECT_ID || process.env.FIREBASE_PROJECT_ID !== DEVELOPMENT_PROJECT_ID) {
    return `Firebase is not configured for ${DEVELOPMENT_PROJECT_ID}.`;
  }
  return null;
}

export async function serverGeminiProbe(appCheckToken: unknown): Promise<ServerProbeResult> {
  const refusal = devOnlyRefusal();
  if (refusal) return { ok: false, error: refusal };

  /* The same boundary every Coach action uses: the trader comes from the verified session. */
  const user = await getSessionUser();
  if (!user) return { ok: false, error: "Not signed in. Sign in to Vertsai in this browser first." };

  if (typeof appCheckToken !== "string" || appCheckToken.length === 0 || appCheckToken.length > TOKEN_MAX) {
    return { ok: false, error: "No App Check token was sent." };
  }
  if (!(await verifyCoachAppCheck(appCheckToken))) return { ok: false, error: "App Check token rejected." };

  const coach = COACHES.find((c) => c.id === SYNTHETIC_PROFILE.coachId)!;
  const built = buildCoachPrompt(
    coach,
    SYNTHETIC_PROFILE,
    { subject: { kind: "open" }, facts: null, factsAt: null, messages: [{ id: "t", role: "trader", origin: "trader", text: TEST_TURN, at: new Date().toISOString() }] },
    [],
  );
  if (!built.ok) return { ok: false, error: "Prompt over budget." };

  const generation = ++generations;
  console.info(`[dev-ai-probe] generateContent #${generation} (${COACH_MODEL})`);
  const started = Date.now();
  try {
    const response = (await dispatchCoachPrompt(built.prompt, appCheckToken)) as {
      candidates?: { finishReason?: string }[];
      modelVersion?: string;
      usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number; totalTokenCount?: number };
    };
    const usage = response.usageMetadata;
    return {
      ok: true,
      reply: readGeminiResponse(response),
      generation,
      finishReason: response.candidates?.[0]?.finishReason ?? null,
      modelVersion: response.modelVersion ?? null,
      usage: {
        prompt: usage?.promptTokenCount ?? null,
        output: usage?.candidatesTokenCount ?? null,
        thoughts: usage?.thoughtsTokenCount ?? null,
        total: usage?.totalTokenCount ?? null,
      },
      ms: Date.now() - started,
    };
  } catch (error) {
    /* The category only: a provider message could echo the prompt. */
    const failure = classifyProviderError(error);
    console.error(`[dev-ai-probe] failed: ${failure.category}${failure.status ? ` (${failure.status})` : ""}`);
    return { ok: false, error: `Provider failure: ${failure.category}` };
  }
}
