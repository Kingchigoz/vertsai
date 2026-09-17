import "server-only";

import { randomUUID } from "node:crypto";

import { getAdminDb } from "@/lib/firestore/admin";
import { createTrade, listTrades } from "@/lib/firestore/trades";
import type { TradeInput } from "@/lib/trading/trades";

/**
 * Import storage: what has already been read, and what each reading did.
 *
 * ─── Duplicate detection, and why it needs no new index ────────────────────────────
 *
 * Every trade Vertsai has ever stored already carries a fingerprint on each of its
 * fills — buildTrade has stamped them since long before this feature, on manual trades
 * as well as imported ones. So the question "have I seen this fill?" is answerable from
 * the record that already exists, and the only problem is reaching the right subset of
 * it without reading a trader's whole history.
 *
 * That subset is a trading-day range, which the existing (accountId, tradingDay) index
 * already serves. The window is padded, because a position opened before the file's
 * first day and closed inside it belongs to a day the file never mentions.
 *
 * The consequence worth stating: this catches a trade the trader typed in by hand and
 * later exported, which a table of previously-imported ids never would.
 */
const WINDOW_PADDING_DAYS = 7;

export interface ImportRecord {
  id: string;
  accountId: string;
  provider: string;
  parserVersion: number;
  timezone: string;
  file: { name: string; bytes: number; sha256: string };
  startedAt: string;
  completedAt: string | null;
  rows: number;
  fills: number;
  tradesProposed: number;
  tradesCreated: number;
  alreadyImported: number;
  overlapping: number;
  excluded: number;
  refused: number;
  warnings: { line: number; code: string; message: string }[];
  rowErrors: { line: number; field: string; message: string; raw: Record<string, string> }[];
}

function importsCollection(uid: string) {
  return getAdminDb().collection("users").doc(uid).collection("imports");
}

/**
 * Every fill fingerprint already recorded in an account, near the days a file covers.
 *
 * Returns fingerprint → the trade holding it, so a preview can name what a duplicate
 * collides with rather than only that it does.
 */
export async function knownFingerprints(
  uid: string,
  accountId: string,
  fromTradingDay: string,
  toTradingDay: string,
): Promise<Map<string, string>> {
  const trades = await listTrades(uid, {
    accountId,
    fromTradingDay: shiftDay(fromTradingDay, -WINDOW_PADDING_DAYS),
    toTradingDay: shiftDay(toTradingDay, WINDOW_PADDING_DAYS),
    limit: 200,
  });

  const known = new Map<string, string>();
  for (const trade of trades) {
    for (const execution of trade.executions) {
      if (execution.fingerprint !== null) known.set(execution.fingerprint, trade.id);
    }
  }
  return known;
}

function shiftDay(day: string, days: number): string {
  const at = new Date(`${day}T00:00:00Z`);
  at.setUTCDate(at.getUTCDate() + days);
  return at.toISOString().slice(0, 10);
}

export interface CommitPlan {
  /** One entry per trade the trader confirmed, in the order they will be written. */
  trades: { input: TradeInput; tradeId: string }[];
  record: Omit<ImportRecord, "id" | "completedAt" | "tradesCreated">;
}

export interface CommitOutcome {
  importId: string;
  created: string[];
  /** Ids that already existed, so nothing was written for them. */
  alreadyPresent: string[];
}

/**
 * Writes the confirmed trades, and the record of having done so.
 *
 * ─── Not atomic, and deliberately idempotent instead ───────────────────────────────
 *
 * One Firestore transaction caps at five hundred writes, and a trade costs a document,
 * its day rollup and an account touch. A hundred-trade import cannot be one commit, so
 * pretending otherwise would mean an import that fails halfway leaves a mess nobody can
 * name.
 *
 * Each trade is instead written under an id derived from its own fills. Re-running a
 * half-finished import writes only what is missing, because everything already written
 * is already at the id this run would use. That is a stronger guarantee than atomicity
 * for this shape of work: an interrupted import is not a corrupted one, it is an
 * unfinished one, and finishing it is just doing it again.
 */
export async function commitImport(uid: string, plan: CommitPlan): Promise<CommitOutcome> {
  const importId = randomUUID();
  const startedAt = new Date().toISOString();

  await importsCollection(uid).doc(importId).set({
    ...plan.record,
    startedAt,
    completedAt: null,
    tradesCreated: 0,
  });

  const created: string[] = [];
  const alreadyPresent: string[] = [];

  for (const { input, tradeId } of plan.trades) {
    const existing = await getAdminDb()
      .collection("users").doc(uid).collection("trades").doc(tradeId).get();

    if (existing.exists) {
      alreadyPresent.push(tradeId);
      continue;
    }

    await createTrade(uid, { ...input, importId }, undefined, tradeId);
    created.push(tradeId);
  }

  await importsCollection(uid).doc(importId).set(
    { completedAt: new Date().toISOString(), tradesCreated: created.length },
    { merge: true },
  );

  return { importId, created, alreadyPresent };
}
