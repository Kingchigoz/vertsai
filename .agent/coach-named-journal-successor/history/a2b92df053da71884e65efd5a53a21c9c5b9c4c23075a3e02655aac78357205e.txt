import "server-only";
import { namedJournalIntent, mayNameJournalTrade, hasJournalIdentityClues, journalReference, JOURNAL_CANDIDATES_MAX, JOURNAL_REFERENCE_LOOKBACK, JOURNAL_TRADES_MAX } from "@/lib/coach-journal-intent";
import { resolveMemoryAccount } from "@/lib/coach-memory-intent";

import { getAdminDb } from "@/lib/firestore/admin";
import { listAccounts } from "@/lib/firestore/accounts";
import { getTradeJournal } from "@/lib/firestore/trade-journals";
import { getReview } from "@/lib/firestore/reviews";
import { getSetup, listSetups } from "@/lib/firestore/setups";
import { getTrade, listTrades } from "@/lib/firestore/trades";
import { FOCUS_AREAS, type CoachProfile } from "@/lib/coach";
import { handoffSheet, resolveHandoff } from "@/lib/firestore/coach-handoff";
import { accountScopeFor, daySheet, focusSheet, prepareSheet, recentSheet, tradeName, tradeSheet, weekSheet, journalEvidence, type ReviewLookup, type JournalLookup } from "@/lib/coach-facts";
import { addDays, dayMonth, isSafeRecordId, longDay, shortDay, weekStartOf, type AccountScope, type FactSheet, type Conversation, type Subject } from "@/lib/coach-room";
import type { TradingAccount } from "@/lib/trading/accounts";
import { formatPnl, money } from "@/lib/trading/money";
import type { TradeReview } from "@/lib/trading/review";
import type { Trade } from "@/lib/trading/trades";
import { civilTimeAt } from "@/lib/trading/trading-day";

/**
 * Reading the trader's records for the coach.
 *
 * Two jobs, both deterministic and both bounded:
 *
 * - `subjectFacts` builds a conversation's fact sheet when it starts. It reads once, and the
 *   sheet is stored with the conversation, so nothing is re-read or re-computed when the
 *   conversation is opened again.
 * - `roomStarters` reads the little the room needs to offer real starting points (the latest
 *   trade and its day): a handful of trades, one review and two counts.
 *
 * Every read is beneath the trader's own uid, through the same repositories the rest of
 * Vertsai uses, so an id from a form that is not theirs simply does not resolve.
 */

/** Only same-request owned, verified Trades may supply the trusted parent. */
export async function journalLookupFor(uid: string, trades: readonly Trade[]): Promise<JournalLookup> {
  const scoped = new Map(trades.map(trade=>[trade.id,trade]));
  return new Map(await Promise.all([...scoped].map(async ([id,trade])=>[id,await getTradeJournal(uid,id,trade)] as const)));
}

async function reviewsFor(uid: string, trades: readonly Trade[]): Promise<ReviewLookup> {
  const found = await Promise.all(
    trades.map(async (trade) => {
      try {
        return await getReview(uid, trade.id);
      } catch {
        /* A review that can't be read is treated as missing, never guessed at. */
        return null;
      }
    }),
  );
  return new Map(found.filter((r): r is TradeReview => r !== null).map((r) => [r.tradeId, r]));
}

/** The trader's latest trades, newest first by when they were opened. */
async function latestTrades(uid: string, limit: number): Promise<Trade[]> {
  const trades = await listTrades(uid, { limit });
  return trades.sort((a, b) => b.tradingDay.localeCompare(a.tradingDay) || b.openedAt.localeCompare(a.openedAt));
}

/** Today's civil date in the zone of the account traded most recently, or UTC. */
function today(account: Pick<TradingAccount, "timezone"> | undefined): string {
  if (!account) return new Date().toISOString().slice(0, 10);
  const t = civilTimeAt(new Date(), account.timezone);
  return `${t.year}-${String(t.month).padStart(2, "0")}-${String(t.day).padStart(2, "0")}`;
}

export class SubjectNotFoundError extends Error {}

export interface SubjectContext {
  title: string;
  facts: FactSheet;
  /** Which account the conversation is about, from the same records as the facts. */
  accountScope: AccountScope;
}

/**
 * A conversation's title, facts and account scope, all from one read of the trader's accounts.
 * The scope comes from the records the subject resolved to, never from the form that named it.
 */
export async function subjectFacts(uid: string, subject: Subject, profile: CoachProfile, firstText?: string): Promise<SubjectContext> {
  const accounts = await listAccounts(uid);
  if (subject.kind === "open" && firstText) {
    const selected = await resolveNamedJournalTrades(uid, firstText, [], null, accounts);
    if (selected.kind === "resolved") {
      const trade = selected.trades[0];
      const context = await ownedTradeContext(uid, trade, accounts.find(a=>a.id===trade.accountId)!);
      return { title: context.title, facts: context.facts, accountScope: accountScopeFor({kind:"trade",tradeId:trade.id}, context.account, accounts) };
    }
    const context = await subjectSheet(uid, subject, profile, accounts);
    if (selected.kind === "unresolved") context.facts = {...context.facts, gaps:[...context.facts.gaps, selected.reason]};
    return {title:context.title,facts:context.facts,accountScope:accountScopeFor(subject,context.account,accounts)};
  }
  const { title, facts, account } = await subjectSheet(uid, subject, profile, accounts);
  /* No Finance here: it is read only when the trader's words make it relevant (lib/firestore/coach-finance). */
  return { title, facts, accountScope: accountScopeFor(subject, account, accounts) };
}

type JournalSelection = {kind:"none"} | {kind:"unresolved";reason:string} | {kind:"resolved";trades:Trade[]};

async function resolveNamedJournalTrades(uid:string,text:string,earlier:readonly string[],scopeAccountId:string|null,accounts:readonly TradingAccount[]):Promise<JournalSelection> {
  const unresolved=(reason:string):JournalSelection=>({kind:"unresolved",reason});
  const latestHasIdentity=hasJournalIdentityClues(text,today(undefined),accounts);
  if(latestHasIdentity&&!namedJournalIntent(text,today(undefined),accounts))return unresolved("The requested trade identity is incomplete or ambiguous; its Journal was not loaded. Name one account, symbol and trading day.");
  const referenceTexts = [text, ...(journalReference(text)&&!latestHasIdentity ? earlier.slice(0,JOURNAL_REFERENCE_LOOKBACK) : [])];
  let selectedText:string|null=null;
  for(const candidate of referenceTexts) {
    if(namedJournalIntent(candidate,today(undefined),accounts)){selectedText=candidate;break;}
    if(hasJournalIdentityClues(candidate,today(undefined),accounts))return unresolved("The most recent trade reference is incomplete or ambiguous; its Journal was not loaded. Ask which trade they mean.");
  }
  if(!selectedText) return journalReference(text) ? unresolved("The requested trade was not resolved; its Journal was not loaded. Name its account, symbol and trading day.") : {kind:"none"};
  const resolved=resolveMemoryAccount({latest:text,asked:selectedText,earlier:[],scopeAccountId,lastMemoryAccountId:null},accounts.map(a=>({...a,archived:a.status==="archived"})));
  if(resolved.kind!=="account")return unresolved("The account for the requested trade is ambiguous; its Journal was not loaded. Ask which account they mean.");
  if(scopeAccountId&&resolved.accountId!==scopeAccountId)return unresolved("The requested trade is on a different account from this conversation; its Journal was not loaded. Ask them to start a conversation for that account.");
  const account=accounts.find(a=>a.id===resolved.accountId)!;
  const intent=namedJournalIntent(selectedText,today(account),accounts);
  if(!intent)return unresolved("The requested trade was not resolved; its Journal was not loaded.");
  const candidates=await listTrades(uid,{accountId:account.id,fromTradingDay:intent.tradingDay,toTradingDay:intent.tradingDay,limit:JOURNAL_CANDIDATES_MAX+1});
  if(candidates.length>JOURNAL_CANDIDATES_MAX)return unresolved("The bounded trade search was incomplete; its Journal was not loaded. Ask for a specific trade.");
  const matches=candidates.filter(t=>t.accountId===account.id&&t.tradingDay===intent.tradingDay&&t.symbol.toUpperCase()===intent.symbol.toUpperCase());
  if(matches.length!==1)return unresolved(matches.length ? "More than one owned trade matches that account, symbol and day; its Journal was not loaded. Ask which trade they mean." : "No owned trade was resolved for that account, symbol and day; its Journal was not loaded.");
  return {kind:"resolved",trades:matches};
}

export interface ReplyJournalEvidence {sheet:FactSheet;at:string}
/** Fresh reply-local evidence: never written into conversation facts or the financial memory cache. */
export async function journalForReply(uid:string,conversation:Conversation):Promise<ReplyJournalEvidence|null> {
  const traderMessages=conversation.messages.filter(m=>m.role==="trader");
  const latest=traderMessages.at(-1);
  if(!latest)return null;
  if(conversation.subject.kind!=="trade"&&!journalReference(latest.text)&&!mayNameJournalTrade(latest.text,today(undefined)))return null;
  const accounts=await listAccounts(uid);
  let selected:JournalSelection;
  if(conversation.subject.kind==="trade"&&!hasJournalIdentityClues(latest.text,today(undefined),accounts)){
    const trade=await getTrade(uid,conversation.subject.tradeId);
    selected=trade&&accounts.some(a=>a.id===trade.accountId)&&!(conversation.accountScope?.kind==="account"&&conversation.accountScope.account.id!==trade.accountId)?{kind:"resolved",trades:[trade]}:{kind:"unresolved",reason:"The owned trade is unavailable; its Journal was not loaded."};
  }else selected=await resolveNamedJournalTrades(uid,latest.text,traderMessages.slice(0,-1).reverse().map(m=>m.text),conversation.accountScope?.kind==="account"?conversation.accountScope.account.id:null,accounts);
  if(selected.kind==="none")return null;
  const at=new Date().toISOString();
  if(selected.kind==="unresolved")return {at,sheet:{headline:"Requested trade Journal",sections:[],gaps:[selected.reason]}};
  if(selected.trades.length>JOURNAL_TRADES_MAX)throw new Error("Journal evidence read bound exceeded.");
  const journals=await journalLookupFor(uid,selected.trades);
  const sections:FactSheet["sections"]=[],gaps:string[]=[];
  for(const trade of selected.trades){
    const account=accounts.find(a=>a.id===trade.accountId)!;
    const entry=journalEvidence(trade.id,journals);
    const label=`${tradeName(trade)}, ${longDay(trade.tradingDay)}, ${account.name}`;
    sections.push({title:label,rows:[{label:"Trade",value:trade.id,source:"record"},{label:"Account",value:account.name,source:"record"},{label:"Instrument",value:trade.symbol,source:"record"},{label:"Trading day",value:longDay(trade.tradingDay),source:"record"},...entry.rows]});
    if(entry.gap)gaps.push(`${label}: ${entry.gap}`);
  }
  return {at,sheet:{headline:"Fresh Journal evidence for the requested owned trade",sections,gaps}};
}

async function financialRead(uid:string,trades:readonly Trade[],limit:number) {
 if(!trades.some(t=>t.financial?.groupRef))return{groups:new Map(),groupReadUnavailable:false,dataComplete:trades.length<limit};
 const {readFinancialGroups}=await import("@/lib/firestore/import-financial-groups");
 const joined=await readFinancialGroups(uid,trades);return{groups:joined.groups,groupReadUnavailable:joined.status!=="available",dataComplete:trades.length<limit};
}

async function ownedTradeContext(uid:string,trade:Trade,account:TradingAccount):Promise<{title:string;facts:FactSheet;account:TradingAccount}> {
  const [review, setup, journals] = await Promise.all([
    getReview(uid, trade.id).catch(() => null),
    trade.setup ? getSetup(uid, trade.setup.setupId).catch(() => null) : Promise.resolve(null),
    journalLookupFor(uid,[trade]),
  ]);
  return { title: `${tradeName(trade)}, ${shortDay(trade.tradingDay)}`, facts: tradeSheet(trade, account, review, setup?.name ?? null, journals), account };
}

async function subjectSheet(
  uid: string,
  subject: Subject,
  profile: CoachProfile,
  accounts: readonly TradingAccount[],
): Promise<{ title: string; facts: FactSheet; account: TradingAccount | null }> {
  const byId = new Map(accounts.map((a) => [a.id, a]));

  switch (subject.kind) {
    case "trade": {
      const trade = await getTrade(uid, subject.tradeId).catch(() => null);
      const account = trade ? byId.get(trade.accountId) : undefined;
      if (!trade || !account) throw new SubjectNotFoundError("That trade isn't available.");
      return ownedTradeContext(uid, trade, account);
    }
    case "day": {
      const account = byId.get(subject.accountId);
      if (!account) throw new SubjectNotFoundError("That account isn't available.");
      const trades = await listTrades(uid, { accountId: account.id, fromTradingDay: subject.tradingDay, toTradingDay: subject.tradingDay, limit: 100 });
      const [reviews, setups] = await Promise.all([reviewsFor(uid, trades), trades.some((t) => t.setup) ? listSetups(uid) : Promise.resolve([])]);
      return { title: longDay(subject.tradingDay), facts: daySheet(account, subject.tradingDay, trades, reviews, new Map(setups.map((s) => [s.id, s.name])),await financialRead(uid,trades,100)), account };
    }
    case "week": {
      const account = byId.get(subject.accountId);
      if (!account) throw new SubjectNotFoundError("That account isn't available.");
      const trades = await listTrades(uid, { accountId: account.id, fromTradingDay: subject.weekStart, toTradingDay: addDays(subject.weekStart, 6), limit: 200 });
      return { title: `Week of ${dayMonth(subject.weekStart)}`, facts: weekSheet(account, subject.weekStart, trades, await reviewsFor(uid, trades),await financialRead(uid,trades,200)), account };
    }
    case "focus": {
      const trades = await latestTrades(uid, 30);
      const label = FOCUS_AREAS.find((a) => a.id === subject.focus)!.label;
      return { title: label, facts: focusSheet(subject.focus, trades, await reviewsFor(uid, trades)), account: null };
    }
    case "prepare": {
      const [latest, setups] = await Promise.all([latestTrades(uid, 1), listSetups(uid, { status: "active" })]);
      const last = latest[0];
      const account = last ? byId.get(last.accountId) : undefined;
      const lastDay =
        last && account
          ? { account, tradingDay: last.tradingDay, trades: await listTrades(uid, { accountId: account.id, fromTradingDay: last.tradingDay, toTradingDay: last.tradingDay, limit: 100 }) }
          : null;
      if(lastDay)Object.assign(lastDay,{financialRead:await financialRead(uid,lastDay.trades,100)});
      const day = today(account ?? accounts[0]);
      return {
        title: `Before trading, ${shortDay(day)}`,
        facts: prepareSheet(profile, setups.slice(0, 8).map((s) => s.name), lastDay, day),
        account: null,
      };
    }
    case "insight":
    case "development": {
      const context = await resolveHandoff(uid, subject).catch(() => null);
      if (!context) {
        throw new SubjectNotFoundError(
          subject.kind === "insight"
            ? "That Insight isn't available any more. Open Insights to see what Vertsai found most recently."
            : "That development focus isn't available any more. Open Development to see what you're working on.",
        );
      }
      const account = context.accountId ? byId.get(context.accountId) ?? null : null;
      return { title: context.title, facts: handoffSheet(context), account };
    }
    case "open": {
      const trades = await latestTrades(uid, 20);
      return { title: "Conversation", facts: recentSheet(trades, byId, await reviewsFor(uid, trades),await financialRead(uid,trades,20)), account: null };
    }
  }
}

/* ──────────────────────────────────────────────────────────── the room ───── */

export interface Starter {
  subject: Subject;
  title: string;
  /** Real, computed detail about what this would start from. */
  detail: string;
  /** Said when the detail deserves attention, e.g. "Not reviewed". */
  flag?: string;
}

export interface RoomStarters {
  trade: Starter | null;
  day: Starter | null;
  week: Starter | null;
  hasTrades: boolean;
  /** One line of fact for the greeting, or null. */
  lastLine: string | null;
}

async function countTrades(uid: string, accountId: string, from: string, to: string): Promise<number> {
  if (!isSafeRecordId(uid)) return 0;
  const base = getAdminDb().collection("users").doc(uid).collection("trades").where("accountId", "==", accountId);
  const query = from === to ? base.where("tradingDay", "==", from) : base.where("tradingDay", ">=", from).where("tradingDay", "<=", to);
  const snapshot = await query.count().get();
  return snapshot.data().count;
}

export async function roomStarters(uid: string): Promise<RoomStarters> {
  const [trades, accounts] = await Promise.all([latestTrades(uid, 6), listAccounts(uid)]);
  const latest = trades[0];
  const account = latest ? accounts.find((a) => a.id === latest.accountId) : undefined;
  if (!latest || !account) return { trade: null, day: null, week: null, hasTrades: false, lastLine: null };

  const weekStart = weekStartOf(latest.tradingDay);
  const [review, dayCount, weekCount] = await Promise.all([
    getReview(uid, latest.id).catch(() => null),
    countTrades(uid, account.id, latest.tradingDay, latest.tradingDay),
    countTrades(uid, account.id, weekStart, addDays(weekStart, 6)),
  ]);
  const result = latest.status === "closed" ? (latest.netPnlMinor === null ? "individual result unavailable" : formatPnl(money(latest.netPnlMinor, latest.currency))) : "still open";
  const plural = (n: number) => `${n} trade${n === 1 ? "" : "s"}`;

  return {
    hasTrades: true,
    trade: {
      subject: { kind: "trade", tradeId: latest.id },
      title: "Review a trade",
      detail: `${tradeName(latest)}, ${shortDay(latest.tradingDay)}, ${result}`,
      flag: review ? undefined : "Not reviewed",
    },
    day: {
      subject: { kind: "day", accountId: account.id, tradingDay: latest.tradingDay },
      title: "Talk through a day",
      detail: `${longDay(latest.tradingDay)}, ${plural(dayCount)} on ${account.name}`,
    },
    week: {
      subject: { kind: "week", accountId: account.id, weekStart },
      title: "Reflect on a week",
      detail: `Week of ${dayMonth(weekStart)}, ${plural(weekCount)} on ${account.name}`,
    },
    lastLine: `Your last trade was ${tradeName(latest)} on ${account.name}, ${longDay(latest.tradingDay)}${review ? "." : ", and it isn't reviewed yet."}`,
  };
}

/* ───────────────────────────────────────────────── choosing another subject ───── */

export interface SubjectChoice {
  subject: Subject;
  label: string;
  detail: string;
  tone?: "gain" | "loss" | null;
  flag?: string;
}

/** Recent trades, days or weeks to start from: read only when the trader asks to choose. */
export async function subjectChoices(uid: string, kind: "trade" | "day" | "week"): Promise<SubjectChoice[]> {
  const [trades, accounts] = await Promise.all([latestTrades(uid, kind === "trade" ? 25 : 80), listAccounts(uid)]);
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const known = trades.filter((t) => byId.has(t.accountId));

  if (kind === "trade") {
    return known.map((t) => ({
      subject: { kind: "trade", tradeId: t.id },
      label: `${tradeName(t)}, ${shortDay(t.tradingDay)}`,
      detail: byId.get(t.accountId)!.name,
      flag: t.status === "closed" ? (t.netPnlMinor === null ? "individual result unavailable" : formatPnl(money(t.netPnlMinor, t.currency))) : "Open",
      tone: t.status === "closed" && t.netPnlMinor !== null ? (t.netPnlMinor > 0 ? "gain" : t.netPnlMinor < 0 ? "loss" : null) : null,
    }));
  }

  const groups = new Map<string, { accountId: string; key: string; trades: Trade[] }>();
  for (const t of known) {
    const key = kind === "day" ? t.tradingDay : weekStartOf(t.tradingDay);
    const id = `${t.accountId}:${key}`;
    if (!groups.has(id)) groups.set(id, { accountId: t.accountId, key, trades: [] });
    groups.get(id)!.trades.push(t);
  }
  const ordered = [...groups.values()].sort((a, b) => b.key.localeCompare(a.key));
  /* Read to the limit, the oldest group may be missing trades from before the cut: leave it out rather than show a partial total. */
  if (trades.length >= 80 && ordered.length > 1) ordered.pop();
  return ordered
    .slice(0, 20)
    .map((g) => {
      const account = byId.get(g.accountId)!;
      const closed = g.trades.filter((t) => t.status === "closed");
      const known = closed.every(t=>t.netPnlMinor !== null);
      const sum = known ? closed.reduce((s,t)=>s+t.netPnlMinor!,0) : null;
      const net = sum !== null && Number.isSafeInteger(sum) ? sum : null;
      const subject: Subject =
        kind === "day" ? { kind: "day", accountId: g.accountId, tradingDay: g.key } : { kind: "week", accountId: g.accountId, weekStart: g.key };
      return {
        subject,
        label: kind === "day" ? longDay(g.key) : `Week of ${dayMonth(g.key)}`,
        detail: `${account.name}, ${g.trades.length} trade${g.trades.length === 1 ? "" : "s"}`,
        flag: closed.length ? net === null ? "financial outcomes unavailable" : formatPnl(money(net, account.currency)) : undefined,
        tone: closed.length && net !== null ? (net > 0 ? "gain" : net < 0 ? "loss" : null) : null,
      };
    });
}
