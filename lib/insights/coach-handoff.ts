import "server-only";

import { listAccounts } from "@/lib/firestore/accounts";
import { insightIdFromRef } from "@/lib/insights/handoff-ref";
import { insightsDoc } from "@/lib/insights/store";
import { readStoredInsights } from "@/lib/insights/stored";
import { FAMILY_LABELS } from "@/lib/insights/types";
import { dayLabel } from "@/lib/insights/detectors/shared";
import { insightsView, shortDate } from "@/lib/insights/view";

/**
 * One Insight, described for Coach: what Vertsai found, with the evidence it found it on.
 *
 * Read from the trader's own stored report (lib/insights/store), never recomputed and never
 * re-worded: Coach is given exactly what Insights showed, as deterministic figures and Vertsai's
 * own sentences. The model's "why it matters" wording is deliberately not included; Vertsai's
 * deterministic one is. Bounded by construction: one finding, its facts and at most five days.
 *
 * Shaped as a neutral description (lib/firestore/coach-handoff HandoffContext), so Insights
 * knows nothing about Coach's fact sheets and Coach knows nothing about detectors.
 */

export interface InsightHandoff {
  title: string;
  headline: string;
  sections: { title: string; rows: { label: string; value: string; computed: boolean }[] }[];
  gaps: string[];
  /** The one account the Insight was found in, or null when it is about more than one. */
  accountId: string | null;
}

const SCOPE = /^(all|account-[A-Za-z0-9_-]{1,64})$/u;

export async function insightHandoff(uid: string, scopeKey: string, ref: string): Promise<InsightHandoff | null> {
  const id = insightIdFromRef(ref);
  if (!id || !SCOPE.test(scopeKey)) return null;
  const scope = scopeKey === "all" ? ({ kind: "all" } as const) : ({ kind: "account", accountId: scopeKey.slice("account-".length) } as const);
  const stored = readStoredInsights((await insightsDoc(uid, scope).get()).data());
  const insight = stored?.report.insights.find((i) => i.id === id);
  if (!stored || !insight) return null;
  const strength = insight.confidence === "strong" ? "Strong" : "Moderate";
  /* Named as the trader named them: an id means nothing to them, and "one account" would not say which. */
  const names = Object.fromEntries((await listAccounts(uid)).map((a) => [a.id, a.name]));
  /*
   * Where it was found decides what Coach is about: one account's finding (in that account's view,
   * or one account's finding shown in All accounts) is about that account; anything else spans them.
   */
  const origin = insight.origin ?? (scope.kind === "account" ? { kind: "account" as const, accountId: scope.accountId } : { kind: "trader" as const });
  const where =
    origin.kind === "account"
      ? (names[origin.accountId] ?? "One account")
      : origin.kind === "accounts"
        ? `Seen separately in ${origin.accountIds.length} of ${origin.of} accounts: ${origin.accountIds.map((id) => names[id] ?? "one account").join(", ")}`
        : "Across all of the trader's accounts";
  /* A pattern in several accounts: each account's own figures, exactly as Insights shows them. */
  const shown = insightsView({ ...stored.report, insights: [insight] }, {}, names, false).lead;
  const perAccount = shown?.accounts ?? [];
  const sample =
    perAccount.length
      ? `${strength} evidence in each account, ${insight.sample.trades} trades against ${insight.sample.baselineTrades} in all`
      : insight.statistics.p === null
        ? `${strength} evidence, counted over ${insight.sample.days} days`
        : `${strength} evidence, ${insight.sample.trades} trades against ${insight.sample.baselineTrades}`;
  return {
    title: insight.title,
    headline: `Insight: ${insight.title}`,
    sections: [
      {
        title: "What Vertsai found",
        rows: [
          { label: "Finding", value: insight.observation, computed: true },
          { label: "Kind", value: `${insight.polarity === "strength" ? "A strength" : "Worth a look"} (${FAMILY_LABELS[insight.family]})`, computed: false },
          ...(insight.comparison ? [{ label: "Compared with", value: insight.comparison.label, computed: false }] : []),
          { label: "Evidence", value: sample, computed: true },
          { label: "Period", value: `${shortDate(insight.dateScope.from)} to ${shortDate(insight.dateScope.to)}`, computed: true },
          { label: "Scope", value: where, computed: false },
        ],
      },
      { title: "Vertsai's figures", rows: insight.evidence.facts.map((f) => ({ label: f.label, value: f.value, computed: true })) },
      ...(perAccount.length
        ? [
            {
              title: "In each account, measured on its own",
              rows: perAccount.map((a) => ({ label: a.name, value: `${a.subject} against ${a.baseline} (${insight.comparison?.label.toLowerCase() ?? "the rest"}), ${a.trades}`, computed: true })),
            },
          ]
        : []),
      { title: "Why Vertsai flagged it", rows: [{ label: "Vertsai's note", value: insight.whyItMatters, computed: false }] },
      ...(insight.references.days.length
        ? [
            {
              title: "Days in this finding",
              rows: [{ label: "Most recent days", value: insight.references.days.map((d) => (origin.kind === "account" ? dayLabel(d.tradingDay) : `${dayLabel(d.tradingDay)} (${names[d.accountId] ?? "one account"})`)).join(", "), computed: false }],
            },
          ]
        : []),
    ],
    gaps: stored.report.coverage.truncated ? [`Insights read only the latest ${stored.report.coverage.trades} closed trades.`] : [],
    accountId: origin.kind === "account" ? origin.accountId : null,
  };
}
