import "server-only";
import { FieldPath } from "firebase-admin/firestore";
import { getAdminDb } from "@/lib/firestore/admin";
import { getAccount } from "@/lib/firestore/accounts";
import { filteredQuery, hydrate, type TradeQuery } from "@/lib/firestore/trades";
import type { Trade } from "@/lib/trading/trades";
import { parseTradesContext, safeTradeId, tradesContextHref, resetTradesPaging, type TradesListContext } from "@/lib/trades-navigation";

export class TradesQueryUnavailable extends Error {
  constructor(cause?: unknown) { super("This list could not be read. Please retry; its required index may still be unavailable.", { cause }); }
}
/** Only documented Firestore index diagnostics are expected infrastructure failures. */
export function isTradesIndexUnavailable(error: unknown): boolean {
  if (!error || typeof error !== "object" || !("code" in error) || ![9, "failed-precondition"].includes(error.code as never)) return false;
  const diagnostic = ["message", "details"].flatMap(key => key in error && typeof (error as Record<string, unknown>)[key] === "string" ? [(error as Record<string, string>)[key]] : []).join(" ");
  return /\bquery requires an index\b|\brequires a composite index\b|\bindex\b[^\n]*\bis (?:not ready|currently building|building)\b/i.test(diagnostic);
}
function collection(uid: string) { return getAdminDb().collection("users").doc(uid).collection("trades"); }
export function tradesViewQuery(context: TradesListContext): TradeQuery {
  return { accountId: context.account ?? undefined, capitalKind: context.capital ?? undefined, market: context.market ?? undefined,
    status: context.view === "log" ? context.status ?? undefined : context.view,
    fromTradingDay: context.from ?? undefined, toTradingDay: context.to ?? undefined };
}
export function matchesTradesContext(trade: Trade, context: TradesListContext): boolean {
  const q = tradesViewQuery(context);
  return (!q.accountId || q.accountId === trade.accountId) && (!q.capitalKind || q.capitalKind === trade.capitalKind) &&
    (!q.market || q.market === trade.market) && (!q.status || q.status === trade.status) &&
    (!q.fromTradingDay || trade.tradingDay >= q.fromTradingDay) && (!q.toTradingDay || trade.tradingDay <= q.toTradingDay);
}
/** Account filters never authorize records, and invalid references never widen a query silently. */
export async function validateTradesContext(uid: string, context: TradesListContext): Promise<TradesListContext> {
  const normalized = parseTradesContext(new URLSearchParams(tradesContextHref(context).split("?")[1] ?? ""));
  if (Object.keys(normalized.errors).length) throw new Error(normalized.errors.to);
  if (context.account && (!safeTradeId(context.account) || !await getAccount(uid, context.account))) return resetTradesPaging({ ...normalized.context, account: null });
  return normalized.context;
}
function ordered(uid: string, context: TradesListContext, reverse = false) {
  const descending = (context.sort === "newest") !== reverse;
  const direction = descending ? "desc" : "asc";
  return filteredQuery(uid, tradesViewQuery(context)).orderBy("tradingDay", direction).orderBy(FieldPath.documentId(), direction);
}
async function queryGet(query: FirebaseFirestore.Query) {
  try { return await query.get(); } catch (error) {
    if (isTradesIndexUnavailable(error)) throw new TradesQueryUnavailable(error);
    throw error;
  }
}
/** One direct anchor read and the existing bounded batch hydration/proof replay. */
async function anchor(uid: string, context: TradesListContext, id: string) {
  if (!safeTradeId(id)) return null;
  const doc = await collection(uid).doc(id).get();
  if (!doc.exists) return null;
  const [trade] = await hydrate(uid, [doc]); // Integrity errors propagate; they are never disguised as deleted anchors.
  return matchesTradesContext(trade, context) ? { doc, trade } : null;
}
export interface TradesViewPage { trades: Trade[]; context: TradesListContext; previousHref: string | null; nextHref: string | null; cursorReset: boolean }
export async function listTradesView(uid: string, requested: TradesListContext): Promise<TradesViewPage> {
  let context = await validateTradesContext(uid, requested);
  const id = context.after ?? context.before;
  const held = id ? await anchor(uid, context, id) : null;
  const cursorReset = !!id && !held || !!(requested.after || requested.before) && !id || requested.account !== context.account;
  if (cursorReset) context = resetTradesPaging(context);
  const backwards = !!context.before;
  let query = ordered(uid, context, backwards);
  if (held) query = query.startAfter(held.doc);
  const snapshot = await queryGet(query.limit(context.size + 1));
  let docs = snapshot.docs.slice(0, context.size);
  if (backwards) docs = docs.reverse();
  const trades = await hydrate(uid, docs);
  let hasPrevious = backwards ? snapshot.docs.length > context.size : false;
  let hasNext = !backwards ? snapshot.docs.length > context.size : false;
  // Opposite-side existence is one bounded record; anchors may be stale after concurrent deletion.
  if (held) {
    const edge = backwards ? docs.at(-1) : docs[0];
    const probe = await queryGet(ordered(uid, context, !backwards).startAfter(edge ?? held.doc).limit(1));
    if (backwards) hasNext = probe.docs.length > 0;
    else hasPrevious = probe.docs.length > 0;
  }
  // An empty concurrent tail can still return to the preceding page using the original anchor.
  const first = docs[0]?.id ?? held?.doc.id, last = docs.at(-1)?.id ?? held?.doc.id;
  return { trades, context, cursorReset,
    previousHref: hasPrevious && first ? tradesContextHref({ ...context, before: first, after: null }) : null,
    nextHref: hasNext && last ? tradesContextHref({ ...context, after: last, before: null }) : null };
}
export type TradeCount = { state: "known"; total: number } | { state: "unavailable"; message: string };
export async function countTradesView(uid: string, context: TradesListContext): Promise<TradeCount> {
  try {
    const checked = await validateTradesContext(uid, context);
    const result = await filteredQuery(uid, tradesViewQuery(checked)).count().get();
    const total = result.data().count;
    if (!Number.isSafeInteger(total) || total < 0) throw new Error("Invalid count.");
    return { state: "known", total };
  } catch { return { state: "unavailable", message: "Matching count unavailable. Paging remains available." }; }
}
export async function tradeNeighbours(uid: string, trade: Trade, context: TradesListContext): Promise<{ state: "matched" | "mismatch"; previousId: string | null; nextId: string | null }> {
  const checked = await validateTradesContext(uid, context);
  if (!matchesTradesContext(trade, checked)) return { state: "mismatch", previousId: null, nextId: null };
  // Reuse the already verified current trade's tuple; no second parent read is needed.
  const results = await Promise.all([true, false].map(reverse => queryGet(ordered(uid, checked, reverse).startAfter(trade.tradingDay, trade.id).limit(1))));
  const neighbours = await hydrate(uid, results.flatMap(result => result.docs));
  return { state: "matched", previousId: results[0].docs[0] ? neighbours.find(n => n.id === results[0].docs[0].id)?.id ?? null : null,
    nextId: results[1].docs[0] ? neighbours.find(n => n.id === results[1].docs[0].id)?.id ?? null : null };
}
/** Detail origins revalidate the anchor as well as the owned account under this request. */
export async function validateTradeOrigin(uid: string, context: TradesListContext): Promise<TradesListContext | null> {
  if (context.account && !await getAccount(uid, context.account)) return null;
  if ((context.after || context.before) && !await anchor(uid, context, (context.after ?? context.before)!)) return resetTradesPaging(context);
  return context;
}
