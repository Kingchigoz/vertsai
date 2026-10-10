import "server-only";
import { decodeStoredTrade } from "@/lib/firestore/trades";
import { readFinancialGroups } from "@/lib/firestore/import-financial-groups";
import { FINANCIAL_LIMITS, type FinancialGroupDescriptor } from "@/lib/trading/financial-knowledge";
import { dayDeltas, groupDayDelta } from "@/lib/trading/account-days";

import { randomUUID } from "node:crypto";

import { getAdminDb } from "@/lib/firestore/admin";
import {
  EMPTY_DAY,
  applyDayDelta,
  dayKey,
  type AccountDayTotals,
  type DayDelta,
} from "@/lib/trading/account-days";
import { isTradingDay } from "@/lib/trading/trading-day";

/**
 * Published account-day generations.
 *
 * A Trade is the source of truth. The Account points at exactly one complete day
 * generation. Rebuilds write a fresh, unpublished generation and switch that pointer
 * only after every source Trade has been read and every day has been written. Partial
 * or interrupted rebuilds therefore remain invisible.
 */
const GENERATION = /^[A-Za-z0-9_-]{1,80}$/u;
const PAGE_SIZE = 500;
const BATCH_SIZE = 400;
const REBUILD_ATTEMPTS = 3;

function accountsCollection(uid: string) {
  return getAdminDb().collection("users").doc(uid).collection("accounts");
}

function daysCollection(uid: string, accountId: string) {
  return accountsCollection(uid).doc(accountId).collection("days");
}

function generationOf(data: FirebaseFirestore.DocumentData | undefined): string | null {
  const value = data?.dayRollupGeneration;
  return typeof value === "string" && GENERATION.test(value) ? value : null;
}

function dayDocumentId(generation: string, tradingDay: string): string {
  return `${generation}--${tradingDay}`;
}

function toTotals(data: FirebaseFirestore.DocumentData | undefined): AccountDayTotals {
  if (!data) return EMPTY_DAY;
  const netPnlMinor = data.netPnlMinor;
  const trades = data.trades;
  if(data.financialVersion!==undefined) {
    const fields=[data.knownSubtotalMinor,data.knownIndividualTrades,data.groupCoveredTrades,data.unknownTrades,data.groupCount];
    if(data.financialVersion!==2 || !Number.isSafeInteger(trades) || trades<0 || !fields.every(v=>Number.isSafeInteger(v)) || fields.slice(1).some(v=>v<0) || data.knownIndividualTrades+data.groupCoveredTrades+data.unknownTrades!==trades || netPnlMinor!==(data.unknownTrades===0?data.knownSubtotalMinor:null))throw new MalformedAccountDayError("account day has invalid financial coverage");
    return {financialVersion:2,netPnlMinor,trades,knownSubtotalMinor:data.knownSubtotalMinor,knownIndividualTrades:data.knownIndividualTrades,groupCoveredTrades:data.groupCoveredTrades,unknownTrades:data.unknownTrades,groupCount:data.groupCount};
  }
  if (!Number.isSafeInteger(netPnlMinor) || !Number.isSafeInteger(trades) || trades < 0) {
    throw new MalformedAccountDayError("account day has invalid totals");
  }
  return { netPnlMinor, trades };
}

export class MalformedAccountDayError extends Error {}
export class MalformedAccountDaySourceError extends Error {}
export class AccountDayRebuildConflictError extends Error {}

export interface ReadDayState {
  totals: Map<string, AccountDayTotals>;
  generations: Map<string, string | null>;
}

/** Read the published generation and affected day documents before a Trade write. */
export async function readDays(
  transaction: FirebaseFirestore.Transaction,
  uid: string,
  deltas: readonly DayDelta[],
): Promise<ReadDayState> {
  const totals = new Map<string, AccountDayTotals>();
  const generations = new Map<string, string | null>();

  for (const accountId of new Set(deltas.map((delta) => delta.accountId))) {
    const account = await transaction.get(accountsCollection(uid).doc(accountId));
    generations.set(accountId, generationOf(account.data()));
  }

  for (const delta of deltas) {
    const generation = generations.get(delta.accountId) ?? null;
    if (!generation) continue;
    const snapshot = await transaction.get(
      daysCollection(uid, delta.accountId).doc(dayDocumentId(generation, delta.tradingDay)),
    );
    totals.set(dayKey(delta.accountId, delta.tradingDay), toTotals(snapshot.data()));
  }

  return { totals, generations };
}

/** Apply deltas only to an Account's currently published, complete generation. */
export function commitDays(
  transaction: FirebaseFirestore.Transaction,
  uid: string,
  current: ReadDayState,
  deltas: readonly DayDelta[],
): void {
  for (const delta of deltas) {
    const generation = current.generations.get(delta.accountId) ?? null;
    if (!generation) continue;

    const key = dayKey(delta.accountId, delta.tradingDay);
    const ref = daysCollection(uid, delta.accountId).doc(
      dayDocumentId(generation, delta.tradingDay),
    );
    const next = applyDayDelta(current.totals.get(key) ?? EMPTY_DAY, delta);

    if (next === null) {
      transaction.delete(ref);
    } else {
      transaction.set(ref, {
        generation,
        tradingDay: delta.tradingDay,
        ...next,
      });
    }
  }
}

/** Count only the generation known to be completely published on the Account. */
export async function countAccountTradingDays(
  uid: string,
  accountId: string,
  generation: string,
): Promise<number> {
  if (!GENERATION.test(generation)) {
    throw new MalformedAccountDayError("account has no valid day-rollup generation");
  }
  const snapshot = await daysCollection(uid, accountId)
    .where("generation", "==", generation)
    .count()
    .get();
  const count = snapshot.data().count;
  if (!Number.isSafeInteger(count) || count < 0) {
    throw new MalformedAccountDayError("account-day count is invalid");
  }
  return count;
}

/**
 * Every day this account has traded, oldest first.
 *
 * ─── Why a whole read rather than a window ─────────────────────────────────────────
 *
 * One document per trading day, and a day only exists once a trade landed on it — so this
 * is bounded by how often the trader actually trades, not by how long they have been
 * trading. A year of daily trading is a few hundred small documents, which is cheaper than
 * the composite index a date-range query here would want, and it lets the caller choose a
 * window without a second round trip.
 *
 * The cap is a ceiling, not a page: past it the earliest days are the ones dropped, because
 * a curve that silently began in the middle would be a claim about when trading started.
 * The caller is told which happened.
 */
export const MAX_ACCOUNT_DAYS = 800;

export interface AccountDayPoint extends AccountDayTotals {
  tradingDay: string;
}

export async function listAccountDays(
  uid: string,
  accountId: string,
  generation: string,
): Promise<{ days: AccountDayPoint[]; truncated: boolean }> {
  if (!GENERATION.test(generation)) {
    throw new MalformedAccountDayError("account has no valid day-rollup generation");
  }

  const snapshot = await daysCollection(uid, accountId)
    .where("generation", "==", generation)
    .orderBy("tradingDay", "desc")
    .limit(MAX_ACCOUNT_DAYS + 1)
    .get();

  const truncated = snapshot.size > MAX_ACCOUNT_DAYS;
  const rows = snapshot.docs.slice(0, MAX_ACCOUNT_DAYS);

  const days = rows
    .map((doc) => {
      const data = doc.data();
      if (!isTradingDay(data?.tradingDay)) {
        throw new MalformedAccountDayError("account day has an invalid trading day");
      }
      return { tradingDay: data.tradingDay as string, ...toTotals(data) };
    })
    /* Read newest-first so the cap drops the oldest; returned oldest-first to be read. */
    .reverse();

  return { days, truncated };
}

export async function getAccountDay(
  uid: string,
  accountId: string,
  generation: string,
  tradingDay: string,
): Promise<AccountDayTotals> {
  if (!GENERATION.test(generation) || !isTradingDay(tradingDay)) {
    throw new MalformedAccountDayError("invalid account-day identity");
  }
  const snapshot = await daysCollection(uid, accountId)
    .doc(dayDocumentId(generation, tradingDay))
    .get();
  return toTotals(snapshot.data());
}

function addSafe(left: number, right: number, field: string): number {
  const sum = left + right;
  if (!Number.isSafeInteger(sum)) {
    throw new MalformedAccountDaySourceError(`${field} exceeds the safe integer range`);
  }
  return sum;
}

async function writeGeneration(
  uid: string,
  accountId: string,
  generation: string,
  totals: ReadonlyMap<string, AccountDayTotals>,
): Promise<void> {
  const db = getAdminDb();
  const days = daysCollection(uid, accountId);
  let batch = db.batch();
  let pending = 0;
  const flush = async () => {
    if (pending === 0) return;
    await batch.commit();
    batch = db.batch();
    pending = 0;
  };

  for (const [tradingDay, day] of totals) {
    batch.set(days.doc(dayDocumentId(generation, tradingDay)), {
      generation,
      tradingDay,
      ...day,
    });
    if (++pending === BATCH_SIZE) await flush();
  }
  await flush();
}

async function deleteGeneration(uid: string, accountId: string, generation: string): Promise<void> {
  const db = getAdminDb();
  const snapshot = await daysCollection(uid, accountId)
    .where("generation", "==", generation)
    .get();
  let batch = db.batch();
  let pending = 0;
  for (const doc of snapshot.docs) {
    batch.delete(doc.ref);
    if (++pending === BATCH_SIZE) {
      await batch.commit();
      batch = db.batch();
      pending = 0;
    }
  }
  if (pending > 0) await batch.commit();
}

/**
 * Financial rebuilds have their own mutation fence. Accounts written before that fence
 * existed fall back to the older all-Trade token until their next financial mutation;
 * this makes the rollout fail safe without rewriting historical Account documents.
 */
function financialMutationToken(data: FirebaseFirestore.DocumentData): string | null {
  if (typeof data.tradeFinancialMutationToken === "string") {
    return data.tradeFinancialMutationToken;
  }
  return typeof data.tradeMutationToken === "string" ? data.tradeMutationToken : null;
}

/** Recompute a complete rollup from source Trades and atomically publish it. */
export async function rebuildAccountDays(
  uid: string,
  accountId: string,
): Promise<{ days: number; trades: number }> {
  const db = getAdminDb();
  const accountRef = accountsCollection(uid).doc(accountId);

  for (let attempt = 0; attempt < REBUILD_ATTEMPTS; attempt += 1) {
    const accountSnapshot = await accountRef.get();
    if (!accountSnapshot.exists) throw new Error("Account not found.");
    const accountData = accountSnapshot.data() ?? {};
    const sourceToken = financialMutationToken(accountData);
    const sourceGeneration = generationOf(accountData);
    const generation = `r${randomUUID().replaceAll("-", "")}`;
    const totals = new Map<string, AccountDayTotals>();
    let counted = 0;
    const groups=new Map<string,{descriptor:Pick<FinancialGroupDescriptor,"accountId"|"accountingDay"|"memberTradeIds"|"reportedNet">;revision:number;signature:string;complete:boolean;seen:Set<string>}>();
    let cursor: FirebaseFirestore.QueryDocumentSnapshot | null = null;
    let published = false;

    try {
      for (;;) {
        let page = db.collection("users").doc(uid).collection("trades")
          .where("accountId", "==", accountId).orderBy("__name__").limit(PAGE_SIZE);
        if (cursor) page = page.startAfter(cursor);

        const snapshot = await page.get();
        if (snapshot.empty) break;

        const financialTrades=snapshot.docs.filter(doc=>doc.data().financial!==undefined).map(doc=>decodeStoredTrade(doc.id,doc.data()));
        await verifyEnrichedTrades(uid,financialTrades);
        const joined=await readFinancialGroups(uid,financialTrades);
        if(joined.status!=="available")throw new MalformedAccountDaySourceError("Financial group source is unavailable.");
        for(const [id,record] of joined.groups) {
          const held=groups.get(id);
          if(held && (held.revision!==record.revision || held.signature!==record.descriptor.financialSignature))throw new AccountDayRebuildConflictError("Financial group changed during rebuild.");
          const g=held??{descriptor:{accountId:record.accountId,accountingDay:record.descriptor.accountingDay,memberTradeIds:record.descriptor.memberTradeIds,reportedNet:record.descriptor.reportedNet},revision:record.revision,signature:record.descriptor.financialSignature,complete:record.state==="complete",seen:new Set<string>()};
          for(const trade of financialTrades.filter(t=>t.financial?.groupRef===id))g.seen.add(trade.id);
          groups.set(id,g);
          if(groups.size>FINANCIAL_LIMITS.rebuildGroups)throw new MalformedAccountDaySourceError("Financial group rebuild exceeds its bounded tracking budget.");
        }
        for (const doc of snapshot.docs) {
          const data = doc.data();
          if (data.accountId !== accountId) {
            throw new MalformedAccountDaySourceError(`Trade ${doc.id} has wrong accountId`);
          }
          if (!isTradingDay(data.tradingDay)) {
            throw new MalformedAccountDaySourceError(`Trade ${doc.id} has invalid tradingDay`);
          }
          if (!(data.financial!==undefined && data.netPnlMinor===null) && !Number.isSafeInteger(data.netPnlMinor)) {
            throw new MalformedAccountDaySourceError(`Trade ${doc.id} has invalid netPnlMinor`);
          }

          const existing = totals.get(data.tradingDay) ?? EMPTY_DAY;
          const delta=dayDeltas(null,{accountId,tradingDay:data.tradingDay,netPnlMinor:data.netPnlMinor,...(data.financial!==undefined?{financialVersion:2 as const}:{})})[0];
          const next=applyDayDelta(existing,delta);
          if(next)totals.set(data.tradingDay,next);
          counted = addSafe(counted, 1, "account trade count");
        }

        cursor = snapshot.docs[snapshot.docs.length - 1];
        if (snapshot.docs.length < PAGE_SIZE) break;
      }

      for(const group of groups.values()) {
        if(!group.complete || group.seen.size!==group.descriptor.memberTradeIds.length || group.descriptor.memberTradeIds.some(id=>!group.seen.has(id)))continue;
        for(const delta of groupDayDelta(group.descriptor,1)) {
          const existing=totals.get(delta.tradingDay);
          if(!existing)throw new MalformedAccountDaySourceError("Financial group day is missing.");
          const next=applyDayDelta(existing,delta);if(next)totals.set(delta.tradingDay,next);
        }
      }
      await writeGeneration(uid, accountId, generation, totals);

      await db.runTransaction(async (transaction) => {
        const current = await transaction.get(accountRef);
        if (!current.exists) throw new AccountDayRebuildConflictError("Account was deleted.");
        const data = current.data() ?? {};
        const currentToken = financialMutationToken(data);
        if (currentToken !== sourceToken || generationOf(data) !== sourceGeneration) {
          throw new AccountDayRebuildConflictError(
            "Account Trades changed while their days were being counted.",
          );
        }
        transaction.update(accountRef, {
          dayRollupGeneration: generation,
          // Graduate legacy Accounts from the shared fallback once a complete source
          // snapshot has been fenced and published. A later identity-only edit then no
          // longer causes an unnecessary financial rebuild conflict.
          tradeFinancialMutationToken: sourceToken ?? randomUUID(),
        });
      });
      published = true;

      // Retire only the generation we replaced and pre-generation legacy documents.
      // A broader cleanup could race a newer rebuild that began after publication.
      try {
        const allDays = await daysCollection(uid, accountId).get();
        let cleanup = db.batch();
        let pending = 0;
        for (const doc of allDays.docs) {
          const documentGeneration = doc.data().generation;
          if (documentGeneration !== undefined && documentGeneration !== sourceGeneration) continue;
          cleanup.delete(doc.ref);
          if (++pending === BATCH_SIZE) {
            await cleanup.commit();
            cleanup = db.batch();
            pending = 0;
          }
        }
        if (pending > 0) await cleanup.commit();
      } catch {
        // Publication is already complete. Old derived documents are invisible, and a
        // future rebuild can clean them; never delete or invalidate the published data.
        console.error(`[account-days] old generation cleanup incomplete for ${accountId}`);
      }

      return { days: totals.size, trades: counted };
    } catch (error) {
      if (!published) {
        await deleteGeneration(uid, accountId, generation).catch(() => undefined);
      }
      if (error instanceof AccountDayRebuildConflictError && attempt + 1 < REBUILD_ATTEMPTS) continue;
      throw error;
    }
  }

  throw new AccountDayRebuildConflictError("Account Trades kept changing during rebuild.");
}

/** Legacy/v2 reads do not load the receipt graph. Every v3 value still awaits the
 * real bounded proof reader before it can escape this repository. */
async function verifyEnrichedTrades(uid:string,trades:readonly import("@/lib/trading/trades").Trade[],transaction?:FirebaseFirestore.Transaction):Promise<void>{
 if(!trades.some(trade=>trade.financial?.version===3))return;
 const reader=await import("@/lib/firestore/import-enrichment-readers");
 await reader.verifyEnrichedTrades(uid,trades,transaction);
}
