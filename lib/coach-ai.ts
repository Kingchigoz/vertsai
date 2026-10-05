/**
 * What the coach's language model is told, and how its answer is read back.
 *
 * ─── The boundary ────────────────────────────────────────────────────────────────
 *
 * The model is used for one thing: replying, in the coach's voice, to something the trader
 * has just said. It is never called to compute, count or summarise the trader's records:
 * those arrive already computed, as the fact sheet (lib/coach-facts), and the instructions
 * below forbid it from producing a figure that is not in front of it. It is never called
 * because a page was opened: only a trader sending a message, or asking again for a reply
 * that failed, reaches it, and what it writes is stored and shown from then on.
 *
 * Pure: building the request and reading the response are separate from sending it
 * (lib/coach-provider), so both can be checked without a network or a key.
 */

import { EXPERIENCES, FOCUS_AREAS, GOALS, RHYTHMS, STYLES, listPhrase, type Coach, type CoachProfile } from "./coach.ts";
import { KIND_LABELS, factSheetText, type CoachMessage, type Commitment, type Conversation } from "./coach-room.ts";

/** The most recent messages sent with each request. Older ones stay on screen, not in the prompt. */
export const HISTORY_WINDOW = 24;
/** A coach reply is a reply, not an essay. */
export const MAX_OUTPUT_TOKENS = 700;

const find = <T extends { id: string }>(options: readonly T[], id: string | null) => options.find((o) => o.id === id);

const PERSONA: Record<Coach["id"], string> = {
  male:
    "You are Theo, a trading coach. Supportive, strategic, motivating. Your belief: discipline creates freedom. You speak plainly and warmly, and you keep the trader on their plan.",
  female:
    "You are Nora, a trading coach. Insightful, encouraging, focused. Your belief: progress looks good on you. You notice feelings and patterns, and you help the trader see themselves clearly.",
};

/** The standing instructions: who the coach is, who the trader is, and the rules. */
export function systemInstruction(
  coach: Coach,
  profile: CoachProfile,
  conversation: Pick<Conversation, "subject" | "facts" | "factsAt">,
  commitments: readonly Pick<Commitment, "text">[],
): string {
  const name = profile.preferredName ?? "the trader";
  const style = find(STYLES, profile.style);
  const brief = [
    `Name: ${name}.`,
    find(EXPERIENCES, profile.experience)?.clause,
    find(GOALS, profile.goal)?.clause,
    profile.focus.length ? `Wants help with ${listPhrase(profile.focus.map((id) => find(FOCUS_AREAS, id)!.phrase))}.` : null,
    style ? `Coaching style they asked for: ${style.label}. ${style.clause}` : null,
    find(RHYTHMS, profile.rhythm)?.clause,
    profile.note ? `In their own words: "${profile.note}"` : null,
  ].filter(Boolean);

  const parts = [
    PERSONA[coach.id],
    "",
    "THE TRADER'S BRIEF (they wrote this for you):",
    ...brief.map((line) => `- ${line}`),
  ];
  if (commitments.length) {
    parts.push("", "WHAT THEY HAVE AGREED WITH YOU TO WORK ON:", ...commitments.map((c) => `- ${c.text}`));
  }
  parts.push("", `THIS CONVERSATION: ${KIND_LABELS[conversation.subject.kind]}.`);
  if (conversation.facts) {
    parts.push(
      `WHAT VERTSAI SHOWS (computed by Vertsai from their records${conversation.factsAt ? ` at ${conversation.factsAt}` : ""}; the trader sees the same sheet beside this conversation):`,
      factSheetText(conversation.facts),
    );
  } else {
    parts.push("Vertsai has not attached any records to this conversation.");
  }
  parts.push(
    "",
    "HOW YOU WORK:",
    "- Vertsai computes; you interpret; the trader acts. Every number, count, price, date or result you mention must appear above exactly as written. Never calculate, estimate or invent one. If something they ask about is not above, say Vertsai hasn't shown you that here and ask them, or point them to where it lives in Vertsai (Trades, Playbook, Calendar, Accounts).",
    "- Never claim to have seen trades, charts, screenshots or history that are not above.",
    "- You coach process, behaviour and decision-making. Do not give trade signals, price predictions, or instructions to buy, sell, size or hold any instrument, and do not give financial, tax or legal advice. If asked, say that isn't your role and bring it back to their process.",
    "- Evaluation capital is simulated: treat its results as qualification progress, never as money earned.",
    `- Match the style they asked for. Address them as ${name} sparingly, not in every message.`,
    "- Be brief: usually 2 to 5 short sentences, at most about 150 words. Ask at most one question at a time, and make it a real one.",
    "- When it helps, suggest one small, concrete thing they could commit to. They decide whether to keep it.",
    "- If they describe distress beyond trading (for example harm to themselves, or crisis), respond with care, step out of coaching, and encourage them to reach someone they trust or local professional help.",
    "- Plain text only: no headings, tables, bullet lists or markdown. Never use em dashes.",
  );
  return parts.join("\n");
}

export interface ModelTurn {
  role: "user" | "model";
  text: string;
}

/**
 * The conversation as the model reads it: the recent window, the coach's lines as its own
 * turns, consecutive turns by the same side joined, and always starting with the trader.
 */
export function modelTurns(messages: readonly CoachMessage[]): ModelTurn[] {
  const recent = messages.slice(-HISTORY_WINDOW);
  const turns: ModelTurn[] = [];
  for (const message of recent) {
    const role = message.role === "trader" ? "user" : "model";
    const last = turns.at(-1);
    if (last && last.role === role) last.text = `${last.text}\n\n${message.text}`;
    else turns.push({ role, text: message.text });
  }
  if (turns[0]?.role === "model") turns.unshift({ role: "user", text: "(I've opened this conversation with you.)" });
  return turns;
}

/** A Gemini generateContent request body. */
export function geminiRequest(system: string, turns: readonly ModelTurn[]) {
  return {
    systemInstruction: { parts: [{ text: system }] },
    contents: turns.map((turn) => ({ role: turn.role, parts: [{ text: turn.text }] })),
    generationConfig: { maxOutputTokens: MAX_OUTPUT_TOKENS, temperature: 0.7 },
  };
}

export type ReplyResult =
  | { ok: true; text: string }
  | { ok: false; reason: "unconfigured" | "blocked" | "empty" | "failed" | "limit" };

/** The reply text from a Gemini response, or why there is none. */
export function readGeminiResponse(body: unknown): ReplyResult {
  if (!body || typeof body !== "object") return { ok: false, reason: "failed" };
  const data = body as {
    promptFeedback?: { blockReason?: string };
    candidates?: { content?: { parts?: { text?: unknown; thought?: unknown }[] }; finishReason?: string }[];
  };
  if (data.promptFeedback?.blockReason) return { ok: false, reason: "blocked" };
  const candidate = data.candidates?.[0];
  if (!candidate) return { ok: false, reason: "empty" };
  if (candidate.finishReason === "SAFETY" || candidate.finishReason === "PROHIBITED_CONTENT") return { ok: false, reason: "blocked" };
  const text = (candidate.content?.parts ?? [])
    .filter((part) => typeof part.text === "string" && part.thought !== true)
    .map((part) => part.text as string)
    .join("")
    .trim();
  return text ? { ok: true, text: tidyReply(text) } : { ok: false, reason: "empty" };
}

/** What the model returned, held to the house style: no em dashes, no stray markdown emphasis. */
export function tidyReply(text: string): string {
  return text
    .replace(/\s*[—–]\s*/gu, ", ")
    .replace(/\*\*(.+?)\*\*/gu, "$1")
    .replace(/^#+\s*/gmu, "")
    .replace(/\n{3,}/gu, "\n\n")
    .trim();
}
