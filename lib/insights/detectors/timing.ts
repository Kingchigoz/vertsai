/**
 * Time and day patterns: the weekday a trade was taken (its own account's trading day) and the
 * hour it was opened (on its account's own clock). Each bucket is measured against every other
 * trade, with the test corrected for how many buckets were looked at.
 */

import { DIRECTIVE } from "../directive.ts";
import { financialDetector, WEEKDAYS, comparisonCandidate, weekdayIndex, type Detected, type Detector } from "./shared.ts";

export const weekdayPattern: Detector = financialDetector({
  id: "timing.weekday",
  family: "timing",
  applicable: (ctx) => (new Set(ctx.trades.map((t) => weekdayIndex(t.openTradingDay))).size >= 2 ? null : "all trades fall on one weekday"),
  detect(ctx) {
    const buckets = new Map<number, typeof ctx.trades>();
    for (const t of ctx.trades) {
      const day = weekdayIndex(t.openTradingDay);
      buckets.set(day, [...(buckets.get(day) ?? []), t]);
    }
    const eligible = [...buckets.entries()].filter(([, list]) => list.length >= DIRECTIVE.minSubjectTrades);
    const found: Detected[] = [];
    for (const [day, subject] of eligible) {
      const name = `${WEEKDAYS[day]}s`;
      const candidate = comparisonCandidate({
        ctx,
        detector: this.id,
        family: this.family,
        subjectKey: String(day),
        horizon: "history",
        subject,
        rest: ctx.trades.filter((t) => weekdayIndex(t.openTradingDay) !== day),
        tests: eligible.length,
        subjectLabel: name,
        restLabel: "Other days",
        subjectPhrase: `On ${name}`,
        restPhrase: "On your other days",
        title: (p) => (p === "strength" ? `${name} are your strongest day` : `${name} are your weakest day`),
        why: (p) =>
          p === "strength"
            ? "Knowing when you trade best tells you which sessions deserve your full attention."
            : `Looking at what is different about how you trade on ${name} could be worth more than finding a new setup.`,
        focus: `Trading on ${name}`,
      });
      if (candidate) found.push(candidate);
    }
    return found;
  },
});

const hourLabel = (hour: number) => `${String(hour).padStart(2, "0")}:00`;

export const hourPattern: Detector = financialDetector({
  id: "timing.hour",
  family: "timing",
  applicable: (ctx) => (new Set(ctx.trades.map((t) => t.openHour)).size >= 2 ? null : "all trades open in the same hour"),
  detect(ctx) {
    const buckets = new Map<number, typeof ctx.trades>();
    for (const t of ctx.trades) buckets.set(t.openHour, [...(buckets.get(t.openHour) ?? []), t]);
    const eligible = [...buckets.entries()].filter(([, list]) => list.length >= DIRECTIVE.minSubjectTrades);
    const found: Detected[] = [];
    for (const [hour, subject] of eligible) {
      const span = `${hourLabel(hour)} to ${hourLabel((hour + 1) % 24)}`;
      const candidate = comparisonCandidate({
        ctx,
        detector: this.id,
        family: this.family,
        subjectKey: String(hour),
        horizon: "history",
        subject,
        rest: ctx.trades.filter((t) => t.openHour !== hour),
        tests: eligible.length,
        subjectLabel: `Opened ${span}`,
        restLabel: "Other hours",
        subjectPhrase: `On trades opened from ${span}`,
        restPhrase: "At other times",
        title: (p) => (p === "strength" ? `${span} is your best hour` : `${span} is your hardest hour`),
        why: (p) =>
          p === "strength"
            ? "This hour has clearly outperformed the rest of your day. It is worth knowing where your best trading happens."
            : "This hour has clearly lagged the rest of your day. It may be worth checking whether trades in this window meet the same standard as your others.",
        focus: `Trades opened ${span}`,
      });
      if (candidate) found.push(candidate);
    }
    return found;
  },
});
