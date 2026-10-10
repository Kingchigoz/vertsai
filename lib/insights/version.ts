/**
 * When an Insights report is still current.
 *
 * A report is a pure function of: the engine (INSIGHTS_ENGINE_VERSION), the scope, the accounts in
 * it (their timezone decides which hour a trade opened in; their money basis decides whether
 * results are stated in money), the trader's setup names, and the trades themselves. The trades are
 * summarised by a fingerprint cheap enough to take on every visit (lib/insights/store
 * tradesFingerprint): a handful of index reads, however long the history. Any import, edit or
 * deletion changes it; nothing else does. So an unchanged history is never re-analysed, and its
 * wording is never asked of the model twice.
 *
 * Windows are anchored at the latest trade, not today, which is what lets the clock stay out of it.
 */

import { createHash } from "node:crypto";

import { INSIGHTS_ENGINE_VERSION } from "./directive.ts";
import type { InsightScope } from "./types.ts";

export interface TradesFingerprint {
  count: number;
  financialBasis?:string;
  knownOutcomes?: number;
  financialGroups?: {count:number; revisions:number; complete:number; invalidated:number; latest:string|null};
  /** Sum of every trade's revision: any edit bumps one. */
  revisions: number;
  /** Sum of every trade's net result: any economic change moves it. */
  net: number;
  /** The most recent updatedAt: any new trade carries a later one. */
  latest: string | null;
}

export const scopeKey = (scope: InsightScope) => (scope.kind === "all" ? "all" : `account-${scope.accountId}`);

export function datasetVersion(input: {
  scope: InsightScope;
  fingerprint: TradesFingerprint;
  accounts: readonly { id: string; timezone: string; capitalKind: string; currency: string }[];
  setups: Readonly<Record<string, string>>;
}): string {
  const canonical = JSON.stringify([
    INSIGHTS_ENGINE_VERSION,
    scopeKey(input.scope),
    [input.fingerprint.count, input.fingerprint.revisions, input.fingerprint.net, input.fingerprint.latest, input.fingerprint.knownOutcomes ?? input.fingerprint.count, input.fingerprint.financialGroups ?? null, input.fingerprint.financialBasis ?? null],
    [...input.accounts].map((a) => [a.id, a.timezone, a.capitalKind, a.currency]).sort(),
    Object.entries(input.setups).sort(([a], [b]) => a.localeCompare(b)),
  ]);
  return createHash("sha256").update(canonical).digest("hex").slice(0, 24);
}
