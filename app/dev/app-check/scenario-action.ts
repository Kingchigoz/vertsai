"use server";

import { getSessionUser } from "@/lib/auth/session";
import { COACHES, EMPTY_PROFILE, type CoachProfile } from "@/lib/coach";
import { buildCoachPrompt, figuresNotInEvidence, readGeminiResponse, type ReplyResult } from "@/lib/coach-ai";
import { classifyProviderError } from "@/lib/coach-errors";
import { COACH_MAX_OUTPUT_TOKENS, COACH_MODEL, COACH_THINKING_LEVEL } from "@/lib/coach-model";
import { dispatchCoachPrompt, verifyCoachAppCheck } from "@/lib/coach-provider";
import type { CoachMessage, Conversation, FactSheet } from "@/lib/coach-room";
import { DEVELOPMENT_PROJECT_ID } from "@/lib/firebase-app-check";

/**
 * Dev-only: one synthetic Coach scenario through the real prompt builder and the real provider
 * settings, to measure COACH_MODEL at COACH_THINKING_LEVEL inside COACH_MAX_OUTPUT_TOKENS.
 *
 * Every word below is invented for the test. Nothing is read from Firestore, nothing is stored,
 * and the real Coach actions and gate are not involved. One call per click, never retried.
 */

const SYNTHETIC = "(synthetic test data)";
const at = "2026-10-06T12:00:00.000Z";
const trader = (id: string, text: string): CoachMessage => ({ id, role: "trader", origin: "trader", text, at });
const coach = (id: string, text: string): CoachMessage => ({ id, role: "coach", origin: "model", text, at });

const profile = (style: CoachProfile["style"]): CoachProfile => ({
  ...EMPTY_PROFILE,
  coachId: "female",
  preferredName: "Sam",
  experience: "few-years",
  goal: "profitable",
  focus: ["discipline", "patience"],
  style,
  rhythm: "on-request",
  completedAt: at,
});

/* Synthetic sheets in the evidence contract's shape (lib/coach-room EvidenceSource): Vertsai's figures, records, the trader's words. */
const daySheet: FactSheet = {
  headline: `Synthetic day, Tue 6 Oct, SIM-50K (Evaluation) ${SYNTHETIC}`,
  sections: [
    {
      title: "The day",
      rows: [
        { label: "Trades", value: "4 trades", source: "computed" },
        { label: "Net result", value: "-$85.00", tone: "loss", source: "computed" },
        { label: "Closed trades", value: "4 (2 won, 2 lost)", source: "computed" },
      ],
    },
    {
      title: "Result by their plan answers",
      rows: [
        { label: 'Answered "Yes"', value: "3 trades, +$52.50", tone: "gain", source: "computed" },
        { label: 'Answered "No"', value: "1 trade, -$137.50", tone: "loss", source: "computed" },
      ],
    },
    {
      title: "In order",
      rows: [
        { label: "09:41", value: "MES long, +$62.50, followed the plan: yes, they said", source: "record" },
        { label: "10:05", value: "MES short, -$50.00, followed the plan: yes, they said", source: "record" },
        { label: "10:07", value: "MES short, -$137.50, followed the plan: no, they said", source: "record" },
        { label: "11:20", value: "MES long, +$40.00, followed the plan: yes, they said", source: "record" },
      ],
    },
    { title: "Their reviews", rows: [{ label: "Reviewed", value: "4 of 4 trades", source: "computed" }] },
    {
      title: "Trade at 10:07, their review",
      rows: [{ label: "What got in the way", value: "Re-entered two minutes after the stop with double size, to win the loss back", source: "trader" }],
    },
    { title: "Where", rows: [{ label: "Account", value: "SIM-50K (Evaluation)", source: "record" }] },
  ],
  gaps: [],
};

const weekSheet: FactSheet = {
  headline: `Synthetic sessions, 28 Sep to 5 Oct, SIM-50K (Evaluation) ${SYNTHETIC}`,
  sections: [
    {
      title: "Across the sessions",
      rows: [
        { label: "Sessions", value: "6", source: "computed" },
        { label: "Net result", value: "-$780.00", tone: "loss", source: "computed" },
        { label: "Sessions opening with a losing trade", value: "5 of 6", source: "computed" },
        { label: "Sessions over the plan's trade limit", value: "3 of 6", source: "computed" },
      ],
    },
    {
      title: "Day by day",
      rows: [
        { label: "Mon 28 Sep", value: "8 trades, -$410.00; first trade lost", source: "computed" },
        { label: "Tue 29 Sep", value: "2 trades, +$140.00; first trade won", source: "computed" },
        { label: "Wed 30 Sep", value: "7 trades, -$295.00; first trade lost", source: "computed" },
        { label: "Thu 1 Oct", value: "2 trades, -$20.00; first trade lost", source: "computed" },
        { label: "Fri 2 Oct", value: "6 trades, -$230.00; first trade lost", source: "computed" },
        { label: "Mon 5 Oct", value: "2 trades, +$35.00; first trade lost", source: "computed" },
      ],
    },
    { title: "Their plan", rows: [{ label: "Daily trade limit", value: "3 trades", source: "trader" }] },
    {
      title: "Their notes",
      rows: [
        { label: "Thu 1 Oct", value: "Stopped after the second trade like the plan says. Hated it.", source: "trader" },
        { label: "Mon 5 Oct", value: "Lost the first one, walked away for 15 minutes, came back for one planned trade.", source: "trader" },
      ],
    },
  ],
  gaps: ["Notes were written for 2 of the 6 sessions."],
};

type Scenario = { profile: CoachProfile; conversation: Pick<Conversation, "subject" | "facts" | "factsAt" | "messages"> };

const SCENARIOS: Record<1 | 2 | 3, Scenario> = {
  1: {
    profile: profile("supportive"),
    conversation: {
      subject: { kind: "open" },
      facts: null,
      factsAt: null,
      messages: [trader("t1", "I followed my plan today but still finished red. How should I think about that?")],
    },
  },
  2: {
    profile: profile("analytical"),
    conversation: {
      subject: { kind: "day", accountId: "synthetic-account", tradingDay: "2026-10-06" },
      facts: daySheet,
      factsAt: at,
      messages: [
        { id: "q1", role: "coach", origin: "written", text: "Tell me about the day. What did you notice in yourself as it went on?", at },
        trader(
          "t1",
          "Small red day. The first two trades were exactly my plan and the stop on the second was fine. Then I jumped straight back in short because I was sure it was going lower and I wanted the loss back. That one hurt. The last trade was a clean setup again. Can you help me see what actually mattered today and what I should focus on next session?",
        ),
      ],
    },
  },
  3: {
    profile: profile("challenging"),
    conversation: {
      subject: { kind: "week", accountId: "synthetic-account", weekStart: "2026-09-28" },
      facts: weekSheet,
      factsAt: at,
      messages: [
        { id: "q1", role: "coach", origin: "written", text: "Step back and look at the whole week. What's the one thing you'd repeat, and the one thing you wouldn't?", at },
        trader("t1", "I'd repeat Thursday and Monday. I wouldn't repeat what happens after I lose early."),
        coach("c1", "What happens after you lose early, in your own words?"),
        trader(
          "t2",
          "Honestly I think it's just bad luck that my first trade keeps losing, the market has been choppy at the open. When the first one loses I feel like the day is already ruined so I trade more to fix it. On Thursday and Monday I forced myself to stop and it felt terrible but the numbers were better. Can you tell me what the actual pattern is here, push back on my thinking if I'm wrong, and give me one practical thing to do next session?",
        ),
      ],
    },
  },
};

export interface ScenarioResult {
  ok: boolean;
  scenario: number;
  error?: string;
  reply?: ReplyResult;
  rawText?: string;
  model: string;
  thinkingLevel: string;
  maxOutputTokens: number;
  usage?: { prompt: number | null; output: number | null; thoughts: number | null; total: number | null };
  finishReason?: string | null;
  modelVersion?: string | null;
  ms?: number;
  promptChars?: number;
  /** Money amounts or percentages in the reply that were in nothing the coach was given. */
  derivedFigures?: string[];
  evidence?: string;
}

export async function runCoachScenario(scenario: unknown, appCheckToken: unknown): Promise<ScenarioResult> {
  const base = { scenario: Number(scenario), model: COACH_MODEL, thinkingLevel: COACH_THINKING_LEVEL, maxOutputTokens: COACH_MAX_OUTPUT_TOKENS };
  if (process.env.NODE_ENV !== "development" || process.env.VERTSAI_ENV !== "development") return { ...base, ok: false, error: "Dev only." };
  if (process.env.FIREBASE_PROJECT_ID !== DEVELOPMENT_PROJECT_ID || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID !== DEVELOPMENT_PROJECT_ID) return { ...base, ok: false, error: "Not vertsai-dev." };
  if (!(await getSessionUser())) return { ...base, ok: false, error: "Not signed in." };
  if (scenario !== 1 && scenario !== 2 && scenario !== 3) return { ...base, ok: false, error: "Unknown scenario." };
  if (typeof appCheckToken !== "string" || appCheckToken.length === 0 || appCheckToken.length > 4096 || !(await verifyCoachAppCheck(appCheckToken))) {
    return { ...base, ok: false, error: "App Check token rejected." };
  }

  const { profile: p, conversation } = SCENARIOS[scenario];
  const built = buildCoachPrompt(COACHES.find((c) => c.id === p.coachId)!, p, conversation, []);
  if (!built.ok) return { ...base, ok: false, error: "Prompt over budget." };
  const promptChars = built.prompt.system.length + built.prompt.turns.reduce((sum, t) => sum + t.text.length, 0);

  console.info(`[dev-ai-scenario] generateContent scenario ${scenario} (${COACH_MODEL}, ${COACH_THINKING_LEVEL}, max ${COACH_MAX_OUTPUT_TOKENS})`);
  const started = Date.now();
  try {
    const response = (await dispatchCoachPrompt(built.prompt, appCheckToken)) as {
      candidates?: { finishReason?: string; content?: { parts?: { text?: string; thought?: boolean }[] } }[];
      modelVersion?: string;
      usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number; totalTokenCount?: number };
    };
    const ms = Date.now() - started;
    const usage = response.usageMetadata;
    const parts = Array.isArray(response.candidates?.[0]?.content?.parts) ? response.candidates[0].content!.parts! : [];
    const reply = readGeminiResponse(response);
    const result: ScenarioResult = {
      ...base,
      ok: true,
      reply,
      derivedFigures: reply.ok ? figuresNotInEvidence(reply.text, [built.prompt.system, ...built.prompt.turns.map((t) => t.text)]) : [],
      evidence: built.evidence,
      rawText: parts.filter((part) => part && typeof part.text === "string" && part.thought !== true).map((part) => part.text).join(""),
      usage: { prompt: usage?.promptTokenCount ?? null, output: usage?.candidatesTokenCount ?? null, thoughts: usage?.thoughtsTokenCount ?? null, total: usage?.totalTokenCount ?? null },
      finishReason: response.candidates?.[0]?.finishReason ?? null,
      modelVersion: response.modelVersion ?? null,
      ms,
      promptChars,
    };
    console.info(`[dev-ai-scenario] scenario ${scenario}: finish ${result.finishReason}, tokens ${JSON.stringify(result.usage)}, ${ms} ms, derived figures ${result.derivedFigures?.length ?? 0}`);
    return result;
  } catch (error) {
    const failure = classifyProviderError(error);
    console.error(`[dev-ai-scenario] scenario ${scenario} failed: ${failure.category} (${failure.dispatch})${failure.status ? ` ${failure.status}` : ""}`);
    return { ...base, ok: false, error: `Provider failure: ${failure.category}, dispatch ${failure.dispatch}` };
  }
}
