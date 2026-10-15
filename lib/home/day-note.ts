/**
 * The coach's note on the trader's day, on Home (King, 2026-10-14; handoff 4ac).
 *
 * Vertsai computes, the coach interprets. The note is written from today's facts only, as Vertsai
 * already worked them out: each of today's trades on the account Home shows (when, what, which
 * side, whether it won or lost, its setup, the trader's own review answer, whether it opened soon
 * after a loss) and the trader's current Development focus. Never their history, never an amount:
 * the Today panel already shows every figure, and the model may not write one.
 *
 * Cost: one generation per account per trading day, written when the trader opens Home on a day
 * with trades, re-written only when that day's facts change (a trade added, edited or reviewed),
 * never on a refresh, never retried on its own after a failure, and capped per trader per day.
 *
 * Pure: the facts, the version, the prompt, the reply checks and the reservation rule are all
 * here and tested on their own (tests/day-note.test.ts); reading, storing and sending live in
 * lib/home/day-note-store.ts and app/app/(home)/day-note-actions.ts.
 */

import { createHash } from "node:crypto";

import { forbiddenWording, responseText } from "../insights/interpret.ts";

/** Bumped whenever the prompt changes what a note would say. */
export const DAY_NOTE_PROMPT_VERSION = 2;
/** Generations one trader may start in a UTC day, across accounts: against abuse, not normal use. */
export const DAY_NOTE_DAILY_LIMIT = 6;
export const DAY_NOTE_MIN = 40;
export const DAY_NOTE_MAX = 320;
export const DAY_NOTE_SENTENCES = 3;
/** Trades sent at most: a very busy day is described from its first ones, and says so. */
export const DAY_NOTE_TRADES_MAX = 25;
/** "Soon after a loss": opened within this many minutes of a losing trade closing. */
export const SOON_AFTER_LOSS_MINUTES = 10;

export type Outcome = "won" | "lost" | "flat" | "open" | "unknown";

export interface DayTrade {
  /** "09:51" in the account's own clock. */
  time: string;
  symbol: string;
  side: "Long" | "Short";
  outcome: Outcome;
  setup: string | null;
  /** The trader's own answer to "Did you follow your setup/plan?", or null when not reviewed. */
  followed: "yes" | "partly" | "no" | null;
  soonAfterLoss: boolean;
}

export interface DayFacts {
  coach: { name: string; style: string | null };
  /** How the trader asked to be called, or null. */
  name: string | null;
  trades: DayTrade[];
  /** Trades today beyond the ones sent. */
  more: number;
  /** Whether the day as a whole made money, lost it, or neither; unknown when a result is missing. */
  day: "up" | "down" | "flat" | "unknown";
  /** The current Development focus, as the trader would say it, or null. */
  focus: string | null;
}

/** The trade fields the facts are built from (a subset of lib/trading/trades Trade). */
export interface FactTrade {
  id: string;
  symbol: string;
  direction: "long" | "short";
  status: string;
  openedAt: string;
  closedAt: string | null;
  netPnlMinor: number | null;
  setup: { setupId: string } | null;
}

export function dayFacts(input: {
  trades: readonly FactTrade[];
  timezone: string;
  setupNames: ReadonlyMap<string, string>;
  reviews: ReadonlyMap<string, "yes" | "partly" | "no" | null>;
  coach: { name: string; style: string | null };
  name: string | null;
  focus: string | null;
}): DayFacts {
  const clock = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: input.timezone });
  const sorted = [...input.trades].sort((a, b) => a.openedAt.localeCompare(b.openedAt) || a.id.localeCompare(b.id));
  const outcomeOf = (t: FactTrade): Outcome =>
    t.status !== "closed" ? "open" : t.netPnlMinor === null ? "unknown" : t.netPnlMinor > 0 ? "won" : t.netPnlMinor < 0 ? "lost" : "flat";
  const losses = sorted.filter((t) => outcomeOf(t) === "lost" && t.closedAt).map((t) => Date.parse(t.closedAt!));
  const soon = (t: FactTrade) => {
    const opened = Date.parse(t.openedAt);
    return losses.some((closed) => opened >= closed && opened - closed <= SOON_AFTER_LOSS_MINUTES * 60_000);
  };
  const known = sorted.every((t) => t.netPnlMinor !== null);
  const net = sorted.reduce((s, t) => s + (t.netPnlMinor ?? 0), 0);
  return {
    coach: input.coach,
    name: input.name,
    trades: sorted.slice(0, DAY_NOTE_TRADES_MAX).map((t) => ({
      time: clock.format(new Date(t.openedAt)),
      symbol: t.symbol,
      side: t.direction === "long" ? "Long" : "Short",
      outcome: outcomeOf(t),
      setup: t.setup ? (input.setupNames.get(t.setup.setupId) ?? "a setup") : null,
      followed: input.reviews.get(t.id) ?? null,
      soonAfterLoss: soon(t),
    })),
    more: Math.max(0, sorted.length - DAY_NOTE_TRADES_MAX),
    day: !known ? "unknown" : net > 0 ? "up" : net < 0 ? "down" : "flat",
    focus: input.focus,
  };
}

/** What a note is written from: the same facts, prompt and model give the same version, so it is never written twice. */
export function dayNoteVersion(facts: DayFacts, model: string): string {
  return createHash("sha256").update(JSON.stringify([DAY_NOTE_PROMPT_VERSION, model, facts])).digest("hex").slice(0, 32);
}

export interface DayNotePrompt {
  system: string;
  user: string;
}

export function buildDayNotePrompt(facts: DayFacts): DayNotePrompt {
  const system = [
    `You are ${facts.coach.name}, the trader's coach in Vertsai, an AI-powered trading performance and development platform. You write one short note on the trader's trading day.`,
    "Vertsai worked out every fact below from the trader's own records. You only put them into words.",
    "Write no figures at all: never a number, time, price, amount, percentage or count. Refer to trades in words (\"your first trade\", \"the short in NQ\").",
    "Say what happened, never why. Do not describe the trader's emotions, psychology or state of mind, and do not label the trader.",
    "No trade signals, predictions, or instructions to buy, sell, size or hold anything. No financial advice.",
    "You may end with one short question the trader can think about, tied to what happened today or to their focus.",
    facts.coach.style ? `How the trader asked to be spoken to: ${facts.coach.style}` : null,
    `Two or three plain sentences, at most ${DAY_NOTE_MAX} characters. Calm, specific, no hype, no exclamation marks, no em dashes, no markdown, no greeting or sign-off.`,
  ]
    .filter(Boolean)
    .join("\n");
  const line = (t: DayTrade, i: number) =>
    [
      `Trade ${i + 1}: ${t.side} ${t.symbol}, ${t.outcome === "open" ? "still open" : t.outcome === "unknown" ? "result not known yet" : t.outcome}`,
      t.setup ? `setup "${t.setup}"` : "no setup",
      t.followed ? `the trader says they followed their ${t.setup ? "setup" : "plan"}: ${t.followed}` : "not reviewed yet",
      t.soonAfterLoss ? `opened soon after a losing trade` : null,
    ]
      .filter(Boolean)
      .join("; ");
  const user = [
    facts.name ? `The trader likes to be called ${facts.name}.` : null,
    `Today, in the order they were opened:`,
    ...facts.trades.map(line),
    facts.more ? `And more trades after these, not listed.` : null,
    `The day as a whole: ${facts.day === "up" ? "made money" : facts.day === "down" ? "lost money" : facts.day === "flat" ? "about even" : "not known yet"}.`,
    facts.focus ? `What the trader is working on in Development: "${facts.focus}"` : "The trader has no Development focus right now.",
    "",
    "Write the note now: plain text only.",
  ]
    .filter((l) => l !== null)
    .join("\n");
  return { system, user };
}

/** No prediction or labels on the trader: the note says what happened, not what the trader is. */
const NOTE_FORBIDDEN =
  /\b(will|going to|predict\w*|forecast\w*|must|mindset|nervous\w*|stress\w*|greedy|afraid|worr\w*|you(?:'re| are) (?:a|an|too|so|very|being)|profit\w*|loss of \$)\b/iu;

const tidy = (text: string) =>
  text
    .replace(/\s*[—–]\s*/gu, ", ")
    .replace(/[*#_`]/gu, "")
    .replace(/^["“]|["”]$/gu, "")
    .replace(/\s+/gu, " ")
    .trim();

/** The note the model returned, kept only if every check passes; otherwise null. Never throws. */
export function readDayNote(body: unknown): string | null {
  const raw = responseText(body);
  if (!raw) return null;
  const text = tidy(raw);
  if (text.length < DAY_NOTE_MIN || text.length > DAY_NOTE_MAX) return null;
  if (/\d/u.test(text) || /[$€£¥%!]/u.test(text) || /https?:|www\./iu.test(text)) return null;
  if ((text.match(/[.?](?:\s|$)/gu) ?? []).length > DAY_NOTE_SENTENCES) return null;
  if (forbiddenWording(text) || NOTE_FORBIDDEN.test(text)) return null;
  return text;
}

/* ─────────────────────────────────────────────────────────────── reserving ───── */

export interface StoredDayNote {
  version: string;
  status: "ready" | "pending" | "failed";
  text: string | null;
  model: string;
  at: string;
  leaseUntil?: string;
  attempt?: string;
}

export function readStoredDayNote(data: unknown): StoredDayNote | null {
  if (typeof data !== "object" || data === null) return null;
  const d = data as Record<string, unknown>;
  if (typeof d.version !== "string" || !["ready", "pending", "failed"].includes(String(d.status)) || typeof d.model !== "string" || typeof d.at !== "string") return null;
  if (d.text !== null && typeof d.text !== "string") return null;
  return {
    version: d.version,
    status: d.status as StoredDayNote["status"],
    text: (d.text as string | null) ?? null,
    model: d.model,
    at: d.at,
    ...(typeof d.leaseUntil === "string" ? { leaseUntil: d.leaseUntil } : {}),
    ...(typeof d.attempt === "string" ? { attempt: d.attempt } : {}),
  };
}

/**
 * Whether a request may start a generation, applied inside the reservation transaction so two
 * tabs, a double mount or a retry can never pay for the same note twice.
 *
 *   cached       already written for these exact facts
 *   in-progress  another request holds the lease
 *   failed       a generation for these facts failed or never settled: not retried on its own
 *   limit        the trader's daily allowance is spent
 *   reserve      none of the above: this request may generate, once
 */
export type DayNoteDecision = { kind: "cached"; text: string } | { kind: "in-progress" } | { kind: "failed" } | { kind: "limit" } | { kind: "reserve" };

export function decideDayNote(stored: StoredDayNote | null, version: string, usedToday: number, now: Date): DayNoteDecision {
  const current = stored?.version === version ? stored : null;
  if (current?.status === "ready" && current.text) return { kind: "cached", text: current.text };
  if (current?.status === "pending") return current.leaseUntil && Date.parse(current.leaseUntil) > now.getTime() ? { kind: "in-progress" } : { kind: "failed" };
  if (current) return { kind: "failed" };
  if (usedToday >= DAY_NOTE_DAILY_LIMIT) return { kind: "limit" };
  return { kind: "reserve" };
}
