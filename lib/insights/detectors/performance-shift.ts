/**
 * Performance shifts: is the trader's recent trading different from how they traded before?
 *
 * Windows are counted in trades, not calendar days, so a trader who takes three trades a week and
 * one who takes thirty a day are both compared fairly: the most recent quarter of the history
 * (12 to 30 trades) against up to three times as many before it. Anchored at the latest trade,
 * never the clock, so the same records always give the same answer.
 */

import { financialDetector, comparisonCandidate, dateScopeOf, type Detector } from "./shared.ts";

const RECENT_MIN = 12;
const RECENT_MAX = 30;

function windows(count: number): { recent: number; baseline: number } {
  const recent = Math.min(RECENT_MAX, Math.max(RECENT_MIN, Math.floor(count / 4)));
  return { recent, baseline: Math.min(recent * 3, count - recent) };
}

export const recentShift: Detector = financialDetector({
  id: "shift.recent",
  family: "performance-shift",
  applicable: (ctx) => (ctx.trades.length >= RECENT_MIN + 15 ? null : `needs at least ${RECENT_MIN + 15} closed trades`),
  detect(ctx) {
    const { recent, baseline } = windows(ctx.trades.length);
    const subject = ctx.trades.slice(-recent);
    const rest = ctx.trades.slice(-(recent + baseline), -recent);
    if (rest.length < 15) return [];
    const restDates = dateScopeOf(rest);
    /* The curve the finding bends on: every trade in both windows, accumulated in order. */
    let running = 0;
    const points = [...rest, ...subject].map((t) => (running += ctx.money ? t.netPnlMinor : Math.sign(t.netPnlMinor)));
    const found = comparisonCandidate({
      ctx,
      detector: this.id,
      family: this.family,
      subjectKey: "latest",
      horizon: "recent",
      subject,
      rest,
      tests: 1,
      subjectLabel: `Last ${subject.length} trades`,
      restLabel: `${rest.length} trades before`,
      subjectPhrase: `In your last ${subject.length} trades`,
      restPhrase: `In the ${rest.length} before them`,
      title: (p) => (p === "strength" ? "Your recent trading is stronger than before" : "Your recent results have slipped"),
      why: (p) =>
        p === "strength"
          ? "Something in how you have been trading lately is working better than before. Worth noticing what you are doing differently, so you can keep doing it."
          : "Your recent trades are not matching how you traded before. Catching a dip early, while it is still small, is easier than after it has grown.",
      focus: "Recent results",
      comparisonDates: restDates,
      visual: { kind: "curve", points, split: rest.length, unit: ctx.money ? "money" : "count" },
    });
    return found ? [found] : [];
  },
});
