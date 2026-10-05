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
import { addDays, dayMonth, longDay, shortDay, type FactRow, type FactSection, type FactSheet } from "./coach-room.ts";
import { CAPITAL_KIND_LABELS, CAPITAL_KIND_MEANING, type TradingAccount } from "./trading/accounts.ts";
import { formatPrice, formatQuantity } from "./trading/formatting.ts";
import { formatPnl, money } from "./trading/money.ts";
import { ADHERENCE_LABELS, EXECUTION_LABELS, REVIEW_FACTOR_LABELS, type TradeReview } from "./trading/review.ts";
import { civilTimeAt } from "./trading/trading-day.ts";
import type { Trade } from "./trading/trades.ts";

export type ReviewLookup = ReadonlyMap<string, TradeReview>;

type FactAccount = Pick<TradingAccount, "id" | "name" | "capitalKind" | "currency" | "timezone">;
type FactTrade = Pick<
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
  | "journal"
>;

const tone = (minor: number): FactRow["tone"] => (minor > 0 ? "gain" : minor < 0 ? "loss" : null);
const pnl = (minor: number, currency: string) => formatPnl(money(minor, currency));
const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/** "Apex 50K (Evaluation)". */
export function accountLabel(account: Pick<FactAccount, "name" | "capitalKind">): string {
  return `${account.name} (${CAPITAL_KIND_LABELS[account.capitalKind]})`;
}

function accountRows(account: FactAccount): FactRow[] {
  return [
    { label: "Account", value: accountLabel(account) },
    { label: "Capital", value: CAPITAL_KIND_MEANING[account.capitalKind] },
  ];
}

/** "09:42", in the account's own timezone. */
function clock(instant: string, timeZone: string): string {
  const time = civilTimeAt(new Date(instant), timeZone);
  return `${String(time.hour).padStart(2, "0")}:${String(time.minute).padStart(2, "0")}`;
}

/** "MNQ long". */
export function tradeName(trade: Pick<FactTrade, "symbol" | "direction">): string {
  return `${trade.symbol} ${trade.direction}`;
}

/* ──────────────────────────────────────────────────────────── tallies ───── */

interface Tally {
  closed: FactTrade[];
  open: number;
  wins: number;
  losses: number;
  flat: number;
  netMinor: number;
  best: FactTrade | null;
  worst: FactTrade | null;
}

/** Closed trades only carry a result; one account, so one currency. */
function tally(trades: readonly FactTrade[]): Tally {
  const closed = trades.filter((t) => t.status === "closed");
  let best: FactTrade | null = null;
  let worst: FactTrade | null = null;
  for (const t of closed) {
    if (t.netPnlMinor > 0 && (!best || t.netPnlMinor > best.netPnlMinor)) best = t;
    if (t.netPnlMinor < 0 && (!worst || t.netPnlMinor < worst.netPnlMinor)) worst = t;
  }
  return {
    closed,
    open: trades.length - closed.length,
    wins: closed.filter((t) => t.netPnlMinor > 0).length,
    losses: closed.filter((t) => t.netPnlMinor < 0).length,
    flat: closed.filter((t) => t.netPnlMinor === 0).length,
    netMinor: closed.reduce((sum, t) => sum + t.netPnlMinor, 0),
    best,
    worst,
  };
}

/** How the trader answered their reviews: adherence and the factors they recorded, counted. */
function reviewRows(trades: readonly FactTrade[], reviews: ReviewLookup): { rows: FactRow[]; reviewed: number } {
  const found = trades.flatMap((t) => (reviews.has(t.id) ? [reviews.get(t.id)!] : []));
  const rows: FactRow[] = [{ label: "Reviewed", value: `${found.length} of ${plural(trades.length, "trade")}` }];
  if (found.length === 0) return { rows, reviewed: 0 };

  const adherence = (["yes", "partly", "no"] as const)
    .map((answer) => [answer, found.filter((r) => r.adherence === answer).length] as const)
    .filter(([, count]) => count > 0)
    .map(([answer, count]) => `${count} ${ADHERENCE_LABELS[answer].toLowerCase()}`);
  rows.push({ label: "Followed the plan", value: adherence.join(", ") });

  const execution = (["clean", "okay", "poor"] as const)
    .map((answer) => [answer, found.filter((r) => r.execution === answer).length] as const)
    .filter(([, count]) => count > 0)
    .map(([answer, count]) => `${count} ${EXECUTION_LABELS[answer].toLowerCase()}`);
  rows.push({ label: "Execution", value: execution.join(", ") });

  const factors = factorCounts(found);
  if (factors.length) rows.push({ label: "Recorded in reviews", value: factors.slice(0, 5).map(([label, n]) => `${label} (${n})`).join(", ") });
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

function resultRows(t: Tally, currency: string): FactRow[] {
  const rows: FactRow[] = [];
  if (t.closed.length) {
    rows.push({ label: "Net result", value: pnl(t.netMinor, currency), tone: tone(t.netMinor) });
    const split = [`${t.wins} won`, `${t.losses} lost`];
    if (t.flat) split.push(`${t.flat} flat`);
    rows.push({ label: "Closed trades", value: `${t.closed.length} (${split.join(", ")})` });
    if (t.best) rows.push({ label: "Largest win", value: `${tradeName(t.best)}, ${pnl(t.best.netPnlMinor, currency)}`, tone: "gain" });
    if (t.worst) rows.push({ label: "Largest loss", value: `${tradeName(t.worst)}, ${pnl(t.worst.netPnlMinor, currency)}`, tone: "loss" });
  }
  if (t.open) rows.push({ label: "Still open", value: plural(t.open, "trade") });
  return rows;
}

/* ─────────────────────────────────────────────────────────────── a trade ───── */

export function tradeSheet(trade: FactTrade, account: FactAccount, review: TradeReview | null, setupName: string | null): FactSheet {
  const rows: FactRow[] = [
    { label: "Instrument", value: trade.symbol },
    { label: "Direction", value: trade.direction === "long" ? "Long" : "Short" },
    { label: "Trading day", value: longDay(trade.tradingDay) },
    { label: "Opened", value: clock(trade.openedAt, account.timezone) },
  ];
  if (trade.closedAt) rows.push({ label: "Closed", value: clock(trade.closedAt, account.timezone) });
  rows.push(
    { label: "Quantity", value: formatQuantity(trade.quantity) },
    { label: "Average entry", value: formatPrice(trade.avgEntry, trade.market, trade.instrument) },
  );
  if (trade.avgExit) rows.push({ label: "Average exit", value: formatPrice(trade.avgExit, trade.market, trade.instrument) });
  if (trade.status === "closed") {
    rows.push({ label: "Net result", value: pnl(trade.netPnlMinor, trade.currency), tone: tone(trade.netPnlMinor) });
    if (trade.feesTotalMinor) rows.push({ label: "Fees", value: formatPnl(money(trade.feesTotalMinor, trade.currency)).replace(/^\+/u, "") });
  } else {
    rows.push({ label: "Status", value: "Still open" });
  }
  rows.push({ label: "Playbook setup", value: setupName ?? "None recorded" });

  const sections: FactSection[] = [{ title: "The trade", rows }, { title: "Where", rows: accountRows(account) }];
  const gaps: string[] = [];

  if (review) {
    const reviewRowsList: FactRow[] = [
      { label: "Followed the plan", value: ADHERENCE_LABELS[review.adherence] },
      { label: "Execution", value: EXECUTION_LABELS[review.execution] },
    ];
    const factors = review.factors.filter((f) => f !== "none").map((f) => REVIEW_FACTOR_LABELS[f]);
    reviewRowsList.push({ label: "What got in the way", value: factors.length ? factors.join(", ") : "Nothing, they said" });
    if (review.wentWell) reviewRowsList.push({ label: "What went well", value: review.wentWell });
    if (review.differently) reviewRowsList.push({ label: "Would do differently", value: review.differently });
    if (review.mindset) reviewRowsList.push({ label: "Mindset", value: review.mindset });
    sections.push({ title: "Their review", rows: reviewRowsList });
  } else {
    gaps.push("This trade hasn't been reviewed in Vertsai yet.");
  }

  const journal: FactRow[] = [];
  if (trade.journal.reflection) journal.push({ label: "Reflection", value: trade.journal.reflection });
  if (trade.journal.notes) journal.push({ label: "Notes", value: trade.journal.notes });
  if (journal.length) sections.push({ title: "Their notes", rows: journal });

  return { headline: `${tradeName(trade)}, ${shortDay(trade.tradingDay)}, ${account.name}`, sections, gaps };
}

/* ───────────────────────────────────────────────────────────────── a day ───── */

export function daySheet(account: FactAccount, tradingDay: string, trades: readonly FactTrade[], reviews: ReviewLookup): FactSheet {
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
  const log: FactRow[] = ordered.map((trade) => ({
    label: clock(trade.openedAt, account.timezone),
    value:
      trade.status === "closed"
        ? `${tradeName(trade)}, ${pnl(trade.netPnlMinor, trade.currency)}${markMissing && !reviews.has(trade.id) ? ", not reviewed" : ""}`
        : `${tradeName(trade)}, still open`,
  }));
  const reviewed = reviewRows(day, reviews);
  return {
    headline,
    sections: [
      { title: "The day", rows: [{ label: "Trades", value: plural(day.length, "trade") }, ...resultRows(t, account.currency)] },
      { title: "In order", rows: log },
      { title: "Their reviews", rows: reviewed.rows },
      { title: "Where", rows: accountRows(account) },
    ],
    gaps: reviewed.reviewed < day.length ? [`${plural(day.length - reviewed.reviewed, "trade")} from this day ${day.length - reviewed.reviewed === 1 ? "has" : "have"} no review.`] : [],
  };
}

/* ──────────────────────────────────────────────────────────────── a week ───── */

export function weekSheet(account: FactAccount, weekStart: string, trades: readonly FactTrade[], reviews: ReviewLookup): FactSheet {
  const weekEnd = addDays(weekStart, 6);
  const week = trades.filter((t) => t.accountId === account.id && t.tradingDay >= weekStart && t.tradingDay <= weekEnd);
  const headline = `Week of ${dayMonth(weekStart)}, ${account.name}`;
  if (week.length === 0) {
    return { headline, sections: [{ title: "Where", rows: accountRows(account) }], gaps: ["No trades are recorded in this week."] };
  }
  const t = tally(week);
  const days = [...new Set(week.map((trade) => trade.tradingDay))].sort();
  const byDay: FactRow[] = days.map((day) => {
    const d = tally(week.filter((trade) => trade.tradingDay === day));
    return {
      label: shortDay(day),
      value: `${plural(d.closed.length + d.open, "trade")}${d.closed.length ? `, ${pnl(d.netMinor, account.currency)}` : ""}`,
      tone: d.closed.length ? tone(d.netMinor) : null,
    };
  });
  const reviewed = reviewRows(week, reviews);
  return {
    headline,
    sections: [
      {
        title: "The week",
        rows: [
          { label: "Dates", value: `${shortDay(weekStart)} to ${shortDay(weekEnd)}` },
          { label: "Days traded", value: String(days.length) },
          { label: "Trades", value: plural(week.length, "trade") },
          ...resultRows(t, account.currency),
        ],
      },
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
        rows: [{ label: "Between", value: `${shortDay(days[0])} and ${shortDay(days.at(-1)!)}` }, ...reviewed.rows],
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
    rows: [{ label: "Coaching focus", value: focus.join(", ") }],
  });
  if (setups.length) sections.push({ title: "Their playbook", rows: [{ label: "Active setups", value: setups.join(", ") }] });
  const gaps: string[] = [];
  if (lastDay) {
    const t = tally(lastDay.trades);
    sections.push({
      title: "Last trading day",
      rows: [
        { label: "Day", value: longDay(lastDay.tradingDay) },
        { label: "Trades", value: plural(lastDay.trades.length, "trade") },
        ...resultRows(t, lastDay.account.currency),
        { label: "Account", value: accountLabel(lastDay.account) },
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
        rows: [{ label: "Trades", value: plural(own.length, "trade") }, ...resultRows(tally(own), account.currency)],
      });
    }
    sections.unshift({
      title: `Their last ${plural(trades.length, "trade")}`,
      rows: [{ label: "Between", value: `${shortDay(days[0])} and ${shortDay(days.at(-1)!)}` }, ...reviewRows(trades, reviews).rows],
    });
  }
  return { headline: "Recent trading", sections, gaps };
}
