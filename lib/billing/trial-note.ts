import { createHash } from "node:crypto";

import { SOON_AFTER_LOSS_MINUTES, readDayNote, type DayNotePrompt } from "../home/day-note.ts";

/*
 * The coach's note on the trial-ended screen (King, 2026-10-14): written ONCE by AI, the first
 * time a trader whose trial has ended sees that screen, from facts Vertsai counted from their own
 * trial week, then stored and never written again (lib/billing/trial-note-store,
 * app/app/trial-note-actions). No trades, no call.
 *
 * Vertsai computes, the coach interprets: the model is given counted facts and writes no figures
 * at all (the same reply checks as the Home day note, lib/home/day-note readDayNote). Every
 * number on that screen is drawn by Vertsai beside the note (the week, the findings).
 */

export const TRIAL_NOTE_PROMPT_VERSION = 1;
const DAY_MS = 86_400_000;
const WEEKDAY = new Intl.DateTimeFormat("en-GB", { weekday: "long", timeZone: "UTC" });

/** One closed or open trade of the trial week, with its own account's clock. */
export interface TrialTrade {
  id: string;
  accountId: string;
  status: string;
  openedAt: string;
  closedAt: string | null;
  /** Null when the result is not known yet: left out of every sum. */
  netPnlMinor: number | null;
  tradingDay: string;
  timezone: string;
}

export type Direction = "up" | "down" | "flat";

export interface TrialFacts {
  coach: { name: string; style: string | null };
  /** How the trader asked to be called, or null. */
  name: string | null;
  /** On how many of the seven days they traded. */
  tradingDays: number;
  trades: number;
  /** The week as a whole, in the trader's main currency. */
  week: Direction;
  /** Weekday names, only when the week had two or more traded days that differ. */
  best: string | null;
  hardest: string | null;
  /** Trades opened before noon (each account's own clock), and the rest. Null when none. */
  mornings: Direction | null;
  afternoons: Direction | null;
  /** Trades opened soon after a losing trade closed, and how they did together. */
  afterLoss: { trades: number; result: Direction } | null;
  wins: "more wins" | "more losses" | "even" | null;
  /** What Insights found (titles, most important first). */
  findings: string[];
}

const direction = (n: number): Direction => (n > 0 ? "up" : n < 0 ? "down" : "flat");

/** The trial's seven days as UTC day keys (YYYY-MM-DD), from the day the trial started. */
export function trialDays(trialStartMs: number): string[] {
  const first = Date.UTC(new Date(trialStartMs).getUTCFullYear(), new Date(trialStartMs).getUTCMonth(), new Date(trialStartMs).getUTCDate());
  return Array.from({ length: 7 }, (_, i) => new Date(first + i * DAY_MS).toISOString().slice(0, 10));
}

/** Each trial day's result in the main currency's minor units; null for a day without trades. */
export function weekResults(days: readonly string[], trades: readonly TrialTrade[]): (number | null)[] {
  return days.map((day) => {
    const on = trades.filter((t): t is TrialTrade & { netPnlMinor: number } => t.tradingDay === day && t.status === "closed" && t.netPnlMinor !== null);
    return on.length ? on.reduce((sum, t) => sum + t.netPnlMinor, 0) : null;
  });
}

export function trialFacts(input: {
  days: readonly string[];
  /** Trades in the main currency only, so their results can be added up. */
  trades: readonly TrialTrade[];
  coach: { name: string; style: string | null };
  name: string | null;
  findings: readonly string[];
}): TrialFacts {
  /* Closed trades with a known result: the only ones anything is added up from. */
  const closed = input.trades.filter((t): t is TrialTrade & { netPnlMinor: number } => t.status === "closed" && t.netPnlMinor !== null);
  const results = weekResults(input.days, input.trades);
  const traded = results.map((r, i) => ({ r, i })).filter((d): d is { r: number; i: number } => d.r !== null);
  const best = traded.length >= 2 ? traded.reduce((a, b) => (b.r > a.r ? b : a)) : null;
  const hardest = traded.length >= 2 ? traded.reduce((a, b) => (b.r < a.r ? b : a)) : null;
  const dayName = (i: number) => WEEKDAY.format(new Date(`${input.days[i]}T12:00:00Z`));

  const hour = (t: TrialTrade) => Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hour12: false, timeZone: t.timezone }).format(new Date(t.openedAt)));
  const morning = closed.filter((t) => hour(t) < 12);
  const afternoon = closed.filter((t) => hour(t) >= 12);

  /* Opened within SOON_AFTER_LOSS_MINUTES of a losing trade closing on the same account, as the day note counts it. */
  const losses = closed.filter((t) => t.netPnlMinor < 0 && t.closedAt).map((t) => ({ accountId: t.accountId, at: Date.parse(t.closedAt!) }));
  const soon = closed.filter((t) => {
    const opened = Date.parse(t.openedAt);
    return losses.some((l) => l.accountId === t.accountId && opened >= l.at && opened - l.at <= SOON_AFTER_LOSS_MINUTES * 60_000);
  });
  const won = closed.filter((t) => t.netPnlMinor > 0).length;
  const lost = closed.filter((t) => t.netPnlMinor < 0).length;
  const sum = (list: readonly (TrialTrade & { netPnlMinor: number })[]) => list.reduce((s, t) => s + t.netPnlMinor, 0);

  return {
    coach: input.coach,
    name: input.name,
    tradingDays: traded.length,
    trades: input.trades.length,
    week: direction(sum(closed)),
    best: best && hardest && best.i !== hardest.i ? dayName(best.i) : null,
    hardest: best && hardest && best.i !== hardest.i ? dayName(hardest.i) : null,
    mornings: morning.length ? direction(sum(morning)) : null,
    afternoons: afternoon.length ? direction(sum(afternoon)) : null,
    afterLoss: soon.length ? { trades: soon.length, result: direction(sum(soon)) } : null,
    wins: closed.length ? (won > lost ? "more wins" : lost > won ? "more losses" : "even") : null,
    findings: input.findings.slice(0, 3),
  };
}

/** What a note is written from; stored beside it so Codex can see which facts it came from. */
export function trialNoteVersion(facts: TrialFacts, model: string): string {
  return createHash("sha256").update(JSON.stringify([TRIAL_NOTE_PROMPT_VERSION, model, facts])).digest("hex").slice(0, 32);
}

const words = (d: Direction) => (d === "up" ? "made money" : d === "down" ? "lost money" : "came out about even");

export function buildTrialNotePrompt(facts: TrialFacts): DayNotePrompt {
  const system = [
    `You are ${facts.coach.name}, the trader's coach in Vertsai, an AI-powered trading performance and development platform. The trader's seven-day trial has just ended. You write them one short note looking back at their week, and name the one thing you would start working on with them next.`,
    "Vertsai worked out every fact below from the trader's own records. You only put them into words.",
    "Write no figures at all: never a number, time, price, amount, percentage or count. Say \"most of your trades\", \"your mornings\", \"on Monday\".",
    "Say what happened, never why. Do not describe the trader's emotions, psychology or state of mind, and do not label the trader.",
    "Do not sell. Never mention subscribing, the price, the trial, or what they will lose. No urgency.",
    "No trade signals, predictions, or instructions to buy, sell, size or hold anything. No financial advice.",
    facts.coach.style ? `How the trader asked to be spoken to: ${facts.coach.style}` : null,
    "Two or three plain sentences, at most 320 characters. Calm, warm, specific, no hype, no exclamation marks, no em dashes, no markdown, no greeting or sign-off.",
  ]
    .filter(Boolean)
    .join("\n");
  const user = [
    facts.name ? `The trader likes to be called ${facts.name}.` : null,
    `They traded on ${facts.tradingDays} of the seven days, ${facts.trades} trades in all.`,
    `The week as a whole ${words(facts.week)}.`,
    facts.best && facts.hardest ? `Their best day was ${facts.best}; their hardest was ${facts.hardest}.` : null,
    facts.mornings ? `Trades opened in the morning ${words(facts.mornings)}.` : null,
    facts.afternoons ? `Trades opened in the afternoon ${words(facts.afternoons)}.` : null,
    facts.afterLoss
      ? `${facts.afterLoss.trades === 1 ? "One trade was" : "Some trades were"} opened soon after a losing trade closed; together those ${words(facts.afterLoss.result)}.`
      : "No trade was opened soon after a losing one.",
    facts.wins ? `Across the week: ${facts.wins}.` : null,
    facts.findings.length ? `What Vertsai's Insights found in their trading: ${facts.findings.map((f) => `"${f}"`).join("; ")}.` : null,
    "",
    "Write the note now: plain text only.",
  ]
    .filter((l) => l !== null)
    .join("\n");
  return { system, user };
}

/** The note the model returned, kept only if every check passes (the day note's checks); otherwise null. */
export const readTrialNote = readDayNote;

/** The stored note: written once and never again; a failure is not retried on its own. */
export interface StoredTrialNote {
  version: string;
  status: "ready" | "pending" | "failed";
  text: string | null;
  model: string;
  at: string;
  leaseUntil?: string;
  attempt?: string;
}

export function readStoredTrialNote(data: unknown): StoredTrialNote | null {
  if (typeof data !== "object" || data === null) return null;
  const d = data as Record<string, unknown>;
  if (typeof d.version !== "string" || !["ready", "pending", "failed"].includes(String(d.status)) || typeof d.model !== "string" || typeof d.at !== "string") return null;
  if (d.text !== null && typeof d.text !== "string") return null;
  return {
    version: d.version,
    status: d.status as StoredTrialNote["status"],
    text: (d.text as string | null) ?? null,
    model: d.model,
    at: d.at,
    ...(typeof d.leaseUntil === "string" ? { leaseUntil: d.leaseUntil } : {}),
    ...(typeof d.attempt === "string" ? { attempt: d.attempt } : {}),
  };
}

/**
 * Whether this request may write the note, applied inside the reservation transaction so a
 * double mount, two tabs or a retry can never pay twice. Once per trader, whatever the facts:
 *   cached       already written
 *   in-progress  another request holds the lease
 *   failed       a generation failed or never settled: not retried on its own
 *   reserve      none of the above: this request may generate, once
 */
export type TrialNoteDecision = { kind: "cached"; text: string } | { kind: "in-progress" } | { kind: "failed" } | { kind: "reserve" };

export function decideTrialNote(stored: StoredTrialNote | null, now: Date): TrialNoteDecision {
  if (stored?.status === "ready" && stored.text) return { kind: "cached", text: stored.text };
  if (stored?.status === "pending") return stored.leaseUntil && Date.parse(stored.leaseUntil) > now.getTime() ? { kind: "in-progress" } : { kind: "failed" };
  if (stored) return { kind: "failed" };
  return { kind: "reserve" };
}
