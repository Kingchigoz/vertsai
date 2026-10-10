/**
 * Instruments and direction: which symbols the trader trades well and which they do not, and
 * whether their longs and shorts differ. A symbol is only examined with enough trades on it, and
 * the test is corrected for how many were.
 */

import { DIRECTIVE } from "../directive.ts";
import { financialDetector, comparisonCandidate, type Detected, type Detector } from "./shared.ts";

export const symbolEdge: Detector = financialDetector({
  id: "instrument.symbol",
  family: "instrument",
  applicable: (ctx) => (new Set(ctx.trades.map((t) => t.symbol)).size >= 2 ? null : "only one symbol traded"),
  detect(ctx) {
    const bySymbol = new Map<string, typeof ctx.trades>();
    for (const t of ctx.trades) bySymbol.set(t.symbol, [...(bySymbol.get(t.symbol) ?? []), t]);
    const eligible = [...bySymbol.entries()].filter(([, list]) => list.length >= DIRECTIVE.minSubjectTrades);
    const found: Detected[] = [];
    for (const [symbol, subject] of eligible) {
      const candidate = comparisonCandidate({
        ctx,
        detector: this.id,
        family: this.family,
        subjectKey: symbol,
        horizon: "history",
        subject,
        rest: ctx.trades.filter((t) => t.symbol !== symbol),
        tests: eligible.length,
        subjectLabel: symbol,
        restLabel: "Other symbols",
        subjectPhrase: `On ${symbol}`,
        restPhrase: "On your other symbols",
        title: (p) => (p === "strength" ? `${symbol} is where you trade best` : `${symbol} is your hardest market`),
        why: (p) =>
          p === "strength"
            ? `${symbol} has clearly outperformed the rest of what you trade. Knowing where you read the market well is worth something.`
            : `${symbol} has clearly lagged the rest of what you trade. It may be worth looking at whether it suits the way you trade.`,
        focus: `Trading ${symbol}`,
      });
      if (candidate) found.push(candidate);
    }
    return found;
  },
});

export const directionEdge: Detector = financialDetector({
  id: "instrument.direction",
  family: "instrument",
  applicable(ctx) {
    const longs = ctx.trades.filter((t) => t.direction === "long").length;
    const shorts = ctx.trades.length - longs;
    return Math.min(longs, shorts) >= DIRECTIVE.minSubjectTrades ? null : `fewer than ${DIRECTIVE.minSubjectTrades} trades in one direction`;
  },
  detect(ctx) {
    const longs = ctx.trades.filter((t) => t.direction === "long");
    const shorts = ctx.trades.filter((t) => t.direction === "short");
    /* Reported from the longs' side; the title names whichever side is ahead. */
    const found = comparisonCandidate({
      ctx,
      detector: this.id,
      family: this.family,
      subjectKey: "long",
      horizon: "history",
      subject: longs,
      rest: shorts,
      tests: 1,
      subjectLabel: "Longs",
      restLabel: "Shorts",
      subjectPhrase: "On your longs",
      restPhrase: "On your shorts",
      title: (p) => (p === "strength" ? "Your longs are clearly ahead of your shorts" : "Your shorts are clearly ahead of your longs"),
      why: () => "One direction has done clearly better than the other. Knowing which side you read better tells you where your edge actually is.",
      focus: "Long versus short trades",
    });
    return found ? [found] : [];
  },
});
