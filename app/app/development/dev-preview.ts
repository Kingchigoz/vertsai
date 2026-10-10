/**
 * Development-only: every focus state, built in memory by the real engine, for checking the screen
 * in a browser without creating trades or writing anything. Served only when NODE_ENV is
 * "development" (the page checks); a production build never reaches this.
 *
 * Each state is a synthetic history run through the same orchestrator a real focus uses: the
 * figures on screen are computed, never typed in.
 */

import { DEVELOPMENT_ENGINE_VERSION } from "@/lib/development/directive";
import { situationsFor } from "@/lib/development/evaluators";
import { computeBaseline, evaluate } from "@/lib/development/orchestrator";
import { buildTrades, type DevAccount, type SourceTrade } from "@/lib/development/trades";
import type { Focus, FocusRule } from "@/lib/development/types";
import { computeTradingDay } from "@/lib/trading/trading-day";

export const PREVIEW_STATES = ["new", "building", "improving", "review", "steady", "below", "tracking", "paused", "changed", "sessions"] as const;
export type PreviewState = (typeof PREVIEW_STATES)[number];

const ACCOUNT: DevAccount = { id: "preview", timezone: "America/New_York", dayBoundaryMinutes: 0 };
export const PREVIEW_NAMES = { preview: "Preview account" };

function weekdays(start: string, count: number): string[] {
  const out: string[] = [];
  const d = new Date(`${start}T00:00:00Z`);
  while (out.length < count) {
    if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6) out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

let n = 0;
/** One session: trades every `gap` minutes from 10:00 New York, results from `nets`. */
function session(day: string, nets: number[], gap: number): SourceTrade[] {
  return nets.map((net, i) => {
    n += 1;
    const opened = new Date(`${day}T14:00:00Z`);
    opened.setUTCMinutes(opened.getUTCMinutes() + i * gap);
    const closed = new Date(opened.getTime() + 4 * 60_000);
    return {
      id: `p${n}`,
      accountId: ACCOUNT.id,
      currency: "USD",
      status: "closed",
      openedAt: opened.toISOString(),
      closedAt: closed.toISOString(),
      openTradingDay: computeTradingDay(opened, ACCOUNT.timezone),
      tradingDay: computeTradingDay(closed, ACCOUNT.timezone),
      netPnlMinor: net,
    };
  });
}

/** Days of two-trade sessions, a loss then a trade: `quick` decides whether the second came within the reset. */
const resetDays = (start: string, days: number, quickEvery: (i: number) => boolean) =>
  weekdays(start, days).flatMap((d, i) => session(d, [-4_000 - (i % 5) * 900, 2_500 + (i % 3) * 1_200], quickEvery(i) ? 6 : 25));

export function previewFocus(state: PreviewState, now = new Date("2026-10-08T20:00:00Z")): Focus {
  n = 0;
  const activatedAt = "2026-09-14T12:00:00.000Z";
  let rule: FocusRule = { family: "post-loss-reset", minutes: 10 };
  let before: SourceTrade[] = resetDays("2026-08-03", 30, (i) => i % 10 < 6);
  let after: SourceTrade[] = [];
  let pauses: Focus["pauses"] = [];
  let status: Focus["status"] = "active";
  let dismissed: number | null = null;

  switch (state) {
    case "new":
      break;
    case "building":
      after = resetDays("2026-09-15", 4, (i) => i === 2);
      break;
    case "improving":
      after = resetDays("2026-09-15", 12, (i) => i === 4);
      dismissed = 12;
      break;
    case "review":
      after = resetDays("2026-09-15", 17, (i) => i === 3);
      break;
    case "steady":
      after = resetDays("2026-09-15", 14, (i) => i % 10 < 6);
      break;
    case "below":
      before = resetDays("2026-08-03", 30, (i) => i % 10 < 2);
      after = resetDays("2026-09-15", 16, (i) => i % 10 < 7);
      break;
    case "tracking":
      before = resetDays("2026-09-01", 4, (i) => i % 2 === 0);
      after = resetDays("2026-09-15", 9, (i) => i % 4 === 0);
      break;
    case "paused":
      after = resetDays("2026-09-15", 8, (i) => i === 5);
      pauses = [{ from: "2026-10-01T12:00:00.000Z", to: null }];
      status = "paused";
      break;
    case "changed":
      after = resetDays("2026-09-15", 9, (i) => i === 1);
      break;
    case "sessions":
      rule = { family: "session-limit", maxTrades: 3 };
      before = weekdays("2026-08-03", 30).flatMap((d, i) => session(d, Array.from({ length: i % 3 === 0 ? 3 : 5 }, (_, k) => (k % 2 ? -1_500 : 2_000)), 30));
      after = weekdays("2026-09-15", 13).flatMap((d, i) => session(d, Array.from({ length: i === 6 ? 4 : 2 + (i % 2) }, (_, k) => (k % 2 ? -1_500 : 2_000)), 30));
      break;
  }

  const trades = buildTrades([...before, ...after], [ACCOUNT]);
  const accounts = new Map([[ACCOUNT.id, ACCOUNT]]);
  const atActivation = situationsFor(rule, { trades: trades.filter((t) => t.openedAt < activatedAt), accounts, now: new Date(activatedAt) });
  let baseline = computeBaseline(atActivation.situations, activatedAt, activatedAt);
  /* "Starting point changed": recorded from a history that later looked different. */
  if (state === "changed") baseline = { ...baseline, keys: baseline.keys.map((k, i) => (i < 12 ? { ...k, f: !k.f } : k)), followed: baseline.keys.filter((k, i) => (i < 12 ? !k.f : k.f)).length };
  if (baseline.situations) baseline = { ...baseline, rate: baseline.followed / baseline.situations };

  const focus: Focus = {
    id: `preview-${state}`,
    engine: DEVELOPMENT_ENGINE_VERSION,
    status,
    rule,
    scope: { kind: "account", accountIds: [ACCOUNT.id] },
    source:
      rule.family === "post-loss-reset"
        ? { kind: "insight", insightId: "behaviour.after-loss:next-trade:opportunity", scopeKey: "all", key: "behaviour.after-loss:next-trade:opportunity", detector: "behaviour.after-loss", title: "The trade after a loss is where results slip", observation: "On the trade right after a loss, you won 31% and averaged -$28.89 a trade. On your other trades, you won 58% and averaged +$13.06.", generatedAt: "2026-09-12T10:00:00.000Z" }
        : { kind: "manual" },
    createdAt: activatedAt,
    activatedAt,
    endedAt: null,
    pauses,
    baseline,
    evaluation: null,
    reviewDismissedAt: dismissed,
    revision: 0,
  };
  /* Two passes, so "what changed" has something to compare with: the evidence a few situations ago, then now. */
  const earlier = after.length > 4 ? buildTrades([...before, ...after.slice(0, after.length - 4)], [ACCOUNT]) : trades;
  const first = evaluate({ focus, ctx: { trades: earlier, accounts, now }, version: "preview-1", windowStart: {}, accountsMissing: [] });
  const evaluation = evaluate({ focus: { ...focus, evaluation: first }, ctx: { trades, accounts, now }, version: "preview-2", windowStart: {}, accountsMissing: [] });
  return { ...focus, evaluation };
}
