import "server-only";

import { insightIdFromRef, insightRef } from "@/lib/insights/handoff-ref";
import { insightsDoc } from "@/lib/insights/store";
import { readStoredInsights } from "@/lib/insights/stored";
import type { TradingAccount } from "@/lib/trading/accounts";
import { insightEligibility } from "@/lib/development/eligibility";
import { resolveScope } from "@/lib/development/scope";
import type { FocusRule, FocusScope, FocusSource } from "@/lib/development/types";
import { ruleCopy } from "@/lib/development/view";

/**
 * An Insight, handed to Development: read from the trader's own stored report, never recomputed
 * and never taken from the address. The address carries a reference only (the report's scope key
 * and the Insight's Coach-style ref, lib/insights/handoff-ref); Development resolves it beneath the
 * trader's uid, asks its own eligibility contract what the focus would be, and keeps the Insight's
 * words as they were published.
 *
 * Null for anything that does not resolve: a stale or unknown reference, an Insight that is no
 * longer published, one Development cannot follow, or accounts that are no longer the trader's.
 */

const SCOPE = /^(all|account-[A-Za-z0-9_-]{1,64})$/u;

export interface InsightProposalInput {
  rule: FocusRule;
  scope: FocusScope;
  source: Extract<FocusSource, { kind: "insight" }>;
}

export async function insightProposalInput(uid: string, scopeKey: string, ref: string, owned: readonly TradingAccount[]): Promise<InsightProposalInput | null> {
  const id = insightIdFromRef(ref);
  if (!id || !SCOPE.test(scopeKey)) return null;
  const reportScope = scopeKey === "all" ? ({ kind: "all" } as const) : ({ kind: "account", accountId: scopeKey.slice("account-".length) } as const);
  if (reportScope.kind === "account" && !owned.some((a) => a.id === reportScope.accountId)) return null;
  const stored = readStoredInsights((await insightsDoc(uid, reportScope).get()).data());
  const insight = stored?.report.insights.find((i) => i.id === id);
  if (!insight) return null;
  const eligibility = insightEligibility(insight, reportScope);
  if (!eligibility.eligible) return null;
  const scope = resolveScope(eligibility.scope.kind === "trader" ? { kind: "trader" } : { kind: eligibility.scope.kind, accountIds: eligibility.scope.accountIds }, owned);
  /* An Insight about named accounts must not quietly lose some of them: all still the trader's, or nothing. */
  if (!scope || (eligibility.scope.kind !== "trader" && scope.accountIds.length !== eligibility.scope.accountIds.length)) return null;
  return {
    rule: eligibility.rule,
    scope,
    source: {
      kind: "insight",
      insightId: insight.id,
      scopeKey,
      key: insight.key,
      detector: insight.detector,
      title: insight.title,
      observation: insight.observation,
      generatedAt: insight.generatedAt,
    },
  };
}

export interface InsightSuggestion {
  title: string;
  /** What Development would follow, in its own words ("Reset after a loss"), and the rule itself. */
  focus: string;
  rule: FocusRule;
  href: string;
  /** The stored Insight's key and scope key, to match a current focus against. */
  key: string;
  accounts: string[];
}

/**
 * Insights Development can follow, from the trader's stored report for their default Insights
 * scope (All accounts with several, their account with one): one document read, never a
 * recomputation. At most `max`, in Insights' own order.
 */
export async function insightSuggestions(uid: string, owned: readonly TradingAccount[], max = 3): Promise<InsightSuggestion[]> {
  if (owned.length === 0) return [];
  const reportScope = owned.length === 1 ? ({ kind: "account", accountId: owned[0]!.id } as const) : ({ kind: "all" } as const);
  const scopeKey = reportScope.kind === "all" ? "all" : `account-${reportScope.accountId}`;
  const stored = readStoredInsights((await insightsDoc(uid, reportScope).get()).data());
  if (!stored) return [];
  const out: InsightSuggestion[] = [];
  for (const insight of stored.report.insights) {
    const eligibility = insightEligibility(insight, reportScope);
    const ref = insightRef(insight.id);
    if (!eligibility.eligible || !ref) continue;
    const scope = resolveScope(eligibility.scope.kind === "trader" ? { kind: "trader" } : { kind: eligibility.scope.kind, accountIds: eligibility.scope.accountIds }, owned);
    if (!scope) continue;
    out.push({ title: insight.title, focus: ruleCopy(eligibility.rule).title, rule: eligibility.rule, href: developmentHrefForInsight(scopeKey, ref), key: insight.key, accounts: scope.accountIds });
    if (out.length >= max) break;
  }
  return out;
}

export const developmentHrefForInsight = (scopeKey: string, ref: string) => `/app/development/new?${new URLSearchParams({ scope: scopeKey, insight: ref }).toString()}`;
