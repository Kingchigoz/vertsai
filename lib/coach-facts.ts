/**
 * What Vertsai tells the coach: the fact sheet a conversation starts from.
 *
 * Every number here is computed by Vertsai from the trader's own records, formatted the
 * way the rest of the product formats it, and handed over as finished text. The coach (and
 * the language model behind it) interprets these; it is never asked to add, average or
 * count anything itself.
 *
 * Money is only ever summed within one account, in that account's currency, and each
 * account is labelled with what its capital is: an evaluation's profit is qualification
 * progress, not earnings, and a coach that cannot tell the two apart would coach wrongly.
 *
 * Pure: the caller reads the records (lib/firestore/coach-context) and passes them in.
 */

import { FOCUS_AREAS, type CoachProfile, type FocusId } from "./coach.ts";
import {
  SCOPE_ACCOUNTS_MAX,
  SCOPE_NAME_MAX,
  addDays,
  dayMonth,
  longDay,
  shortDay,
  type AccountScope,
  type FactRow,
  type FactSection,
  type FactSheet,
  type ScopeAccount,
  type Subject,
} from "./coach-room.ts";
import { CAPITAL_KIND_LABELS, CAPITAL_KIND_MEANING, type TradingAccount } from "./trading/accounts.ts";
import { formatPrice, formatQuantity } from "./trading/formatting.ts";
import {tradeFinancialCoverage, type FinancialCoverage} from "./trading/financial-coverage.ts";
import type {FinancialGroupRecord} from "./trading/financial-knowledge.ts";
import { formatPnl, money } from "./trading/money.ts";
import { ADHERENCE_LABELS, EXECUTION_LABELS, REVIEW_FACTOR_LABELS, type TradeReview } from "./trading/review.ts";
import { civilTimeAt } from "./trading/trading-day.ts";
import type { Trade } from "./trading/trades.ts";

import { JOURNAL_FIELDS, JOURNAL_FIELD_LABELS, MAX_JOURNAL_TEXT, type TradeJournalContent } from "./trading/trade-journal.ts";

export type JournalLookup = ReadonlyMap<string, TradeJournalContent>;
export type ReviewLookup = ReadonlyMap<string, TradeReview>;

export type FactAccount = Pick<TradingAccount, "id" | "name" | "capitalKind" | "currency" | "timezone">;
export type FactTrade = Pick<
  Trade,
  | "id"
  | "accountId"
  | "symbol"
  | "direction"
  | "status"
  | "quantity"
  | "avgEntry"
  | "avgExit"
  | "openedAt"
  | "closedAt"
  | "tradingDay"
  | "netPnlMinor"
  | "feesTotalMinor"
  | "currency"
  | "market"
  | "instrument"
  | "setup"
  | "financial"
>;

const tone = (minor: number | null): FactRow["tone"] => (minor === null ? null : minor > 0 ? "gain" : minor < 0 ? "loss" : null);

/* Every row says where it comes from (lib/coach-room EvidenceSource): what Vertsai computed, one record, or the trader's own words. */
const computed = (label: string, value: string, rowTone: FactRow["tone"] = null): FactRow => ({ label, value, tone: rowTone, source: "computed" });
const record = (label: string, value: string, rowTone: FactRow["tone"] = null): FactRow => ({ label, value, tone: rowTone, source: "record" });
const said = (label: string, value: string): FactRow => ({ label, value, source: "trader" });
const pnl = (minor: number | null, currency: string) => minor === null ? "financial result unavailable" : formatPnl(money(minor, currency));
const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/** "Apex 50K (Evaluation)". */
export function accountLabel(account: Pick<FactAccount, "name" | "capitalKind">): string {
  return `${account.name} (${CAPITAL_KIND_LABELS[account.capitalKind]})`;
}

export function accountRows(account: FactAccount): FactRow[] {
  return [
    record("Account", accountLabel(account)),
    record("Capital", CAPITAL_KIND_MEANING[account.capitalKind]),
  ];
}

/** "09:42", in the account's own timezone. */
export function clock(instant: string, timeZone: string): string {
  const time = civilTimeAt(new Date(instant), timeZone);
  return `${String(time.hour).padStart(2, "0")}:${String(time.minute).padStart(2, "0")}`;
}

/** "MNQ long". */
export function tradeName(trade: Pick<FactTrade, "symbol" | "direction">): string {
  return `${trade.symbol} ${trade.direction}`;
}

/* ──────────────────────────────────────────────────────────── tallies ───── */

export interface Tally {
  closed: FactTrade[];
  open: number;
  wins: number | null;
  losses: number | null;
  flat: number | null;
  netMinor: number | null;
  knownOutcomes: number;
  best: FactTrade | null;
  worst: FactTrade | null;
}

/** Closed trades only carry a result; one account, so one currency. */
export function tally(trades: readonly FactTrade[]): Tally {
  const closed = trades.filter((t) => t.status === "closed");
  const complete = closed.every(t => t.netPnlMinor !== null && Number.isSafeInteger(t.netPnlMinor));
  let best: FactTrade | null = null;
  let worst: FactTrade | null = null;
  for (const t of complete ? closed : []) {
    if (t.netPnlMinor === null) continue;
    if (t.netPnlMinor > 0 && (!best || t.netPnlMinor > best.netPnlMinor!)) best = t;
    if (t.netPnlMinor < 0 && (!worst || t.netPnlMinor < worst.netPnlMinor!)) worst = t;
  }
  return {
    closed,
    open: trades.length - closed.length,
    wins: complete ? closed.filter((t) => t.netPnlMinor! > 0).length : null,
    losses: complete ? closed.filter((t) => t.netPnlMinor! < 0).length : null,
    flat: complete ? closed.filter((t) => t.netPnlMinor === 0).length : null,
    netMinor: complete ? safeNet(closed) : null,
    knownOutcomes: closed.filter(t => t.netPnlMinor !== null).length,
    best,
    worst,
  };
}

function safeNet(trades: readonly FactTrade[]): number | null {
  let net=0; for(const t of trades){if(t.netPnlMinor === null)return null; net+=t.netPnlMinor;if(!Number.isSafeInteger(net))return null;} return net;
}

/** How the trader answered their reviews: adherence and the factors they recorded, counted. */
export function reviewRows(trades: readonly FactTrade[], reviews: ReviewLookup): { rows: FactRow[]; reviewed: number } {
  const found = trades.flatMap((t) => (reviews.has(t.id) ? [reviews.get(t.id)!] : []));
  const rows: FactRow[] = [computed("Reviewed", `${found.length} of ${plural(trades.length, "trade")}`)];
  if (found.length === 0) return { rows, reviewed: 0 };

  const adherence = (["yes", "partly", "no"] as const)
    .map((answer) => [answer, found.filter((r) => r.adherence === answer).length] as const)
    .filter(([, count]) => count > 0)
    .map(([answer, count]) => `${count} ${ADHERENCE_LABELS[answer].toLowerCase()}`);
  rows.push(computed("Followed the plan, by their own answers", adherence.join(", ")));

  const execution = (["clean", "okay", "poor"] as const)
    .map((answer) => [answer, found.filter((r) => r.execution === answer).length] as const)
    .filter(([, count]) => count > 0)
    .map(([answer, count]) => `${count} ${EXECUTION_LABELS[answer].toLowerCase()}`);
  rows.push(computed("Execution, by their own answers", execution.join(", ")));

  const factors = factorCounts(found);
  if (factors.length) rows.push(computed("Recorded in reviews", factors.slice(0, 5).map(([label, n]) => `${label} (${n})`).join(", ")));
  return { rows, reviewed: found.length };
}

/** Review factors, most recorded first. "None" is an answer about the others, so it is not counted. */
export function factorCounts(reviews: readonly Pick<TradeReview, "factors">[]): [string, number][] {
  const counts = new Map<string, number>();
  for (const review of reviews) {
    for (const factor of review.factors) {
      if (factor === "none") continue;
      counts.set(factor, (counts.get(factor) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([factor, n]) => [REVIEW_FACTOR_LABELS[factor as keyof typeof REVIEW_FACTOR_LABELS], n]);
}

export function resultRows(t: Tally, currency: string, coverage?: FinancialCoverage): FactRow[] {
  const rows: FactRow[] = [];
  if (t.closed.length) {
    const net=coverage?coverage.totalMinor:t.netMinor;
    rows.push(computed("Net result", pnl(net, currency), tone(net)));
    if(coverage?.groupCount)rows.push(computed("Combined result basis", `${coverage.groupCoveredTrades} trades covered by ${coverage.groupCount} combined result${coverage.groupCount===1?"":"s"}, counted once. Individual outcomes remain unavailable.`));
    if (t.wins === null || t.losses === null) {
      rows.push(computed("Closed trades", String(t.closed.length)), computed("Financial coverage", `${t.knownOutcomes} of ${t.closed.length} individual outcomes known. Full outcome metrics unavailable. Do not infer missing costs or allocate combined results.`));
      if (t.open) rows.push(computed("Still open", plural(t.open, "trade")));
      return rows;
    }
    const split = [`${t.wins} won`, `${t.losses} lost`];
    if (t.flat) split.push(`${t.flat} flat`);
    rows.push(computed("Closed trades", `${t.closed.length} (${split.join(", ")})`));
    if (t.best) rows.push(computed("Largest win", `${tradeName(t.best)}, ${pnl(t.best.netPnlMinor, currency)}`, "gain"));
    if (t.worst) rows.push(computed("Largest loss", `${tradeName(t.worst)}, ${pnl(t.worst.netPnlMinor, currency)}`, "loss"));
  }
  if (t.open) rows.push(computed("Still open", plural(t.open, "trade")));
  return rows;
}

/**
 * The result split by how the trader answered "did you follow your plan?" in their reviews,
 * plus the trades with no answer. One account, one currency, summed by the same tally as every
 * other total here, from each trade's own stored result.
 *
 * This is the subtotal a coach reaches for ("your planned trades were green; the impulsive one
 * turned the day"), so Vertsai works it out rather than leaving the model to add rows up. The
 * grouping is the trader's own answer, not Vertsai's judgement, and the label says so. Nothing
 * is shown when no trade in the range has a review: there is no split to report.
 */
export function planRows(trades: readonly FactTrade[], reviews: ReviewLookup, currency: string): FactRow[] {
  if (!trades.some((trade) => reviews.has(trade.id))) return [];
  const groups: [string, FactTrade[]][] = [
    ...(["yes", "partly", "no"] as const).map((answer) => [`Answered "${ADHERENCE_LABELS[answer]}"`, trades.filter((trade) => reviews.get(trade.id)?.adherence === answer)] as [string, FactTrade[]]),
    ["Not reviewed", trades.filter((trade) => !reviews.has(trade.id))],
  ];
  return groups
    .filter(([, group]) => group.length > 0)
    .map(([label, group]) => {
      const t = tally(group);
      const parts = [plural(group.length, "trade")];
      if (t.closed.length) parts.push(pnl(t.netMinor, currency));
      if (t.open) parts.push(`${t.open} still open`);
      return computed(label, parts.join(", "), t.closed.length ? tone(t.netMinor) : null);
    });
}

/* ─────────────────────────────────────────────────────────────── a trade ───── */

export function tradeSheet(trade: FactTrade, account: FactAccount, review: TradeReview | null, setupName: string | null, journals: JournalLookup): FactSheet {
  const rows: FactRow[] = [
    record("Instrument", trade.symbol),
    record("Direction", trade.direction === "long" ? "Long" : "Short"),
    record("Trading day", longDay(trade.tradingDay)),
    record("Opened", clock(trade.openedAt, account.timezone)),
  ];
  if (trade.closedAt) rows.push(record("Closed", clock(trade.closedAt, account.timezone)));
  rows.push(record("Quantity", formatQuantity(trade.quantity)), record("Average entry", formatPrice(trade.avgEntry, trade.market, trade.instrument)));
  if (trade.avgExit) rows.push(record("Average exit", formatPrice(trade.avgExit, trade.market, trade.instrument)));
  if (trade.status === "closed") {
    /* The trade engine's own result: gross less every fee, computed from the fills (lib/trading/performance). */
    rows.push(computed("Net result", pnl(trade.netPnlMinor, trade.currency), tone(trade.netPnlMinor)));
    if (trade.feesTotalMinor === null) rows.push(record("Fees", "Unavailable; do not infer as zero"));
    if (trade.financial) rows.push(record("Financial basis", trade.financial.effectiveNet.state === "known" ? trade.financial.effectiveNet.basis : `${trade.financial.effectiveNet.reason}; individual result unavailable`), record("Combined result", trade.financial.groupRef ? "Group-only evidence; no individual allocation" : trade.financial.originalGroupRef ? "Historical invalidated combined result" : "No active combined result"));
    if (trade.feesTotalMinor) rows.push(computed("Fees", formatPnl(money(trade.feesTotalMinor, trade.currency)).replace(/^\+/u, "")));
  } else {
    rows.push(record("Status", "Still open"));
  }
  rows.push(record("Playbook setup", setupName ?? "None recorded"));

  const sections: FactSection[] = [{ title: "The trade", rows }, { title: "Where", rows: accountRows(account) }];
  const gaps: string[] = [];

  if (review) {
    const reviewRowsList: FactRow[] = [
      said("Followed the plan", ADHERENCE_LABELS[review.adherence]),
      said("Execution", EXECUTION_LABELS[review.execution]),
    ];
    const factors = review.factors.filter((f) => f !== "none").map((f) => REVIEW_FACTOR_LABELS[f]);
    reviewRowsList.push(said("What got in the way", factors.length ? factors.join(", ") : "Nothing, they said"));
    if (review.wentWell) reviewRowsList.push(said("What went well", review.wentWell));
    if (review.differently) reviewRowsList.push(said("Would do differently", review.differently));
    if (review.mindset) reviewRowsList.push(said("Mindset", review.mindset));
    sections.push({ title: "Their review", rows: reviewRowsList });
  } else {
    gaps.push("This trade hasn't been reviewed in Vertsai yet.");
  }

  const journal = journalEvidence(trade.id, journals);
  if (journal.rows.length) sections.push({ title: "Their journal", rows: journal.rows });
  if (journal.gap) gaps.push(journal.gap);

  return { headline: `${tradeName(trade)}, ${shortDay(trade.tradingDay)}, ${account.name}`, sections, gaps };
}

/** Lookup membership distinguishes a successful empty read from evidence never loaded. */
export function journalEvidence(tradeId: string, journals: JournalLookup): { rows: FactRow[]; gap: string | null } {
  if (!journals.has(tradeId)) return { rows: [], gap: "Journal was not loaded for this trade" };
  const entry = journals.get(tradeId);
  const rows: FactRow[] = [];
  for (const field of JOURNAL_FIELDS) {
    const text = entry?.[field]?.trim();
    if (text) rows.push(said(JOURNAL_FIELD_LABELS[field], text.slice(0, MAX_JOURNAL_TEXT)));
  }
  return { rows, gap: rows.length ? null : "No journal entry for this trade yet" };
}

/* ───────────────────────────────────────────────────────────────── a day ───── */

/**
 * Setup names by id, for naming a trade's setup in the evidence. A trade only stores the id; a
 * name that cannot be found is said as "a playbook setup" rather than guessed.
 */
export type SetupNames = ReadonlyMap<string, string>;

export interface FinancialFactRead {groups?: ReadonlyMap<string,FinancialGroupRecord>;dataComplete?:boolean;groupReadUnavailable?:boolean}
function boundedFinancialCoverage(trades:readonly FactTrade[],account:FactAccount,read:FinancialFactRead|undefined,day?:string){
 return read?tradeFinancialCoverage(trades,{currency:account.currency,accountId:account.id,scope:day?"day":"bounded",day,groups:read.groups,dataComplete:read.dataComplete,groupReadUnavailable:read.groupReadUnavailable}):undefined;
}

export function daySheet(account: FactAccount, tradingDay: string, trades: readonly FactTrade[], reviews: ReviewLookup, setupNames: SetupNames = new Map(), financialRead?:FinancialFactRead): FactSheet {
  const day = trades.filter((t) => t.accountId === account.id && t.tradingDay === tradingDay);
  const headline = `${longDay(tradingDay)}, ${account.name}`;
  if (day.length === 0) {
    return { headline, sections: [{ title: "Where", rows: accountRows(account) }], gaps: ["No trades are recorded on this day."] };
  }
  const t = tally(day);
  /* By the instant each was opened: stored instants are not all written alike, so never by string. */
  const ordered = [...day].sort((a, b) => Date.parse(a.openedAt) - Date.parse(b.openedAt));
  const reviewedCount = day.filter((trade) => reviews.has(trade.id)).length;
  /* Which ones lack a review is only worth saying line by line when some have one. */
  const markMissing = reviewedCount > 0 && reviewedCount < day.length;
  /*
   * Each trade carries its own setup and its own review answers, so the coach never has to match
   * the day's review counts to a trade itself.
   */
  const log: FactRow[] = ordered.map((trade) => {
    const review = reviews.get(trade.id);
    const factors = review ? review.factors.filter((f) => f !== "none").map((f) => REVIEW_FACTOR_LABELS[f].toLowerCase()) : [];
    const marks = [
      trade.setup ? `setup: ${setupNames.get(trade.setup.setupId) ?? "a playbook setup"}` : "no setup",
      review ? `followed the plan: ${ADHERENCE_LABELS[review.adherence].toLowerCase()}, they said` : null,
      factors.length ? `what got in the way: ${factors.join(", ")}, they said` : null,
      markMissing && !review ? "not reviewed" : null,
    ].filter(Boolean);
    return record(
      clock(trade.openedAt, account.timezone),
      trade.status === "closed" ? [`${tradeName(trade)}, ${pnl(trade.netPnlMinor, trade.currency)}`, ...marks].join(", ") : `${tradeName(trade)}, still open`,
    );
  });
  const reviewed = reviewRows(day, reviews);
  const byPlan = planRows(day, reviews, account.currency);
  return {
    headline,
    sections: [
      { title: "The day", rows: [computed("Trades", plural(day.length, "trade")), ...resultRows(t, account.currency,boundedFinancialCoverage(day,account,financialRead,tradingDay))] },
      ...(byPlan.length ? [{ title: "Result by their plan answers", rows: byPlan }] : []),
      { title: "In order", rows: log },
      { title: "Their reviews", rows: reviewed.rows },
      { title: "Where", rows: accountRows(account) },
    ],
    gaps: reviewed.reviewed < day.length ? [`${plural(day.length - reviewed.reviewed, "trade")} from this day ${day.length - reviewed.reviewed === 1 ? "has" : "have"} no review.`] : [],
  };
}

/* ──────────────────────────────────────────────────────────────── a week ───── */

export function weekSheet(account: FactAccount, weekStart: string, trades: readonly FactTrade[], reviews: ReviewLookup, financialRead?:FinancialFactRead): FactSheet {
  const weekEnd = addDays(weekStart, 6);
  const week = trades.filter((t) => t.accountId === account.id && t.tradingDay >= weekStart && t.tradingDay <= weekEnd);
  const headline = `Week of ${dayMonth(weekStart)}, ${account.name}`;
  if (week.length === 0) {
    return { headline, sections: [{ title: "Where", rows: accountRows(account) }], gaps: ["No trades are recorded in this week."] };
  }
  const t = tally(week);
  const days = [...new Set(week.map((trade) => trade.tradingDay))].sort();
  const byDay: FactRow[] = days.map((day) => {
    const own=week.filter((trade)=>trade.tradingDay===day), d={...tally(own)};
    const coverage=boundedFinancialCoverage(own,account,financialRead,day);if(coverage)d.netMinor=coverage.totalMinor;
    return computed(shortDay(day), `${plural(d.closed.length + d.open, "trade")}${d.closed.length ? `, ${pnl(d.netMinor, account.currency)}` : ""}`, d.closed.length ? tone(d.netMinor) : null);
  });
  const reviewed = reviewRows(week, reviews);
  const byPlan = planRows(week, reviews, account.currency);
  return {
    headline,
    sections: [
      {
        title: "The week",
        rows: [
          record("Dates", `${shortDay(weekStart)} to ${shortDay(weekEnd)}`),
          computed("Days traded", String(days.length)),
          computed("Trades", plural(week.length, "trade")),
          ...resultRows(t, account.currency,boundedFinancialCoverage(week,account,financialRead)),
        ],
      },
      ...(byPlan.length ? [{ title: "Result by their plan answers", rows: byPlan }] : []),
      { title: "Day by day", rows: byDay },
      { title: "Their reviews", rows: reviewed.rows },
      { title: "Where", rows: accountRows(account) },
    ],
    gaps: [],
  };
}

/* ─────────────────────────────────────────────────────────── a focus area ───── */

/**
 * One of the areas the trader asked for help with, against their recent reviews. Counts
 * only, across every account: no money, because different accounts' money is never added.
 */
export function focusSheet(focus: FocusId, trades: readonly FactTrade[], reviews: ReviewLookup): FactSheet {
  const area = FOCUS_AREAS.find((a) => a.id === focus)!;
  const headline = `Working on ${area.phrase}`;
  if (trades.length === 0) {
    return { headline, sections: [], gaps: ["No trades are recorded yet, so there is no history to look at."] };
  }
  const reviewed = reviewRows(trades, reviews);
  const days = [...new Set(trades.map((t) => t.tradingDay))].sort();
  return {
    headline,
    sections: [
      {
        title: `Their last ${plural(trades.length, "trade")}`,
        rows: [record("Between", `${shortDay(days[0])} and ${shortDay(days.at(-1)!)}`), ...reviewed.rows],
      },
    ],
    gaps: reviewed.reviewed === 0 ? ["None of these trades has a review, so there is nothing recorded about how they went."] : [],
  };
}

/* ──────────────────────────────────────────────────────── before trading ───── */

export interface LastDay {
  account: FactAccount;
  tradingDay: string;
  trades: readonly FactTrade[];
  financialRead?:FinancialFactRead;
}

export function prepareSheet(
  profile: Pick<CoachProfile, "focus">,
  setups: readonly string[],
  lastDay: LastDay | null,
  today: string,
): FactSheet {
  const sections: FactSection[] = [];
  const focus = profile.focus.map((id) => FOCUS_AREAS.find((a) => a.id === id)!.label);
  sections.push({
    title: "What they're working on",
    rows: [said("Coaching focus", focus.join(", "))],
  });
  if (setups.length) sections.push({ title: "Their playbook", rows: [record("Active setups", setups.join(", "))] });
  const gaps: string[] = [];
  if (lastDay) {
    const t = tally(lastDay.trades);
    sections.push({
      title: "Last trading day",
      rows: [
        record("Day", longDay(lastDay.tradingDay)),
        computed("Trades", plural(lastDay.trades.length, "trade")),
        ...resultRows(t, lastDay.account.currency,boundedFinancialCoverage(lastDay.trades,lastDay.account,lastDay.financialRead,lastDay.tradingDay)),
        record("Account", accountLabel(lastDay.account)),
      ],
    });
  } else {
    gaps.push("No trades are recorded yet.");
  }
  return { headline: `Before trading, ${shortDay(today)}`, sections, gaps };
}

/* ──────────────────────────────────────────────────── an open conversation ───── */

/**
 * The background an open conversation starts with: the most recent trades, grouped by
 * account so money is never added across them, and how they were reviewed. Commitments are
 * not repeated here: they sit beside every conversation, and the coach is given them apart.
 */
export function recentSheet(
  trades: readonly FactTrade[],
  accounts: ReadonlyMap<string, FactAccount>,
  reviews: ReviewLookup,
  financialRead?:FinancialFactRead,
): FactSheet {
  const sections: FactSection[] = [];
  const gaps: string[] = [];
  if (trades.length === 0) {
    gaps.push("No trades are recorded yet.");
  } else {
    const days = [...new Set(trades.map((t) => t.tradingDay))].sort();
    for (const accountId of [...new Set(trades.map((t) => t.accountId))]) {
      const account = accounts.get(accountId);
      if (!account) continue;
      const own = trades.filter((t) => t.accountId === accountId);
      sections.push({
        title: accountLabel(account),
        rows: [computed("Trades", plural(own.length, "trade")), ...resultRows(tally(own), account.currency,boundedFinancialCoverage(own,account,financialRead))],
      });
    }
    sections.unshift({
      title: `Their last ${plural(trades.length, "trade")}`,
      rows: [record("Between", `${shortDay(days[0])} and ${shortDay(days.at(-1)!)}`), ...reviewRows(trades, reviews).rows],
    });
  }
  return { headline: "Recent trading", sections, gaps };
}

/* ───────────────────────────────────────────────────────── account scope ───── */

type ScopeSource = Pick<TradingAccount, "id" | "name" | "status">;

/** Id and display name only (lib/coach-room ScopeAccount): nothing else is needed to choose an account. */
function scopeAccount(account: ScopeSource): ScopeAccount {
  return { id: account.id, name: account.name.replace(/\s+/gu, " ").trim().slice(0, SCOPE_NAME_MAX) };
}

/**
 * Which account a new conversation is about (lib/coach-room AccountScope), from records only.
 *
 * `subjectAccount` is the account the subject itself resolved to beneath the trader's uid: the
 * trade's own account, or the account a day or week names. A subject about one account is
 * always scoped to it. Anything else is scoped to the trader's only account when they have
 * exactly one, and is trader-wide otherwise: their accounts by name, active ones first, at most
 * SCOPE_ACCOUNTS_MAX, the rest counted.
 */
export function accountScopeFor(subject: Subject, subjectAccount: ScopeSource | null, accounts: readonly ScopeSource[]): AccountScope {
  if ((subject.kind === "trade" || subject.kind === "day" || subject.kind === "week" || subject.kind === "insight" || subject.kind === "development") && subjectAccount) {
    return { kind: "account", basis: subject.kind, account: scopeAccount(subjectAccount) };
  }
  if (accounts.length === 1) return { kind: "account", basis: "only", account: scopeAccount(accounts[0]) };
  const ordered = [...accounts.filter((a) => a.status !== "archived"), ...accounts.filter((a) => a.status === "archived")];
  return { kind: "trader-wide", accounts: ordered.slice(0, SCOPE_ACCOUNTS_MAX).map(scopeAccount), total: accounts.length };
}
