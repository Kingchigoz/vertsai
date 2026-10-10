/**
 * Consistency, streaks and recovery: how the trader's days hang together. Three questions:
 *
 *   loss concentration  do a couple of days carry most of what was lost?
 *   green run           is the trader on their longest run of green days right now?
 *   day after red       how do they trade on the day after a red day?
 *
 * The first two add days' results together, so they need a scope whose money can be combined
 * (one capital kind, one currency). The third compares trades, each within its own account's
 * days, so it runs anywhere.
 */

import { DIRECTIVE } from "../directive.ts";
import type { KnownInsightTrade as InsightTrade } from "../dataset.ts";
import { financialDetector, NEEDS_MONEY, amount, comparisonCandidate, dayLabel, plural, type DetectorContext, type Detected, type Detector } from "./shared.ts";

/** Each trading day's combined result, oldest first. Only called with a money basis. */
function dayResults(trades: readonly InsightTrade[]): { day: string; net: number; trades: InsightTrade[] }[] {
  const map = new Map<string, InsightTrade[]>();
  for (const t of trades) map.set(t.tradingDay, [...(map.get(t.tradingDay) ?? []), t]);
  return [...map.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([day, list]) => ({ day, net: list.reduce((s, t) => s + t.netPnlMinor, 0), trades: list }));
}

export const lossConcentration: Detector = financialDetector({
  id: "consistency.loss-concentration",
  family: "consistency",
  applicable(ctx) {
    if (!ctx.money) return NEEDS_MONEY;
    const losing = dayResults(ctx.trades).filter((d) => d.net < 0).length;
    return losing >= DIRECTIVE.minLosingDays ? null : `fewer than ${DIRECTIVE.minLosingDays} losing days`;
  },
  detect(ctx: DetectorContext): Detected[] {
    const basis = ctx.money!;
    const losing = dayResults(ctx.trades).filter((d) => d.net < 0).sort((a, b) => a.net - b.net || a.day.localeCompare(b.day));
    if (losing.length < DIRECTIVE.minLosingDays) return [];
    const total = losing.reduce((s, d) => s + d.net, 0);
    const [first, second] = losing as [(typeof losing)[0], (typeof losing)[0]];
    const share = (first.net + second.net) / total;
    const even = 2 / losing.length;
    const typical = losing[Math.floor(losing.length / 2)]!.net;
    const pct = `${Math.round(share * 100)}%`;
    const worst = [...first.trades, ...second.trades];
    return [
      {
        candidate: {
          key: `${this.id}:worst-two:opportunity`,
          family: this.family,
          detector: this.id,
          polarity: "opportunity",
          horizon: "history",
          title: "Two days carry most of your losses",
          observation: `${dayLabel(first.day)} (${amount(first.net, basis)}) and ${dayLabel(second.day)} (${amount(second.net, basis)}) account for ${pct} of everything lost on your ${losing.length} losing days. A typical losing day was ${amount(typical, basis)}.`,
          whyItMatters: "Your results are being shaped less by ordinary days than by a couple of large ones. Keeping a bad day close to your typical losing day protects everything the good days build.",
          evidence: {
            subject: { label: "Two largest losing days", trades: worst.length, wins: worst.filter((t) => t.netPnlMinor > 0).length, losses: worst.filter((t) => t.netPnlMinor < 0).length, winRate: null, netMinor: first.net + second.net, avgMinor: null },
            baseline: null,
            facts: [
              { label: dayLabel(first.day), value: amount(first.net, basis) },
              { label: dayLabel(second.day), value: amount(second.net, basis) },
              { label: "Losing days", value: String(losing.length) },
              { label: "Lost on all losing days", value: amount(total, basis) },
              { label: "Share on the two largest", value: pct },
              { label: "Typical losing day", value: amount(typical, basis) },
            ],
          },
          sample: { trades: 0, baselineTrades: 0, days: losing.length },
          comparison: { label: "All losing days", dates: null },
          statistics: { metric: "loss-share", effect: share, p: null, tests: 1, robust: true },
          effectScore: Math.max(0, (share - even) / (1 - even)),
          dateScope: { from: losing.reduce((m, d) => (d.day < m ? d.day : m), losing[0]!.day), to: losing.reduce((m, d) => (d.day > m ? d.day : m), losing[0]!.day) },
          references: { tradeIds: worst.slice(0, 12).map((t) => t.id), days: [...first.trades.slice(0, 1), ...second.trades.slice(0, 1)].map((t) => ({ accountId: t.accountId, tradingDay: t.tradingDay })) },
          focus: "Keeping losing days small",
          visual: { kind: "bars", bars: losing.slice(0, 12).map((d) => ({ day: d.day, minor: -d.net })), emphasised: 2 },
        },
        members: new Set(worst.map((t) => t.id)),
      },
    ];
  },
});

const MIN_DAYS_FOR_STREAKS = 15;

export const greenRun: Detector = financialDetector({
  id: "consistency.green-run",
  family: "consistency",
  applicable(ctx) {
    if (!ctx.money) return NEEDS_MONEY;
    return dayResults(ctx.trades).length >= MIN_DAYS_FOR_STREAKS ? null : `fewer than ${MIN_DAYS_FOR_STREAKS} trading days`;
  },
  detect(ctx: DetectorContext): Detected[] {
    const days = dayResults(ctx.trades);
    let current = 0;
    for (let i = days.length - 1; i >= 0 && days[i]!.net > 0; i -= 1) current += 1;
    if (current < DIRECTIVE.minStreakDays) return [];
    let longest = 0;
    let run = 0;
    for (const d of days.slice(0, days.length - current)) {
      run = d.net > 0 ? run + 1 : 0;
      longest = Math.max(longest, run);
    }
    if (current < longest) return [];
    const streak = days.slice(-current);
    const trades = streak.flatMap((d) => d.trades);
    const record = current > longest ? "your longest" : "level with your longest";
    return [
      {
        candidate: {
          key: `${this.id}:current:strength`,
          family: this.family,
          detector: this.id,
          polarity: "strength",
          horizon: "recent",
          title: current > longest ? "You are on your longest green run" : "You have matched your longest green run",
          observation: `Your last ${current} trading days, ${dayLabel(streak[0]!.day)} to ${dayLabel(streak.at(-1)!.day)}, all finished green: ${record} run in the ${days.length} days Vertsai looked at.`,
          whyItMatters: "A run like this comes from repeating the same good process day after day. Worth noticing what has been consistent, so it stays that way when a red day does come.",
          evidence: {
            subject: { label: "Current green run", trades: trades.length, wins: trades.filter((t) => t.netPnlMinor > 0).length, losses: trades.filter((t) => t.netPnlMinor < 0).length, winRate: null, netMinor: null, avgMinor: null },
            baseline: null,
            facts: [
              { label: "Green days in a row", value: String(current) },
              { label: "Longest run before this", value: plural(longest, "day") },
              { label: "Trading days looked at", value: String(days.length) },
            ],
          },
          sample: { trades: trades.length, baselineTrades: 0, days: current },
          comparison: { label: "Your earlier runs", dates: null },
          statistics: { metric: "streak", effect: current, p: null, tests: 1, robust: true },
          effectScore: Math.min(1, current / 8),
          dateScope: { from: streak[0]!.day, to: streak.at(-1)!.day },
          references: { tradeIds: trades.slice(-12).map((t) => t.id), days: streak.slice(-5).reverse().map((d) => ({ accountId: d.trades[0]!.accountId, tradingDay: d.day })) },
          focus: "Keeping the run's process",
          visual: { kind: "days", days: days.slice(-20).map((d) => ({ day: d.day, green: d.net > 0 })) },
        },
        members: new Set(trades.map((t) => t.id)),
      },
    ];
  },
});

export const dayAfterRed: Detector = financialDetector({
  id: "consistency.after-red-day",
  family: "consistency",
  applicable: (ctx) => (new Set(ctx.trades.map((t) => `${t.accountId}|${t.tradingDay}`)).size >= 10 ? null : "fewer than 10 trading days"),
  detect(ctx) {
    /* Per account: a red day is that account's own day, so its money is always one basis. */
    const subject: InsightTrade[] = [];
    const byAccount = new Map<string, InsightTrade[]>();
    for (const t of ctx.trades) byAccount.set(t.accountId, [...(byAccount.get(t.accountId) ?? []), t]);
    let redDays = 0;
    for (const trades of byAccount.values()) {
      const days = dayResults(trades);
      for (let i = 1; i < days.length; i += 1) {
        if (days[i - 1]!.net < 0) {
          redDays += 1;
          subject.push(...days[i]!.trades);
        }
      }
    }
    const ids = new Set(subject.map((t) => t.id));
    const found = comparisonCandidate({
      ctx,
      detector: this.id,
      family: this.family,
      subjectKey: "next-day",
      horizon: "history",
      subject,
      rest: ctx.trades.filter((t) => !ids.has(t.id)),
      tests: 1,
      subjectLabel: "Day after a red day",
      restLabel: "Other days",
      subjectPhrase: "On the day after a red day",
      restPhrase: "On your other days",
      title: (p) => (p === "strength" ? "You recover well after a red day" : "The day after a red day is harder for you"),
      why: (p) =>
        p === "strength"
          ? "After a red day, your next session has gone clearly better than usual. Resetting well after a loss is a real strength."
          : "After a red day, your next session has gone clearly worse than usual. How you start the day after a red one may deserve its own routine.",
      focus: "The day after a red day",
      extraFacts: [{ label: "Red days followed by another session", value: String(redDays) }],
    });
    return found ? [found] : [];
  },
});
