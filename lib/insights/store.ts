import "server-only";

import { AggregateField } from "firebase-admin/firestore";

import { getAdminDb } from "@/lib/firestore/admin";
import {readFinancialMutationToken} from "@/lib/firestore/import-financial-groups";
import {digest} from "@/lib/trading/import/event-identity";
import { listSetups } from "@/lib/firestore/setups";
import { listTrades } from "@/lib/firestore/trades";
import type { Trade } from "@/lib/trading/trades";
import type { TradingAccount } from "@/lib/trading/accounts";
import { buildDataset } from "@/lib/insights/dataset";
import { DIRECTIVE, INSIGHTS_ENGINE_VERSION, TRADER_VIEW } from "@/lib/insights/directive";
import { investigate, publish, runInsights } from "@/lib/insights/orchestrator";
import { readStoredInsights, type StoredInsights } from "@/lib/insights/stored";
import { runTraderInsights, type AccountRun } from "@/lib/insights/trader";
import type { InsightScope, InsightsReport } from "@/lib/insights/types";
import { datasetVersion, scopeKey, type TradesFingerprint } from "@/lib/insights/version";

/**
 * Insights' reads and writes. Always beneath one trader's uid, which the caller takes from the
 * verified session, never from the request: there is no path here to another trader's records.
 *
 * Stored at users/{uid}/insights/{scopeKey}: the latest report for that scope, and the model's
 * wording of it when there is one. Written only by the server; firestore.rules denies every
 * client path, as it does everywhere else.
 *
 * ─── What a visit costs ─────────────────────────────────────────────────────────────
 *
 * Unchanged history: one aggregation (count and two sums), one single-document read for the
 * latest updatedAt, the setups (a handful of documents) and the stored report. Changed history:
 * that, plus at most DIRECTIVE.maxTradesAnalysed + 1 trades for one account's view. All accounts
 * reads that many per account instead (at most TRADER_VIEW.maxAccounts of them), with each
 * account's stored report: it analyses every account on its own as well as together
 * (lib/insights/trader), and keeps each account's own report current while it is there, so
 * opening an account afterwards costs no analysis. Its whole-trading dataset is built from those
 * same reads: every one of the latest DIRECTIVE.maxTradesAnalysed trades overall is among its own
 * account's latest that many, so no further read is needed. Nothing here touches the trades,
 * calendar or account pages' own reads.
 */

const insightsDoc = (uid: string, scope: InsightScope) => getAdminDb().collection("users").doc(uid).collection("insights").doc(scopeKey(scope));

/** One line per outcome; never the uid, an account or a figure. */
const note = (outcome: string) => console.info(`[insights] ${outcome}`);

export async function tradesFingerprint(uid: string): Promise<TradesFingerprint> {
  const trades = getAdminDb().collection("users").doc(uid).collection("trades");
  /*
   * Three single-field aggregations rather than one with two sums: a query summing two fields
   * needs a composite index, and each of these is answered from a field's own automatic index.
   */
  const groups = getAdminDb().collection("users").doc(uid).collection("importFinancialGroups");
  const [count, revisions, net, latest, known, groupCount, groupRevisions, complete, invalidated, groupLatest] = await Promise.all([
    trades.count().get(),
    trades.aggregate({ value: AggregateField.sum("revision") }).get(),
    trades.aggregate({ value: AggregateField.sum("netPnlMinor") }).get(),
    trades.orderBy("updatedAt", "desc").limit(1).select("updatedAt").get(),
    trades.where("netPnlMinor", "!=", null).count().get(),
    groups.count().get(),
    groups.aggregate({value:AggregateField.sum("revision")}).get(),
    groups.where("state", "==", "complete").count().get(),
    groups.where("state", "==", "invalidated").count().get(),
    groups.orderBy("updatedAt", "desc").limit(1).select("updatedAt").get(),
  ]);
  const at = latest.docs[0]?.get("updatedAt");
  const financialGroups = {count:groupCount.data().count, revisions:groupRevisions.data().value ?? 0, complete:complete.data().count, invalidated:invalidated.data().count, latest:groupLatest.docs[0]?.get("updatedAt") ?? null};
  const result = {count:count.data().count, revisions:revisions.data().value ?? 0, net:net.data().value ?? 0, latest:typeof at === "string" ? at : null, knownOutcomes:known.data().count, financialGroups};
  if (![result.count, result.revisions, result.knownOutcomes, financialGroups.count, financialGroups.revisions, financialGroups.complete, financialGroups.invalidated].every(n => Number.isSafeInteger(n) && n >= 0) || !Number.isSafeInteger(result.net) || result.knownOutcomes > result.count || financialGroups.complete + financialGroups.invalidated > financialGroups.count || financialGroups.latest !== null && typeof financialGroups.latest !== "string") throw new Error("financial-fingerprint-unavailable");
  return result;
}

export type LoadedInsights =
  | { ok: true; report: InsightsReport; stored: StoredInsights; setups: Record<string, string>; settled: boolean }
  | { ok: false };

/**
 * How long after the last change to a trader's trades their history counts as still changing. An
 * import writes its trades over seconds to minutes; wording a report computed halfway through
 * would pay for words about a history that is about to be replaced.
 */
export const SETTLE_MS = 2 * 60_000;

/**
 * The current report for one scope of the trader's own accounts: the stored one if the history it
 * was computed from is unchanged, otherwise computed now and stored. `accounts` are the trader's
 * own, already read; the scope is resolved against them, so an account id that is not theirs
 * reaches nothing.
 */
export async function loadInsights(uid: string, scope: InsightScope, owned: readonly TradingAccount[], now: Date = new Date()): Promise<LoadedInsights> {
  const accounts = scope.kind === "all" ? owned : owned.filter((a) => a.id === scope.accountId);
  if (scope.kind === "account" && accounts.length === 0) return { ok: false };
  const guardedAccounts = [...accounts].sort((a,b)=>Number(a.status!=="active")-Number(b.status!=="active")||b.createdAt.localeCompare(a.createdAt)||a.id.localeCompare(b.id)).slice(0,TRADER_VIEW.maxAccounts);
  for(let attempt=0;attempt<2;attempt++)try {
    const basis = await financialBasis(uid,guardedAccounts.map(a=>a.id));
    const [rawFingerprint, setupList, snapshot] = await Promise.all([tradesFingerprint(uid), listSetups(uid), insightsDoc(uid, scope).get()]);
    const fingerprint={...rawFingerprint,financialBasis:digest(["vertsai.insights.financial-basis",2,[...basis].sort(([a],[b])=>a.localeCompare(b))])};
    const setups = Object.fromEntries(setupList.map((s) => [s.id, s.name]));
    const version = datasetVersion({ scope, fingerprint, accounts, setups });
    const settled = !fingerprint.latest || now.getTime() - Date.parse(fingerprint.latest) >= SETTLE_MS;
    const stored = readStoredInsights(snapshot.exists ? snapshot.data() : undefined);
    if (stored?.report.datasetVersion === version && stored.report.engineVersion === INSIGHTS_ENGINE_VERSION) {
      await assertCurrentFinancialBasis(uid,basis);
      note("report reused");
      return { ok: true, report: stored.report, stored, setups, settled };
    }

    const previouslySeen = Object.fromEntries((stored?.report.insights ?? []).map((i) => [i.id, i.firstSeenAt]));
    const report =
      scope.kind === "all"
        ? await traderReport(uid, accounts, setups, fingerprint, { scope, datasetVersion: version, now, previouslySeen },basis)
        : runInsights(datasetOf(await readTrades(uid, fingerprint, scope.accountId), accounts, setups), { scope, datasetVersion: version, now, previouslySeen });
    const kept = await keepOrStore(uid, scope, { report, interpretation: null, hadPrevious: Boolean(stored) },basis);
    note(kept.report === report ? `report computed: ${report.status}, ${report.insights.length} published` : "report computed concurrently, stored one kept");
    return { ok: true, report: kept.report, stored: kept, setups, settled };
  } catch (error) {
    if(error instanceof FinancialBasisChanged&&attempt===0)continue;
    console.error("[insights] could not load insights", error instanceof Error ? error.name : "unknown");
    return { ok: false };
  }
  return {ok:false};
}

/**
 * The stored report for a scope, only when it is still current: the same check loadInsights makes
 * before reusing one (history, setups, accounts and financial basis unchanged, same engine), and
 * nothing else. Never computes, stores or words a report, so a page that only glances at Insights
 * (Home) costs what an unchanged Insights visit costs, and shows nothing rather than a stale finding.
 */
export async function currentStoredInsights(uid: string, scope: InsightScope, owned: readonly TradingAccount[]): Promise<StoredInsights | null> {
  const accounts = scope.kind === "all" ? owned : owned.filter((a) => a.id === scope.accountId);
  if (accounts.length === 0) return null;
  const guardedAccounts = [...accounts].sort((a,b)=>Number(a.status!=="active")-Number(b.status!=="active")||b.createdAt.localeCompare(a.createdAt)||a.id.localeCompare(b.id)).slice(0,TRADER_VIEW.maxAccounts);
  try {
    const basis = await financialBasis(uid, guardedAccounts.map((a) => a.id));
    const [rawFingerprint, setupList, snapshot] = await Promise.all([tradesFingerprint(uid), listSetups(uid), insightsDoc(uid, scope).get()]);
    const fingerprint = { ...rawFingerprint, financialBasis: digest(["vertsai.insights.financial-basis", 2, [...basis].sort(([a], [b]) => a.localeCompare(b))]) };
    const setups = Object.fromEntries(setupList.map((s) => [s.id, s.name]));
    const version = datasetVersion({ scope, fingerprint, accounts, setups });
    const stored = readStoredInsights(snapshot.exists ? snapshot.data() : undefined);
    if (stored?.report.datasetVersion !== version || stored.report.engineVersion !== INSIGHTS_ENGINE_VERSION) return null;
    await assertCurrentFinancialBasis(uid, basis);
    return stored;
  } catch (error) {
    console.error("[insights] stored report unavailable", error instanceof Error ? error.name : "unknown");
    return null;
  }
}

/**
 * Stores `next` for its scope, unless this version is already stored: two visits computing the
 * same new report at once must not undo each other, and a stored one may already have a wording
 * reserved or written against it. Returns whichever document stands.
 */
async function keepOrStore(uid: string, scope: InsightScope, next: StoredInsights,basis:Map<string,string|null>): Promise<StoredInsights> {
  const version = next.report.datasetVersion;
  return getAdminDb().runTransaction(async (tx) => {
    const current = readStoredInsights((await tx.get(insightsDoc(uid, scope))).data());
    for(const [id,token]of basis){const account=await tx.get(getAdminDb().collection("users").doc(uid).collection("accounts").doc(id));const held=account.data()?.tradeFinancialMutationToken;if(!account.exists||held!==undefined&&(typeof held!=="string"||!/^[A-Za-z0-9_-]{1,128}$/.test(held)))throw new Error("financial-basis-unavailable");if((held??null)!==token)throw new FinancialBasisChanged();}
    if (current?.report.datasetVersion === version && current.report.engineVersion === INSIGHTS_ENGINE_VERSION) return current;
    tx.set(insightsDoc(uid, scope), next);
    return next;
  });
}

const READ_LIMIT = DIRECTIVE.maxTradesAnalysed + 1;

/** One account's latest trades, one more than are analysed so a longer history is known to be cut. */
async function readTrades(uid: string, fingerprint: TradesFingerprint, accountId: string): Promise<Trade[]> {
  return fingerprint.count === 0 ? [] : listTrades(uid, { accountId, limit: READ_LIMIT });
}

/** The dataset for a list of trades read newest first: the latest DIRECTIVE.maxTradesAnalysed of them. */
function datasetOf(read: readonly Trade[], accounts: readonly TradingAccount[], setups: Record<string, string>, cut = false) {
  const truncated = cut || read.length > DIRECTIVE.maxTradesAnalysed;
  return buildDataset(truncated ? read.slice(0, DIRECTIVE.maxTradesAnalysed) : read, accounts, setups, { truncated });
}

/**
 * All accounts: every account investigated on its own (its report stored if it was not current),
 * then all of them together, then the trader-level selection (lib/insights/trader).
 */
async function traderReport(
  uid: string,
  owned: readonly TradingAccount[],
  setups: Record<string, string>,
  fingerprint: TradesFingerprint,
  options: { scope: InsightScope; datasetVersion: string; now: Date; previouslySeen: Record<string, string> },
  basis:Map<string,string|null>,
): Promise<InsightsReport> {
  const considered = [...owned]
    .sort((a, b) => Number(a.status !== "active") - Number(b.status !== "active") || b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id))
    .slice(0, TRADER_VIEW.maxAccounts);
  const reads = await Promise.all(
    considered.map(async (account) => {
      const scope: InsightScope = { kind: "account", accountId: account.id };
      const [trades, snapshot] = await Promise.all([readTrades(uid, fingerprint, account.id), insightsDoc(uid, scope).get()]);
      return { account, scope, trades, stored: readStoredInsights(snapshot.exists ? snapshot.data() : undefined) };
    }),
  );

  const runs: AccountRun[] = [];
  for (const { account, scope, trades, stored } of reads) {
    const version = datasetVersion({ scope, fingerprint, accounts: [account], setups });
    const accountOptions = { scope, datasetVersion: version, now: options.now, previouslySeen: Object.fromEntries((stored?.report.insights ?? []).map((i) => [i.id, i.firstSeenAt])) };
    const investigated = investigate(datasetOf(trades, [account], setups), accountOptions, { kind: "account", accountId: account.id });
    const report = publish(investigated, accountOptions);
    if (!(stored?.report.datasetVersion === version && stored.report.engineVersion === INSIGHTS_ENGINE_VERSION)) {
      await keepOrStore(uid, scope, { report, interpretation: null, hadPrevious: Boolean(stored) },basis);
    }
    runs.push({ accountId: account.id, investigated, report });
  }

  /* Everything together, newest first, as one read across accounts would have returned it. */
  const together = reads.flatMap((r) => r.trades).sort((a, b) => b.tradingDay.localeCompare(a.tradingDay) || a.id.localeCompare(b.id));
  const cut = reads.some((r) => r.trades.length >= READ_LIMIT);
  return runTraderInsights(datasetOf(together, considered, setups, cut), runs, options);
}

export { insightsDoc };

class FinancialBasisChanged extends Error {}
async function financialBasis(uid:string,ids:readonly string[]):Promise<Map<string,string|null>>{
 if(!/^[A-Za-z0-9_-]{1,128}$/.test(uid)||ids.length>TRADER_VIEW.maxAccounts)throw new Error("financial-basis-unavailable");
 return new Map(await Promise.all([...new Set(ids)].map(async id=>[id,await readFinancialMutationToken(uid,id)] as const)));
}
async function assertCurrentFinancialBasis(uid:string,basis:Map<string,string|null>):Promise<void>{
 const current=await financialBasis(uid,[...basis.keys()]);if([...basis].some(([id,token])=>current.get(id)!==token))throw new FinancialBasisChanged();
}
