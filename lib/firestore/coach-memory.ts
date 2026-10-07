import "server-only";

import { getAdminDb } from "@/lib/firestore/admin";
import { listAccounts } from "@/lib/firestore/accounts";
import { setConversationMemory } from "@/lib/firestore/coach-conversations";
import { getReview } from "@/lib/firestore/reviews";
import { listSetups } from "@/lib/firestore/setups";
import { listTrades } from "@/lib/firestore/trades";
import type { FactTrade, ReviewLookup } from "@/lib/coach-facts";
import type { ResolvableAccount } from "@/lib/coach-finance-intent";
import { MEMORY_REVIEWS_MAX, MEMORY_TRADES_MAX, filterTrades, memorySheet, unavailableSheet, type SpanRead } from "@/lib/coach-memory";
import {
  accountWords,
  memoryRelevant,
  memoryRequest,
  readMemoryIntent,
  requestKey,
  requestOpen,
  accountsIn,
  resolveMemoryAccounts,
  setupNamedIn,
  type MemoryRequest,
  type Period,
  type SetupRef,
} from "@/lib/coach-memory-intent";
import { MEMORY_KEPT, addDays, isSafeRecordId, type Conversation, type MemoryAsk, type MemoryEntry } from "@/lib/coach-room";
import type { TradingAccount } from "@/lib/trading/accounts";
import { todayIn } from "@/lib/trading/finance-period";
import type { TradeReview } from "@/lib/trading/review";
import type { Trade } from "@/lib/trading/trades";

/**
 * Trading memory for a coach reply: the trader's history, read only when they ask for it, for one
 * account, bounded.
 *
 * Called once per reply, after the reply has been reserved (lib/coach-reply), so a refused,
 * duplicate or in-flight request reads nothing. In order:
 *
 *   1. asked?     the trader's latest message asks about their trading beyond this conversation
 *                 (lib/coach-memory-intent), or it answers the coach's "which account?". Otherwise
 *                 nothing is read.
 *   2. which?     one account, decided by Vertsai (resolveMemoryAccount): the one they name, the one
 *                 this conversation's history or subject is about, or their only one. If Vertsai
 *                 can't tell, nothing is read and the coach asks. Never every account.
 *   3. what?      dates resolved in that account's timezone, an instrument or setup only if it is
 *                 one of theirs, and the kind of evidence (lib/coach-memory-intent memoryRequest).
 *   4. read       that account's trades for those dates, beneath the trader's uid, at most
 *                 MEMORY_TRADES_MAX per span, and computed by Vertsai (lib/coach-memory). Stored on
 *                 the conversation, so the same question never reads the same records twice while
 *                 they hold.
 *
 * Gemini decides none of this: no step reads what the model wrote, and the model never sees a raw
 * history to search. Finance is separate (lib/firestore/coach-finance) and unaffected.
 */

/** One line per decision: what happened, never which account, dates or what it holds. */
const note = (outcome: string) => console.info(`[coach] memory: ${outcome}`);

/** History that reaches today can change as trades are added: reused only this long. */
export const MEMORY_REUSE_OPEN_MS = 10 * 60_000;
/** How many trader messages a pending "which account?" stays open for: the ask, and two answers. */
const ASK_OPEN_MESSAGES = 3;
/** Extra trades read past "the latest N", so a day cut at the limit is noticed and read whole. */
const LAST_TRADES_SLACK = 30;

export async function memoryForReply(uid: string, conversation: Conversation, now: Date = new Date()): Promise<Conversation> {
  const scope = conversation.accountScope;
  const latest = conversation.messages.at(-1);
  /* A conversation from before account scopes is coached exactly as it was. */
  if (!scope || !latest || latest.role !== "trader") return conversation;

  const traderMessages = conversation.messages.filter((m) => m.role === "trader");
  const pending = conversation.memoryAsk;
  const asked =
    pending && pending.request !== latest.id && traderMessages.slice(-ASK_OPEN_MESSAGES).some((m) => m.id === pending.request)
      ? traderMessages.find((m) => m.id === pending.request)
      : undefined;
  /* Relevance never depends on the date, so it is decided before any read. */
  const probe = readMemoryIntent(latest.text, now.toISOString().slice(0, 10));
  let latestAsks = memoryRelevant(probe) || (probe.cue && probe.mentionsSetup);
  /* "Compare MAX50 and Funded 100K" names no date: whether it names two accounts needs their names, read only for a comparing message. */
  let accounts: TradingAccount[] | null = null;
  const readAccounts = async () => (accounts ??= await listAccounts(uid));
  const resolvableFrom = (list: readonly TradingAccount[]): ResolvableAccount[] => list.map((a) => ({ id: a.id, name: a.name, capitalKind: a.capitalKind, archived: a.status === "archived" }));
  if (!latestAsks && probe.compareWord && probe.cue) latestAsks = accountsIn(latest.text, resolvableFrom(await readAccounts())).length >= 2;
  const source = latestAsks ? latest : asked;
  if (!source) return conversation;

  const owned = await readAccounts();
  const resolvable = resolvableFrom(owned);
  const sourceIntent = source === latest ? probe : readMemoryIntent(source.text, now.toISOString().slice(0, 10));
  const last = conversation.memory[0];
  const resolved = resolveMemoryAccounts(
    {
      latest: latest.text,
      asked: source === latest ? null : source.text,
      earlier: traderMessages.filter((m) => m.id !== latest.id && m.id !== source.id).map((m) => m.text).reverse(),
      scopeAccountId: scope.kind === "account" ? scope.account.id : null,
      lastMemoryAccountId: last?.accountId ?? null,
      comparing: sourceIntent.compareWord,
      accountsPlural: sourceIntent.accountsPlural,
      pairAsked: source !== latest && pending?.two === true,
      lastPair: last?.accountIds?.length === 2 ? [last.accountIds[0], last.accountIds[1]] : null,
      plainFollowUp: sourceIntent.streak === null && !sourceIntent.weekday && sourceIntent.lastN === null,
    },
    resolvable,
  );
  if (resolved.kind === "ambiguous" || resolved.kind === "ambiguous-pair") {
    const ask: MemoryAsk = { request: source.id, on: latest.id, options: resolved.options, two: resolved.kind === "ambiguous-pair" };
    note(`${ask.two ? "accounts to compare" : "account"} unclear, asking; nothing read`);
    await setConversationMemory(uid, conversation.id, { memoryAsk: ask });
    return { ...conversation, memoryAsk: ask };
  }
  const ids = resolved.kind === "pair" ? resolved.accountIds : [resolved.accountId];
  const chosen = ids.map((id) => owned.find((a) => a.id === id));
  if (chosen.some((a) => !a)) return conversation;
  const [account, second] = chosen as TradingAccount[];

  const today = todayIn(account.timezone, now);
  /* An answer to "which account?" may add dates ("MAX50 and QA, over last month"): read with the question it answers. */
  const intent = readMemoryIntent(source === latest ? source.text : `${source.text}\n${latest.text}`, today);
  let request: MemoryRequest | null;
  let unmatchedSetup: string | null = null;
  let setups: SetupRef[] | null = null;
  try {
    if (intent.mentionsSetup) setups = (await listSetups(uid)).map((s) => ({ id: s.id, name: s.name }));
    const setupMatch = setups ? setupNamedIn(source.text, intent.setupPhrase, setups) : null;
    if (intent.setupPhrase && (setupMatch === null || setupMatch === "ambiguous")) unmatchedSetup = intent.setupPhrase;
    const setup = setupMatch && setupMatch !== "ambiguous" ? setupMatch : null;
    /* A comparison of two named accounts needs no date; anything else must still ask about history. */
    if (!memoryRelevant(intent) && !setup && !second) return conversation;
    const symbol = await symbolFor(uid, chosen as TradingAccount[], intent.symbols, [...accountWords(resolvable), ...(setups ?? []).flatMap((s) => s.name.toUpperCase().split(/[^\p{L}\p{N}]+/u))]);
    const previousTradingDay = intent.periods.some((p) => p.unit === "previous-trading-day") ? await previousDay(uid, account.id, today) : null;
    const pair = second ? ([{ id: account.id, name: account.name }, { id: second.id, name: second.name }] as const) : null;
    request = memoryRequest(intent, { symbol, setup, previousTradingDay, accounts: pair ? [pair[0], pair[1]] : null }, today);
  } catch (error) {
    console.error("[coach] memory: could not resolve the request", error instanceof Error ? error.name : "unknown");
    return withEntry(conversation, unavailableEntry(account, now));
  }
  if (!request) return conversation;
  if (coveredByFacts(conversation, account.id, request)) {
    note("the conversation's own evidence covers it; nothing read");
    return clearAsk(uid, conversation);
  }

  const key = requestKey(account.id, request);
  const held = conversation.memory.find((entry) => entry.key === key);
  if (held && (!held.open || now.getTime() - Date.parse(held.at) < MEMORY_REUSE_OPEN_MS)) {
    note("already held; nothing read");
    const memory = [held, ...conversation.memory.filter((entry) => entry !== held)];
    if (memory[0] === conversation.memory[0] && !conversation.memoryAsk) return conversation;
    await setConversationMemory(uid, conversation.id, { memory, memoryAsk: null });
    return { ...conversation, memory, memoryAsk: null };
  }

  try {
    const sheet = await readEvidence(uid, chosen as TradingAccount[], request, setups);
    if (unmatchedSetup) {
      sheet.gaps.unshift(`They mentioned a setup, "${unmatchedSetup.slice(0, 60)}", that Vertsai couldn't match to exactly one setup in their playbook, so this is not filtered by setup. Ask which setup they mean if it matters.`);
    }
    const entry: MemoryEntry = { key, accountId: account.id, at: now.toISOString(), open: requestOpen(request, today), sheet, ...(second ? { accountIds: [account.id, second.id] } : {}) };
    const memory = [entry, ...conversation.memory.filter((e) => e.key !== key)].slice(0, MEMORY_KEPT);
    await setConversationMemory(uid, conversation.id, { memory, memoryAsk: null });
    note(`read ${second ? "two accounts, each on its own" : "one account"} (${source === latest ? "asked" : "after asking which account"}): ${request.analysis}`);
    return { ...conversation, memory, memoryAsk: null };
  } catch (error) {
    /* Unreadable history never stops a reply and never reads as "no trades"; it is not stored, so the next ask tries again. */
    console.error("[coach] memory: could not read one account", error instanceof Error ? error.name : "unknown");
    return withEntry(conversation, unavailableEntry(account, now));
  }
}

function withEntry(conversation: Conversation, entry: MemoryEntry): Conversation {
  return { ...conversation, memory: [entry, ...conversation.memory].slice(0, MEMORY_KEPT), memoryAsk: null };
}

function unavailableEntry(account: TradingAccount, now: Date): MemoryEntry {
  return { key: "unavailable", accountId: account.id, at: now.toISOString(), open: true, sheet: unavailableSheet(account.name) };
}

async function clearAsk(uid: string, conversation: Conversation): Promise<Conversation> {
  if (!conversation.memoryAsk) return conversation;
  await setConversationMemory(uid, conversation.id, { memoryAsk: null });
  return { ...conversation, memoryAsk: null };
}

/** A day or week review asked about its own day or week, unfiltered: its fact sheet already is that evidence. */
function coveredByFacts(conversation: Conversation, accountId: string, request: MemoryRequest): boolean {
  if (request.analysis !== "summary" || request.symbol || request.setup || !conversation.facts) return false;
  const subject = conversation.subject;
  if (subject.kind === "day") return subject.accountId === accountId && request.period.from === subject.tradingDay && request.period.to === subject.tradingDay;
  if (subject.kind === "week") return subject.accountId === accountId && request.period.from === subject.weekStart && request.period.to === addDays(subject.weekStart, 6);
  return false;
}

/* ──────────────────────────────────────────────────────────── reading ───── */

const trades = (uid: string) => {
  if (!isSafeRecordId(uid)) throw new Error("Unsafe identifier.");
  return getAdminDb().collection("users").doc(uid).collection("trades");
};

/** The spellings one instrument may be stored under: symbols are kept as typed. */
function spellings(symbol: string): string[] {
  return [...new Set([symbol.toUpperCase(), symbol.toLowerCase(), `${symbol[0].toUpperCase()}${symbol.slice(1).toLowerCase()}`])];
}

/**
 * The instrument the message names, if it is one this account traded. A word asked for as an
 * instrument ("my last 10 XYZ trades") is kept even with no trades, so the coach can say there are
 * none; a word that merely looks like one is dropped. Counted by Firestore, never downloaded.
 */
async function symbolFor(uid: string, accounts: readonly TradingAccount[], candidates: readonly { token: string; explicit: boolean }[], notSymbols: readonly string[]): Promise<string | null> {
  const excluded = new Set(notSymbols);
  const usable = candidates.filter((c) => !excluded.has(c.token)).slice(0, 3);
  for (const candidate of usable) {
    for (const account of accounts) {
      const snapshot = await trades(uid).where("accountId", "==", account.id).where("symbol", "in", spellings(candidate.token)).count().get();
      if (snapshot.data().count > 0) return candidate.token;
    }
  }
  return usable.find((c) => c.explicit)?.token ?? null;
}

/** The last day before today the account traded, or null when it never did. */
async function previousDay(uid: string, accountId: string, today: string): Promise<string | null> {
  const [last] = await listTrades(uid, { accountId, toTradingDay: addDays(today, -1), limit: 1 });
  return last?.tradingDay ?? null;
}

/**
 * How many trades a span holds, counted by Firestore. Not with an instrument: a count over a range
 * and a symbol needs a composite index Vertsai doesn't have (verified on vertsai-dev), so a partial
 * read for one instrument says only that there are more.
 */
async function countSpan(uid: string, accountId: string, p: Period, symbol: string | null): Promise<number | null> {
  if (symbol) return null;
  const query = trades(uid).where("accountId", "==", accountId).where("tradingDay", ">=", p.from).where("tradingDay", "<=", p.to);
  return (await query.count().get()).data().count;
}

/** One span of one account's trades, newest days first, at most MEMORY_TRADES_MAX; partial reads are counted. */
async function readSpan(uid: string, accountId: string, p: Period, symbol: string | null): Promise<SpanRead> {
  const read = await listTrades(uid, { accountId, fromTradingDay: p.from, toTradingDay: p.to, limit: MEMORY_TRADES_MAX + 1, ...(symbol ? { symbols: spellings(symbol) } : {}) });
  if (read.length <= MEMORY_TRADES_MAX) return { trades: read, complete: true, total: read.length };
  return { trades: read.slice(0, MEMORY_TRADES_MAX), complete: false, total: await countSpan(uid, accountId, p, symbol).catch(() => null) };
}

/** The latest `count` trades, by instrument or setup if asked. A day cut by the limit is read whole, so "latest" is exact. */
async function readLatest(uid: string, accountId: string, count: number, symbol: string | null, setupId: string | null): Promise<SpanRead> {
  const filters = { accountId, ...(symbol ? { symbols: spellings(symbol) } : {}), ...(setupId ? { setupId } : {}) };
  const limit = count + LAST_TRADES_SLACK;
  const read = await listTrades(uid, { ...filters, limit });
  if (read.length < limit) return { trades: read, complete: true, total: read.length };
  const earliest = read.at(-1)!.tradingDay;
  const ordered = [...read].sort((a, b) => b.tradingDay.localeCompare(a.tradingDay));
  if (ordered[Math.min(count, ordered.length) - 1].tradingDay !== earliest) return { trades: read, complete: false, total: null };
  const whole = await listTrades(uid, { ...filters, fromTradingDay: earliest, toTradingDay: earliest, limit: MEMORY_TRADES_MAX });
  const byId = new Map([...read, ...whole].map((t) => [t.id, t]));
  return { trades: [...byId.values()], complete: false, total: null };
}

async function reviewsFor(uid: string, list: readonly Trade[]): Promise<ReviewLookup> {
  const found = await Promise.all(list.map((t) => getReview(uid, t.id).catch(() => null)));
  return new Map(found.filter((r): r is TradeReview => r !== null).map((r) => [r.tradeId, r]));
}

async function readEvidence(uid: string, chosen: readonly TradingAccount[], request: MemoryRequest, knownSetups: SetupRef[] | null) {
  const [account] = chosen;
  const symbol = request.symbol;
  if (request.analysis === "accounts") {
    /* Each account read on its own, by its own id: two separate datasets, never one combined read. */
    const reads = await Promise.all(chosen.map((a) => readSpan(uid, a.id, request.period, symbol)));
    return memorySheet({ account, accounts: [chosen[0], chosen[1]], request, reads, reviews: new Map(), reviewsRead: false, setupNames: new Map() });
  }
  const reads: SpanRead[] =
    request.analysis === "compare"
      ? await Promise.all(request.periods.map((p) => readSpan(uid, account.id, p, symbol)))
      : request.analysis === "last-trades"
        ? [await readLatest(uid, account.id, request.count, symbol, request.setup?.id ?? null)]
        : [await readSpan(uid, account.id, request.period, symbol)];

  /* Reviews only for the trades the sheet lists or counts by plan answer, and only for a handful. */
  const covered: Trade[] =
    request.analysis === "last-trades"
      ? (filterTrades(reads[0].trades, request) as Trade[]).sort((a, b) => b.tradingDay.localeCompare(a.tradingDay) || Date.parse(b.openedAt) - Date.parse(a.openedAt)).slice(0, request.count)
      : request.analysis === "summary" || request.analysis === "compare"
        ? reads.flatMap((r) => filterTrades(r.trades, request) as Trade[])
        : [];
  const reviewsRead = covered.length <= MEMORY_REVIEWS_MAX;
  const needsSetups = reads.some((r) => r.trades.some((t) => (t as FactTrade).setup));
  const [reviews, setups] = await Promise.all([
    reviewsRead && covered.length ? reviewsFor(uid, covered) : Promise.resolve(new Map() as ReviewLookup),
    needsSetups ? (knownSetups ? Promise.resolve(knownSetups) : listSetups(uid).then((list) => list.map((s) => ({ id: s.id, name: s.name })))) : Promise.resolve([] as SetupRef[]),
  ]);
  return memorySheet({ account, request, reads, reviews, reviewsRead, setupNames: new Map(setups.map((s) => [s.id, s.name])) });
}
