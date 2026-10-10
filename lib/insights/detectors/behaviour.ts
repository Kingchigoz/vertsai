/**
 * Behaviour and sequencing: what happens to a trader's results depending on what came just
 * before. Two questions, both answerable from the order of trades alone: the trade taken right
 * after a loss, and the trades taken after the third of a session. Vertsai reports what happened
 * together; it never says why.
 */

import { DIRECTIVE } from "../directive.ts";
import { financialDetector, comparisonCandidate, sessions, type Detector } from "./shared.ts";

const QUICK_MS = 10 * 60_000;

export const afterLoss: Detector = financialDetector({
  id: "behaviour.after-loss",
  family: "behaviour",
  applicable: (ctx) => (sessions(ctx.trades).some((s) => s.length > 1) ? null : "no session has more than one trade"),
  detect(ctx) {
    const subject: typeof ctx.trades = [];
    let quick = 0;
    for (const session of sessions(ctx.trades)) {
      for (let i = 1; i < session.length; i += 1) {
        const before = session[i - 1]!;
        const trade = session[i]!;
        /* Only a loss that had closed before this trade opened can have come "before" it. */
        if (before.netPnlMinor < 0 && before.closedAt <= trade.openedAt) {
          subject.push(trade);
          if (Date.parse(trade.openedAt) - Date.parse(before.closedAt) <= QUICK_MS) quick += 1;
        }
      }
    }
    const ids = new Set(subject.map((t) => t.id));
    const found = comparisonCandidate({
      ctx,
      detector: this.id,
      family: this.family,
      subjectKey: "next-trade",
      horizon: "history",
      subject,
      rest: ctx.trades.filter((t) => !ids.has(t.id)),
      tests: 1,
      subjectLabel: "Trade after a loss",
      restLabel: "Other trades",
      subjectPhrase: "On the trade right after a loss",
      restPhrase: "On your other trades",
      title: (p) => (p === "strength" ? "You trade well right after a loss" : "The trade after a loss is where results slip"),
      why: (p) =>
        p === "strength"
          ? "Straight after a loss, you have held your standard. That steadiness is worth keeping."
          : "Straight after a loss, results have been clearly worse than usual. The next trade after a loss deserves the same standard as the first one of the day.",
      focus: "The trade after a loss",
      extraFacts: subject.length ? [{ label: "Opened within 10 minutes of the loss", value: `${quick} of ${subject.length}` }] : [],
    });
    return found ? [found] : [];
  },
});

const DEPTH = 3;

export const sessionDepth: Detector = financialDetector({
  id: "behaviour.session-depth",
  family: "behaviour",
  applicable: (ctx) =>
    sessions(ctx.trades).reduce((n, s) => n + Math.max(0, s.length - DEPTH), 0) >= DIRECTIVE.minSubjectTrades
      ? null
      : `fewer than ${DIRECTIVE.minSubjectTrades} trades came after the ${DEPTH}rd of a session`,
  detect(ctx) {
    const late: typeof ctx.trades = [];
    const early: typeof ctx.trades = [];
    for (const session of sessions(ctx.trades)) session.forEach((t, i) => (i >= DEPTH ? late : early).push(t));
    const deep = sessions(ctx.trades).filter((s) => s.length > DEPTH).length;
    const found = comparisonCandidate({
      ctx,
      detector: this.id,
      family: this.family,
      subjectKey: String(DEPTH),
      horizon: "history",
      subject: late,
      rest: early,
      tests: 1,
      subjectLabel: "4th trade onward",
      restLabel: "First 3 trades",
      subjectPhrase: "After your third trade of a session",
      restPhrase: "On your first three",
      title: (p) => (p === "strength" ? "You get sharper as a session goes on" : "Results fade after your third trade of the day"),
      why: (p) =>
        p === "strength"
          ? "Your results have improved as sessions go on. Your best trading may come once you have settled in."
          : "Results have dropped once a session goes past three trades. Where you stop each day may matter as much as where you start.",
      focus: "Trades after the third of a session",
      extraFacts: [{ label: "Sessions with more than 3 trades", value: String(deep) }],
    });
    return found ? [found] : [];
  },
});
