/**
 * Trading memory: the evidence Vertsai computes when a trader asks the coach about trading beyond
 * the conversation's own evidence (lib/coach-memory-intent decides what; lib/firestore/coach-memory
 * reads it).
 *
 * Every figure is computed here, from one account's own trades, with the same helpers the fact
 * sheets use (lib/coach-facts tally, resultRows, planRows, reviewRows) and the same win rate and
 * weekday definitions as the rest of Vertsai (lib/trading/performance winRate,
 * lib/trading/account-analytics weekdayPerformance). The coach interprets; it is never handed a
 * raw history to search, and never asked to add, compare or count anything itself: a comparison
 * arrives with its changes already worked out, a sequence question with its occurrences already
 * found and counted.
 *
 * Bounded: a sheet lists at most a few dozen rows, whatever the history holds. Honest: a read
 * that could not cover everything asked for says so, in the sheet's gaps, with what it did cover.
 *
 * Pure: the caller reads the records and passes them in.
 */

import {
  accountLabel,
  accountRows,
  clock,
  planRows,
  resultRows,
  reviewRows,
  tally,
  tradeName,
  type FactAccount,
  type FactTrade,
  type ReviewLookup,
  type SetupNames,
} from "./coach-facts.ts";
import { describePeriod, type MemoryRequest, type Period } from "./coach-memory-intent.ts";
import { dayMonth, shortDay, weekStartOf, type FactRow, type FactSection, type FactSheet } from "./coach-room.ts";
import { tradeFinancialCoverage } from "./trading/financial-coverage.ts";
import { WEEKDAYS, weekdayPerformance } from "./trading/account-analytics.ts";
import { CAPITAL_KIND_LABELS } from "./trading/accounts.ts";
import { formatPnl, money } from "./trading/money.ts";
import { winRate } from "./trading/performance.ts";
import { ADHERENCE_LABELS, REVIEW_FACTOR_LABELS } from "./trading/review.ts";

/** The most trades read for one span. Past it the read is partial, and the sheet says so. */
export const MEMORY_TRADES_MAX = 400;
/** Reviews are read one by one, so only for a span this small; above it the sheet says they were not read. */
export const MEMORY_REVIEWS_MAX = 40;
/** At most this many sequence occurrences are listed one by one; all of them are counted. */
export const OCCURRENCES_LISTED = 8;
/** Trades listed one by one in a summary, when there are no more than this. */
const LISTED_TRADES_MAX = 12;
const DAY_ROWS_MAX = 25;
const GROUP_ROWS_MAX = 6;

export const MEMORY_HEADLINE = "Trading history";

/** What one read returned: the trades, whether that was all of them, and how many there are in all when it was not. */
type FinancialRead = {groups?: ReadonlyMap<string, import("./trading/financial-knowledge.ts").FinancialGroupRecord>; groupReadUnavailable?: boolean; complete?: boolean};

export interface SpanRead {
  trades: FactTrade[];
  complete: boolean;
  /** Counted by Firestore when the read stopped short; null when it is not known. */
  total: number | null;
  groups?: FinancialRead["groups"];
  groupReadUnavailable?: boolean;
}

export interface MemoryInputs {
  account: FactAccount;
  /** Both accounts, in order, for a two-account comparison; `account` is the first. One read each. */
  accounts?: [FactAccount, FactAccount];
  request: MemoryRequest;
  /** One per period for a comparison, otherwise one. Already filtered to the account. */
  reads: SpanRead[];
  reviews: ReviewLookup;
  /** False when reviews were not read (too many trades); the sheet says so. */
  reviewsRead: boolean;
  setupNames: SetupNames;
}

const computed = (label: string, value: string, tone: FactRow["tone"] = null): FactRow => ({ label, value, tone, source: "computed" });
const record = (label: string, value: string): FactRow => ({ label, value, tone: null, source: "record" });
const pnl = (minor: number | null, currency: string) => minor === null ? "financial result unavailable" : formatPnl(money(minor, currency));
const tone = (minor: number | null): FactRow["tone"] => (minor === null ? null : minor > 0 ? "gain" : minor < 0 ? "loss" : null);
const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
const capital = (text: string) => `${text[0].toUpperCase()}${text.slice(1)}`;
const rate = (wins: number | null, losses: number | null) => {
  if(wins === null || losses === null)return null;
  const r = winRate(wins, losses);
  return r === null ? null : Math.round(r * 100);
};

/** Only the trades the request is about: its instrument and its setup, when it names them. */
export function filterTrades(trades: readonly FactTrade[], request: Pick<MemoryRequest, "symbol" | "setup">): FactTrade[] {
  return trades.filter(
    (t) => (!request.symbol || t.symbol.toUpperCase() === request.symbol.toUpperCase()) && (!request.setup || t.setup?.setupId === request.setup.id),
  );
}

/** Oldest first, by when each was opened (the instant, never the string). */
const byOpened = (a: FactTrade, b: FactTrade) => Date.parse(a.openedAt) - Date.parse(b.openedAt);

function filterWords(request: Pick<MemoryRequest, "symbol" | "setup">): string {
  return [request.symbol ? `${request.symbol} ` : "", request.setup ? `"${request.setup.name}" ` : ""].join("");
}

function lookedAt(inputs: MemoryInputs, what: string[]): FactSection {
  const { request } = inputs;
  const rows = [...what.map((w) => record("Dates", w)), ...accountRows(inputs.account)];
  if (request.symbol) rows.push(record("Instrument", request.symbol));
  if (request.setup) rows.push(record("Playbook setup", request.setup.name));
  return { title: "What Vertsai looked at", rows };
}

/** One trade on one line: what, when, result, setup and their own plan answer. */
function tradeLine(trade: FactTrade, account: FactAccount, reviews: ReviewLookup, setupNames: SetupNames): FactRow {
  const review = reviews.get(trade.id);
  const factors = review ? review.factors.filter((f) => f !== "none").map((f) => REVIEW_FACTOR_LABELS[f].toLowerCase()) : [];
  const parts = [
    trade.status === "closed" ? `${tradeName(trade)}, ${pnl(trade.netPnlMinor, trade.currency)}` : `${tradeName(trade)}, still open`,
    trade.setup ? `setup: ${setupNames.get(trade.setup.setupId) ?? "a playbook setup"}` : "no setup",
    review ? `followed the plan: ${ADHERENCE_LABELS[review.adherence].toLowerCase()}, they said` : null,
    factors.length ? `what got in the way: ${factors.join(", ")}, they said` : null,
  ].filter(Boolean);
  return record(`${shortDay(trade.tradingDay)} ${clock(trade.openedAt, account.timezone)}`, parts.join(", "));
}

/** The span's own totals: trades, result, win rate, days traded and green days. */
function totalsRows(trades: readonly FactTrade[], currency: string, read?: FinancialRead): FactRow[] {
  const t = tally(trades);
  const coverage = financialCoverage(trades, currency, read);
  const rows = [computed("Trades", plural(trades.length, "trade")), ...resultRows(t, currency)];
  if (t.closed.length && read && trades.some(trade => trade.financial)) {
    const net = rows.find(row => row.label === "Net result");
    if (net) {net.value = pnl(coverage.totalMinor, currency);net.tone = tone(coverage.totalMinor);}
    if (coverage.groupCount) rows.push(computed("Combined result basis", `${coverage.groupCoveredTrades} trades covered by ${coverage.groupCount} combined result${coverage.groupCount === 1 ? "" : "s"}, counted once. Individual outcomes remain unavailable.`));
  }
  const r = rate(t.wins, t.losses);
  if (r !== null) rows.push(computed("Win rate", `${r}% (${t.wins} won of ${t.wins! + t.losses!} that won or lost)`));
  const days = dayTotals(trades, read);
  if (days.length) {
    const green = days.filter((d) => d.closed > 0 && d.netMinor !== null && d.netMinor > 0).length;
    rows.push(computed("Days traded", String(days.length)), computed("Days that ended green", days.some(d=>d.netMinor === null) ? "Unavailable: daily financial results incomplete" : `${green} of ${days.length}`));
  }
  return rows;
}

interface DayTotal {
  day: string;
  trades: number;
  closed: number;
  netMinor: number | null;
}

function financialCoverage(trades: readonly FactTrade[], currency: string, read?: FinancialRead, day?: string) {
  return tradeFinancialCoverage(trades, {currency, accountId: trades[0]?.accountId, scope: day ? "day" : "bounded", day, groups: read?.groups, groupReadUnavailable: read?.groupReadUnavailable, dataComplete: read?.complete ?? true});
}

function dayTotals(trades: readonly FactTrade[], read?: FinancialRead): DayTotal[] {
  const days = new Map<string, DayTotal>();
  for (const trade of trades) {
    const d = days.get(trade.tradingDay) ?? { day: trade.tradingDay, trades: 0, closed: 0, netMinor: 0 };
    d.trades += 1;
    if (trade.status === "closed") {
      d.closed += 1;
      d.netMinor = d.netMinor === null || trade.netPnlMinor === null ? null : d.netMinor + trade.netPnlMinor;
    }
    days.set(trade.tradingDay, d);
  }
  if (read && trades.some(trade => trade.financial)) for (const d of days.values()) {const own = trades.filter(t => t.tradingDay === d.day);d.netMinor = financialCoverage(own, own[0]!.currency, read, d.day).totalMinor;}
  return [...days.values()].sort((a, b) => a.day.localeCompare(b.day));
}

function timelineSection(trades: readonly FactTrade[], currency: string, read?: FinancialRead): FactSection | null {
  const days = dayTotals(trades, read);
  if (days.length < 2) return null;
  if (days.length <= DAY_ROWS_MAX) {
    return { title: "Day by day", rows: days.map((d) => computed(shortDay(d.day), `${plural(d.trades, "trade")}${d.closed ? `, ${pnl(d.netMinor, currency)}` : ""}`, d.closed ? tone(d.netMinor) : null)) };
  }
  const weeks = new Map<string, DayTotal>();
  for (const d of days) {
    const key = weekStartOf(d.day);
    const w = weeks.get(key) ?? { day: key, trades: 0, closed: 0, netMinor: 0 };
    w.trades += d.trades;
    w.closed += d.closed;
    w.netMinor = w.netMinor === null || d.netMinor === null ? null : w.netMinor + d.netMinor;
    weeks.set(key, w);
  }
  return {
    title: "Week by week",
    rows: [...weeks.values()].slice(-DAY_ROWS_MAX).map((w) => computed(`Week of ${dayMonth(w.day)}`, `${plural(w.trades, "trade")}${w.closed ? `, ${pnl(w.netMinor, currency)}` : ""}`, w.closed ? tone(w.netMinor) : null)),
  };
}

/** Results grouped by setup or by instrument, most traded first. */
function groupSection(title: string, trades: readonly FactTrade[], keyOf: (t: FactTrade) => string, currency: string, read?: FinancialRead): FactSection | null {
  const groups = new Map<string, FactTrade[]>();
  for (const trade of trades) groups.set(keyOf(trade), [...(groups.get(keyOf(trade)) ?? []), trade]);
  if (groups.size < 2) return null;
  const ordered = [...groups.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
  const rows = ordered.slice(0, GROUP_ROWS_MAX).map(([name, group]) => {
    const t = tally(group);
    const net = read ? financialCoverage(group, currency, read).totalMinor : t.netMinor;
    const parts = [plural(group.length, "trade")];
    if (t.closed.length) parts.push(t.wins === null || t.losses === null ? `${t.knownOutcomes} of ${t.closed.length} outcomes known; outcomes unavailable` : `${t.wins} won, ${t.losses} lost`, pnl(net, currency));
    return computed(name, parts.join(", "), t.closed.length ? tone(net) : null);
  });
  if (ordered.length > GROUP_ROWS_MAX) rows.push(computed("Others", `${ordered.length - GROUP_ROWS_MAX} more, not listed`));
  return { title, rows };
}

function readGaps(read: SpanRead, trades: readonly FactTrade[], what: string): string[] {
  if (read.complete) return [];
  const days = trades.map((t) => t.tradingDay).sort();
  const covered = days.length ? `, from ${shortDay(days[0])} to ${shortDay(days.at(-1)!)}` : "";
  return [`${capital(what)} has ${read.total !== null ? `${read.total} trades` : "more trades than Vertsai reads at once"}; Vertsai read only the latest ${MEMORY_TRADES_MAX}${covered}. Every figure here covers those only, not the whole of ${what}.`];
}

function reviewParts(inputs: MemoryInputs, trades: readonly FactTrade[]): { sections: FactSection[]; gaps: string[] } {
  if (!trades.length) return { sections: [], gaps: [] };
  if (!inputs.reviewsRead) return { sections: [], gaps: [`Their review answers aren't included: Vertsai reads reviews for ${MEMORY_REVIEWS_MAX} trades or fewer, and this covers ${trades.length}.`] };
  const byPlan = planRows(trades, inputs.reviews, inputs.account.currency);
  const reviewed = reviewRows(trades, inputs.reviews);
  return { sections: [...(byPlan.length ? [{ title: "Result by their plan answers", rows: byPlan }] : []), { title: "Their reviews", rows: reviewed.rows }], gaps: [] };
}

/* ───────────────────────────────────────────────────────────────── kinds ───── */

function summarySheet(inputs: MemoryInputs, period: Period): FactSheet {
  const { account, request, setupNames } = inputs;
  const read = inputs.reads[0];
  const trades = filterTrades(read.trades, request);
  const what = describePeriod(period);
  const sections: FactSection[] = [lookedAt(inputs, [what])];
  const gaps = readGaps(read, read.trades, period.label);
  if (!trades.length) {
    gaps.unshift(`No ${filterWords(request)}trades are recorded on ${account.name} for ${what}.`);
    return { headline: `${MEMORY_HEADLINE}: ${account.name}, ${period.label}`, sections, gaps };
  }
  sections.push({ title: "Result", rows: totalsRows(trades, account.currency, read) });
  const reviews = reviewParts(inputs, trades);
  sections.push(...reviews.sections.slice(0, 1));
  const timeline = timelineSection(trades, account.currency, read);
  if (timeline) sections.push(timeline);
  if (!request.setup) {
    const bySetup = groupSection("By setup", trades, (t) => (t.setup ? (setupNames.get(t.setup.setupId) ?? "A playbook setup") : "No setup"), account.currency, read);
    if (bySetup) sections.push(bySetup);
  }
  if (!request.symbol) {
    const bySymbol = groupSection("By instrument", trades, (t) => t.symbol, account.currency, read);
    if (bySymbol) sections.push(bySymbol);
  }
  if (trades.length <= LISTED_TRADES_MAX) sections.push({ title: "In order", rows: [...trades].sort(byOpened).map((t) => tradeLine(t, account, inputs.reviews, setupNames)) });
  sections.push(...reviews.sections.slice(1));
  return { headline: `${MEMORY_HEADLINE}: ${account.name}, ${period.label}`, sections, gaps: [...gaps, ...reviews.gaps] };
}

function lastTradesSheet(inputs: MemoryInputs, count: number): FactSheet {
  const { account, request, setupNames } = inputs;
  const read = inputs.reads[0];
  const trades = filterTrades(read.trades, request);
  const words = filterWords(request);
  const latest = [...trades].sort((a, b) => b.tradingDay.localeCompare(a.tradingDay) || byOpened(b, a)).slice(0, count);
  const what = `their latest ${plural(count, `${words}trade`)}`;
  const sections: FactSection[] = [lookedAt(inputs, [capital(what)])];
  const gaps: string[] = [];
  if (!latest.length) {
    gaps.push(`No ${words}trades are recorded on ${account.name}.`);
    return { headline: `${MEMORY_HEADLINE}: ${account.name}, ${what}`, sections, gaps };
  }
  if (latest.length < count) gaps.push(`Only ${plural(latest.length, `${words}trade`)} ${latest.length === 1 ? "is" : "are"} recorded on ${account.name}, fewer than the ${count} asked about.`);
  const partial = !read.complete && latest.length < count;
  if (partial) gaps.push(`Vertsai could only read part of ${account.name}'s history for this, so earlier ${words}trades may exist.`);
  const days = latest.map((t) => t.tradingDay).sort();
  sections[0].rows.splice(1, 0, record("Between", `${shortDay(days[0])} and ${shortDay(days.at(-1)!)}`));
  sections.push({ title: `Across these ${plural(latest.length, "trade")}`, rows: totalsRows(latest, account.currency, read) });
  const reviews = reviewParts(inputs, latest);
  sections.push(...reviews.sections.slice(0, 1));
  sections.push({ title: "Newest first", rows: latest.map((t) => tradeLine(t, account, inputs.reviews, setupNames)) });
  sections.push(...reviews.sections.slice(1));
  return { headline: `${MEMORY_HEADLINE}: ${account.name}, ${what}`, sections, gaps: [...gaps, ...reviews.gaps], ...(partial ? { incomplete: true } : {}) };
}

function compareSheet(inputs: MemoryInputs, periods: [Period, Period]): FactSheet {
  const { account, request } = inputs;
  const [later, earlier] = periods;
  const sets = inputs.reads.map((read) => filterTrades(read.trades, request));
  const sections: FactSection[] = [lookedAt(inputs, periods.map(describePeriod))];
  const gaps: string[] = [];
  periods.forEach((p, i) => {
    gaps.push(...readGaps(inputs.reads[i], inputs.reads[i].trades, p.label));
    if (!sets[i].length) gaps.push(`No ${filterWords(request)}trades are recorded on ${account.name} for ${describePeriod(p)}.`);
    sections.push({ title: `${capital(p.label)} (${shortDay(p.from)} to ${shortDay(p.to)})`, rows: sets[i].length ? totalsRows(sets[i], account.currency, inputs.reads[i]) : [computed("Trades", "0 trades")] });
  });
  const [a, b] = sets.map((s, i) => ({...tally(s), netMinor: financialCoverage(s, account.currency, inputs.reads[i]).totalMinor}));
  const change: FactRow[] = [
    computed("Trades", `${sets[0].length} against ${sets[1].length} (${signed(sets[0].length - sets[1].length)})`),
  ];
  if ((a.closed.length || b.closed.length) && a.netMinor !== null && b.netMinor !== null) {
    const diff = a.netMinor - b.netMinor;
    change.push(computed("Net result", `${pnl(a.netMinor, account.currency)} against ${pnl(b.netMinor, account.currency)}, a difference of ${pnl(diff, account.currency)}`, tone(diff)));
  }
  const [ra, rb] = [rate(a.wins, a.losses), rate(b.wins, b.losses)];
  if (ra !== null && rb !== null) change.push(computed("Win rate", `${ra}% against ${rb}% (${signed(ra - rb)} points)`));
  change.push(computed("Days traded", `${dayTotals(sets[0]).length} against ${dayTotals(sets[1]).length}`));
  sections.push({ title: `Change: ${later.label} against ${earlier.label}`, rows: change });
  if (inputs.reviewsRead) {
    periods.forEach((p, i) => {
      const rows = planRows(sets[i], inputs.reviews, account.currency);
      if (rows.length) sections.push({ title: `${capital(p.label)}, by their plan answers`, rows });
    });
  } else if (sets.some((s) => s.length)) {
    gaps.push(`Their review answers aren't included: Vertsai reads reviews for ${MEMORY_REVIEWS_MAX} trades or fewer, and these periods have ${sets[0].length + sets[1].length}.`);
  }
  for (const p of periods) {
    if (p.ongoing) gaps.push(`${capital(p.label)} is still in progress: it covers ${shortDay(p.from)} to ${shortDay(p.to)} so far, so it is being compared before it has finished.`);
  }
  return { headline: `${MEMORY_HEADLINE}: ${account.name}, ${later.label} against ${earlier.label}`, sections, gaps };
}

const signed = (n: number) => (n > 0 ? `+${n}` : String(n));

/** One time the trader reached `streak` losses in a row, and what followed. */
export interface Occurrence {
  /** The losing trades, in order. */
  streak: FactTrade[];
  /** The next closed trade after the streak, on any day, or null when there is none yet. */
  next: FactTrade | null;
  /** Closed trades after the streak on the same trading day as its last loss. */
  sameDay: FactTrade[];
}

/**
 * Every time `streak` closed trades in a row lost, in the order they closed. By default a run is
 * simply consecutive losing closed trades, so it carries across trading days (two losses Monday and
 * one Tuesday are three in a row). With `sameDay`, asked for as "in one day", a run never carries
 * over to the next trading day. A run longer than the streak counts once, when it reaches the
 * streak. Any closed trade that didn't lose (a win or a flat trade) ends a run. Open trades have no
 * result yet and are left out.
 */
export function lossStreaks(trades: readonly FactTrade[], streak: number, sameDay = false): Occurrence[] {
  if(trades.some(t=>t.status === "closed" && t.netPnlMinor === null)) return [];
  const closed = trades.filter((t) => t.status === "closed" && t.closedAt).sort((a, b) => Date.parse(a.closedAt!) - Date.parse(b.closedAt!) || byOpened(a, b));
  const found: Occurrence[] = [];
  let run = 0;
  closed.forEach((trade, i) => {
    const continues = !sameDay || (i > 0 && closed[i - 1].tradingDay === trade.tradingDay);
    run = trade.netPnlMinor !== null && trade.netPnlMinor < 0 ? (continues ? run : 0) + 1 : 0;
    if (run !== streak) return;
    const after = closed.slice(i + 1);
    found.push({ streak: closed.slice(i - streak + 1, i + 1), next: after[0] ?? null, sameDay: after.filter((t) => t.tradingDay === trade.tradingDay) });
  });
  return found;
}

function afterLossesSheet(inputs: MemoryInputs, streak: number, sameDay: boolean, period: Period): FactSheet {
  const { account, request } = inputs;
  const read = inputs.reads[0];
  const trades = filterTrades(read.trades, request);
  const what = describePeriod(period);
  const runWords = streak === 1 ? "a losing trade" : `${streak} losing trades in a row${sameDay ? " in one day" : ""}`;
  const sections: FactSection[] = [lookedAt(inputs, [what])];
  sections[0].rows.push(
    record(
      "What counts",
      sameDay
        ? `${capital(runWords)}: on the same trading day, in the order trades closed. A run never carries over to the next day. A run longer than ${streak} counts once. Any closed trade that didn't lose (a win or a flat trade) ends a run; open trades are left out.`
        : `${capital(runWords)}: consecutive losing closed trades in the order they closed, including across trading days. A run longer than ${streak} counts once. Any closed trade that didn't lose (a win or a flat trade) ends a run; open trades are left out. Runs are counted from the start of the dates looked at.`,
    ),
  );
  const gaps = readGaps(read, read.trades, period.label);
  if(trades.some(t=>t.status === "closed" && t.netPnlMinor === null)) return {headline:`${MEMORY_HEADLINE}: ${account.name}, after ${runWords}`, sections:[...sections,{title:"Retained trading records",rows:totalsRows(trades,account.currency,read)}],gaps:[...gaps,"Loss-streak analysis unavailable because individual financial outcomes are incomplete; no outcome is inferred."]};
  const found = lossStreaks(trades, streak, sameDay);
  const all = tally(trades);
  if (!found.length) {
    gaps.unshift(`${capital(runWords)} didn't happen on ${account.name} for ${what}${trades.length ? "" : ": no closed trades are recorded then"}.`);
    if (all.closed.length) sections.push({ title: "All closed trades in this window", rows: [computed("Closed trades", `${all.closed.length} (${all.wins} won, ${all.losses} lost${all.flat ? `, ${all.flat} flat` : ""})`)] });
    return { headline: `${MEMORY_HEADLINE}: ${account.name}, after ${runWords}`, sections, gaps };
  }
  const nexts = found.map((o) => o.next).filter((t): t is FactTrade => t !== null);
  const nextWon = nexts.filter((t) => t.netPnlMinor !== null && t.netPnlMinor > 0).length;
  const nextLost = nexts.filter((t) => t.netPnlMinor !== null && t.netPnlMinor < 0).length;
  const nextFlat = nexts.length - nextWon - nextLost;
  const stopped = found.filter((o) => o.sameDay.length === 0).length;
  const kept = found.filter((o) => o.sameDay.length > 0);
  const afterTrades = kept.flatMap((o) => o.sameDay);
  const afterTally = tally(afterTrades);
  const counted: FactRow[] = [
    computed("Times it happened", String(found.length)),
    computed("The next closed trade", `${nextWon} won, ${nextLost} lost${nextFlat ? `, ${nextFlat} flat` : ""}${found.length > nexts.length ? `, ${found.length - nexts.length} with no trade after yet` : ""}`),
    computed("Stopped trading for the day after it", `${stopped} of ${found.length} times`),
  ];
  const crossed = found.filter((o) => o.streak[0].tradingDay !== o.streak.at(-1)!.tradingDay).length;
  if (!sameDay) counted.splice(1, 0, computed("Ran across more than one trading day", `${crossed} of ${found.length} times`));
  if (kept.length) {
    counted.push(
      computed("Kept trading the same day", `${kept.length} of ${found.length} times: ${plural(afterTrades.length, "more trade")}, ${afterTally.wins} won, ${afterTally.losses} lost, ${pnl(afterTally.netMinor, account.currency)} in all`, tone(afterTally.netMinor)),
    );
  }
  const baseline = rate(all.wins, all.losses);
  counted.push(computed("For comparison, all closed trades in this window", `${all.closed.length} (${all.wins} won, ${all.losses} lost${baseline !== null ? `, a ${baseline}% win rate` : ""})`));
  sections.push({ title: `After ${runWords}`, rows: counted });
  const listed = [...found].reverse().slice(0, OCCURRENCES_LISTED).map((o) => {
    const last = o.streak.at(-1)!;
    const next = o.next
      ? `next: ${tradeName(o.next)}, ${pnl(o.next.netPnlMinor, o.next.currency)}${o.next.tradingDay === last.tradingDay ? " the same day" : ` on ${shortDay(o.next.tradingDay)}`}`
      : "no trade after it yet";
    const rest = o.sameDay.length ? `; ${plural(o.sameDay.length, "trade")} after it that day, ${pnl(tally(o.sameDay).netMinor, account.currency)}` : "; no more trades that day";
    /* Each loss carries its own day when the run crossed days, so a session boundary is never hidden. */
    const crossesDays = o.streak[0].tradingDay !== last.tradingDay;
    const losses = o.streak.map((t) => `${tradeName(t)} ${pnl(t.netPnlMinor, t.currency)}${crossesDays ? ` (${shortDay(t.tradingDay)})` : ""}`).join(", ");
    /* The run's own total, worked out here: it is the figure a coach reaches for, so the model never adds it up. */
    const together = pnl(tally(o.streak).netMinor, account.currency);
    return computed(`${shortDay(last.tradingDay)} ${clock(last.closedAt!, account.timezone)}`, `losses: ${losses}, ${together} together${crossesDays ? " across two or more days" : ""}; ${next}${rest}`);
  });
  sections.push({ title: found.length > OCCURRENCES_LISTED ? `The latest ${OCCURRENCES_LISTED} times, newest first` : "Each time, newest first", rows: listed });
  if (found.length < 3) gaps.push(`It happened only ${plural(found.length, "time")} in this window: too few to call it a pattern.`);
  return { headline: `${MEMORY_HEADLINE}: ${account.name}, after ${runWords}`, sections, gaps };
}

const WEEKDAY_PLURAL: Record<(typeof WEEKDAYS)[number], string> = { Mon: "Mondays", Tue: "Tuesdays", Wed: "Wednesdays", Thu: "Thursdays", Fri: "Fridays", Sat: "Saturdays", Sun: "Sundays" };

function weekdaySheet(inputs: MemoryInputs, period: Period): FactSheet {
  const { account, request } = inputs;
  const read = inputs.reads[0];
  const trades = filterTrades(read.trades, request);
  const what = describePeriod(period);
  const sections: FactSection[] = [lookedAt(inputs, [what])];
  const gaps = readGaps(read, read.trades, period.label);
  if (!trades.length) {
    gaps.unshift(`No ${filterWords(request)}trades are recorded on ${account.name} for ${what}.`);
    return { headline: `${MEMORY_HEADLINE}: ${account.name}, by day of the week`, sections, gaps };
  }
  const days = dayTotals(trades, read);
  /* The account's own weekday definition (Calendar's): the trading day's civil date, Monday first. */
  const byWeekday = weekdayPerformance(days.map((d) => ({ tradingDay: d.day, trades: d.trades, netPnlMinor: d.netMinor })));
  const rows = byWeekday
    .filter((w) => !w.untraded)
    .map((w) => {
      const own = trades.filter((t) => WEEKDAYS[(new Date(`${t.tradingDay}T00:00:00Z`).getUTCDay() + 6) % 7] === w.day);
      const t = tally(own);
      const traded = days.filter((d) => own.some((o) => o.tradingDay === d.day)).length;
      const r = rate(t.wins, t.losses);
      return computed(
        WEEKDAY_PLURAL[w.day],
        `${plural(traded, "day")} traded, ${plural(w.trades, "trade")}${t.closed.length ? (t.wins === null || t.losses === null ? `; ${t.knownOutcomes} of ${t.closed.length} outcomes known, financial comparisons unavailable` : ` (${t.wins} won, ${t.losses} lost${r !== null ? `, ${r}% win rate` : ""}), ${pnl(w.netPnlMinor, account.currency)}`) : ""}`,
        t.closed.length ? tone(w.netPnlMinor) : null,
      );
    });
  sections.push({ title: "By day of the week", rows }, { title: "Across the window", rows: totalsRows(trades, account.currency, read) });
  if (days.length < 10) gaps.push(`Only ${plural(days.length, "day")} traded in this window, so each weekday rests on very few days.`);
  return { headline: `${MEMORY_HEADLINE}: ${account.name}, by day of the week`, sections, gaps };
}

/** The evidence for one request, for one account. */
/**
 * The evidence for one request. A sheet built from a read that stopped at its bound is marked
 * incomplete (lib/coach-room FactSheet), so it can never be shown to the coach as complete.
 */
export function memorySheet(inputs: MemoryInputs): FactSheet {
  const sheet = buildSheet(inputs);
  /* "The latest N" decides for itself: older trades existing beyond them is what was asked, not a gap. */
  if (inputs.request.analysis === "last-trades") return sheet;
  return inputs.reads.some((read) => !read.complete) ? { ...sheet, incomplete: true } : sheet;
}

function buildSheet(inputs: MemoryInputs): FactSheet {
  const { request } = inputs;
  switch (request.analysis) {
    case "summary":
      return summarySheet(inputs, request.period);
    case "last-trades":
      return lastTradesSheet(inputs, request.count);
    case "compare":
      return compareSheet(inputs, request.periods);
    case "after-losses":
      return afterLossesSheet(inputs, request.streak, request.sameDay, request.period);
    case "weekday":
      return weekdaySheet(inputs, request.period);
    case "accounts":
      return accountsSheet(inputs, request.period);
  }
}

/**
 * Two accounts over the same dates, side by side. Each account's figures are computed from its own
 * trades alone, in its own currency, under its own heading; nothing is ever added across them. The
 * side-by-side rows are Vertsai's, so the coach never works a difference out; a money difference is
 * given only when both accounts keep the same currency, and a difference in what their capital is
 * (an evaluation's results are not money earned) is said rather than smoothed over.
 */
function accountsSheet(inputs: MemoryInputs, period: Period): FactSheet {
  const { request } = inputs;
  const [a, b] = inputs.accounts!;
  const sets = inputs.reads.map((read) => filterTrades(read.trades, request));
  const what = describePeriod(period);
  const looked: FactRow[] = [record("Dates", what), record("Accounts", `${accountLabel(a)} and ${accountLabel(b)}, each on its own`)];
  if (request.symbol) looked.push(record("Instrument", request.symbol));
  if (request.setup) looked.push(record("Playbook setup", request.setup.name));
  const sections: FactSection[] = [{ title: "What Vertsai looked at", rows: looked }];
  const gaps: string[] = [];
  [a, b].forEach((account, i) => {
    gaps.push(...readGaps(inputs.reads[i], inputs.reads[i].trades, `${account.name} for ${period.label}`));
    if (!sets[i].length) gaps.push(`No ${filterWords(request)}trades are recorded on ${account.name} for ${what}.`);
    sections.push({ title: accountLabel(account), rows: [...(sets[i].length ? totalsRows(sets[i], account.currency, inputs.reads[i]) : [computed("Trades", "0 trades")]), ...accountRows(account).slice(1)] });
  });
  const [ta, tb] = sets.map((s, i) => ({...tally(s), netMinor: financialCoverage(s, inputs.accounts![i].currency, inputs.reads[i]).totalMinor}));
  const side: FactRow[] = [computed("Trades", `${sets[0].length} on ${a.name}, ${sets[1].length} on ${b.name}`)];
  if (ta.closed.length || tb.closed.length) {
    side.push(computed("Net result", `${pnl(ta.netMinor, a.currency)} on ${a.name}, ${pnl(tb.netMinor, b.currency)} on ${b.name}`));
    if (a.currency !== b.currency) gaps.push(`${a.name} keeps ${a.currency} and ${b.name} keeps ${b.currency}, so their results are not compared as money.`);
    /* A difference means something only between two results: never against an account with nothing closed. */
    else if (ta.closed.length && tb.closed.length && ta.netMinor !== null && tb.netMinor !== null) side.push(computed("Net result difference", `${pnl(ta.netMinor - tb.netMinor, a.currency)} (${a.name} against ${b.name})`, tone(ta.netMinor - tb.netMinor)));
  }
  const [ra, rb] = [rate(ta.wins, ta.losses), rate(tb.wins, tb.losses)];
  if (ra !== null && rb !== null) side.push(computed("Win rate", `${ra}% on ${a.name}, ${rb}% on ${b.name} (${signed(ra - rb)} points)`));
  side.push(computed("Days traded", `${dayTotals(sets[0]).length} on ${a.name}, ${dayTotals(sets[1]).length} on ${b.name}`));
  sections.push({ title: `Side by side: ${a.name} against ${b.name}`, rows: side });
  if (a.capitalKind !== b.capitalKind) {
    gaps.push(`${a.name} is ${CAPITAL_KIND_LABELS[a.capitalKind].toLowerCase()} capital and ${b.name} is ${CAPITAL_KIND_LABELS[b.capitalKind].toLowerCase()} capital: compare how they traded, not the money as if it were the same kind.`);
  }
  if (period.ongoing) gaps.push(`${capital(period.label)} is still in progress: it covers ${shortDay(period.from)} to ${shortDay(period.to)} so far.`);
  return { headline: `${MEMORY_HEADLINE}: ${a.name} against ${b.name}, ${period.label}`, sections, gaps };
}

/** Said instead of evidence when the history could not be read: never as "no trades". */
export function unavailableSheet(accountName: string): FactSheet {
  return { headline: `${MEMORY_HEADLINE}: ${accountName}`, sections: [], gaps: ["Vertsai couldn't read this trading history just now, so nothing about it is known here. Say so; don't answer from other figures as if they were it."] };
}

