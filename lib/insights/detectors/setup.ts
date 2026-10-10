/**
 * Setup performance: which of the trader's own playbook setups are working, and which are not,
 * measured against every other trade they took. Only setups with enough linked trades are
 * examined, and the test is corrected for how many were.
 */

import { DIRECTIVE } from "../directive.ts";
import { financialDetector, comparisonCandidate, type Detected, type Detector } from "./shared.ts";

export const setupEdge: Detector = financialDetector({
  id: "setup.edge",
  family: "setup",
  applicable(ctx) {
    const linked = ctx.trades.filter((t) => t.setupId && ctx.setups[t.setupId]).length;
    return linked >= DIRECTIVE.minSubjectTrades ? null : `fewer than ${DIRECTIVE.minSubjectTrades} trades are linked to a setup`;
  },
  detect(ctx) {
    const bySetup = new Map<string, typeof ctx.trades>();
    for (const t of ctx.trades) {
      if (!t.setupId || !ctx.setups[t.setupId]) continue;
      bySetup.set(t.setupId, [...(bySetup.get(t.setupId) ?? []), t]);
    }
    const eligible = [...bySetup.entries()].filter(([, list]) => list.length >= DIRECTIVE.minSubjectTrades);
    const found: Detected[] = [];
    for (const [setupId, subject] of eligible) {
      const name = ctx.setups[setupId]!;
      const rest = ctx.trades.filter((t) => t.setupId !== setupId);
      const candidate = comparisonCandidate({
        ctx,
        detector: this.id,
        family: this.family,
        subjectKey: setupId,
        horizon: "history",
        subject,
        rest,
        tests: eligible.length,
        subjectLabel: name,
        restLabel: "Other trades",
        subjectPhrase: `With ${name}`,
        restPhrase: "Across your other trades",
        title: (p) => (p === "strength" ? `${name} is your strongest setup` : `${name} is underperforming`),
        why: (p) =>
          p === "strength"
            ? "This setup has done clearly better than the rest of your trading. That is an edge worth protecting: knowing exactly what it looks like helps you take it more consistently."
            : "This setup has done clearly worse than the rest of your trading. Reviewing how you define and take it may be worth more than adding anything new.",
        focus: name,
      });
      if (candidate) found.push(candidate);
    }
    return found;
  },
});
