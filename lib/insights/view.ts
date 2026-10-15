/**
 * A report as the Insights screen draws it: display-ready, already formatted, and grouped the way
 * the page reads (one lead finding, then what is recent, what is working, what is worth a look).
 *
 * Pure. Every figure here is one Vertsai computed; this only chooses which of them to put
 * forward and formats them. Wording from the model, where there is any, replaces "why it
 * matters" and nothing else.
 */

import { formatPnl, money } from "../trading/money.ts";
import { dayLabel } from "./detectors/shared.ts";
import { insightRef } from "./handoff-ref.ts";
import { FAMILY_LABELS, type DayReference, type Insight, type InsightGroup, type InsightScope, type InsightSummary, type InsightVisual, type InsightWording, type InsightsReport, type Investigation, type MoneyBasis } from "./types.ts";

/** The sign of a money value, for Vertsai's gain and loss colours. Null for anything that is not money (a win rate, a count). */
export type MoneyTone = "gain" | "loss" | null;

export const moneyTone = (minor: number | null | undefined): MoneyTone => (minor === null || minor === undefined || minor === 0 ? null : minor > 0 ? "gain" : "loss");

/** A fact's value is money when it is a signed amount ("+$27.10", "-$684.00"), not a share or a count. */
const factTone = (value: string): MoneyTone => (/%$/u.test(value.trim()) ? null : /^-\D{0,4}\d/u.test(value.trim()) ? "loss" : /^\+\D{0,4}\d/u.test(value.trim()) ? "gain" : null);

/**
 * The line under a finding's figures, in fewer words (King, 2026-10-14; preview
 * `app/app/zz-ins-words`): it adds only what the big figures do not show (win rates and
 * trade counts, or the span of days) instead of repeating them.
 *
 * Built here, when the finding is shown, from what the stored finding already holds, so a
 * saved report is never re-analysed or re-worded to get it. Anything it does not recognise
 * keeps the stored observation.
 */
export function briefObservation(insight: Pick<Insight, "detector" | "observation" | "evidence" | "visual" | "statistics">): string {
  const { subject, baseline } = insight.evidence;
  const share = (g: InsightGroup) => (g.winRate === null ? null : `${Math.round(g.winRate * 100)}%`);

  /* Seen in several accounts: the figures say where; this says what, in each. */
  if (insight.visual?.kind === "accounts") {
    const each = /In each one, (.+?) in that account\.$/u.exec(insight.observation);
    if (!each) return insight.observation;
    const phrase = insight.statistics.metric === "average-result" ? each[1]!.replace(/did clearly (worse|better) than the other trades$/u, "averaged clearly $1 than the rest") : each[1]!;
    return `In each, ${phrase}.`;
    return insight.observation;
  }

  /* A green run: the figures give its length; this gives its span. */
  if (insight.detector === "consistency.green-run") {
    const span = /days, (.+?) to (.+?), all finished green/u.exec(insight.observation);
    const looked = insight.evidence.facts.find((f) => f.label === "Trading days looked at")?.value;
    return span && looked ? `${span[1]} to ${span[2]}, out of ${looked} trading days looked at.` : insight.observation;
  }

  if (!baseline) return insight.observation;
  const a = share(subject);
  const b = share(baseline);
  if (!a || !b) return insight.observation;
  const lower = (label: string) => label.charAt(0).toLowerCase() + label.slice(1);

  switch (insight.detector) {
    case "shift.recent":
      return `Won ${a} of your last ${subject.trades} trades, against ${b} of the ${baseline.trades} before.`;
    case "timing.weekday":
      return `Won ${a} of ${subject.trades} trades on ${subject.label}, against ${b} of ${baseline.trades} on other days.`;
    case "timing.hour":
      return `Won ${a} of ${subject.trades} trades ${lower(subject.label)}, against ${b} of ${baseline.trades} at other hours.`;
    case "behaviour.after-loss":
      return `Won ${a} of ${subject.trades} trades right after a loss, against ${b} of ${baseline.trades} other trades.`;
    case "behaviour.session-depth":
      return `Won ${a} of ${subject.trades} trades after your third of a session, against ${b} of ${baseline.trades} in your first three.`;
    case "consistency.after-red-day":
      return `Won ${a} of ${subject.trades} trades on the day after a red day, against ${b} of ${baseline.trades} on other days.`;
    case "instrument.symbol":
      return `Won ${a} of ${subject.trades} trades on ${subject.label}, against ${b} of ${baseline.trades} on other symbols.`;
    case "setup.edge":
      return `Won ${a} of ${subject.trades} trades with ${subject.label}, against ${b} of ${baseline.trades} other trades.`;
    default:
      /* Labels as the detector wrote them (direction words differ by market). */
      return `${subject.label}: won ${a} of ${subject.trades}. ${baseline.label}: ${b} of ${baseline.trades}.`;
  }
}

export interface FigureView {
  label: string;
  value: string;
  detail: string;
  /** Set only when the value is money. */
  tone?: MoneyTone;
}

export interface InsightView {
  id: string;
  polarity: Insight["polarity"];
  horizon: Insight["horizon"];
  confidence: Insight["confidence"];
  isNew: boolean;
  title: string;
  observation: string;
  why: string;
  /** The finding's own group against its baseline, on the metric it was found with. */
  compare: { metric: string; subject: FigureView; baseline: FigureView } | null;
  /** For findings that are counted rather than compared: the one number they rest on. */
  highlight: FigureView | null;
  /** Row summary: the subject's figure, and what it is set against ("avg, vs +$13.06"). */
  key: { value: string; label: string; tone: MoneyTone } | null;
  /** Evidence not already shown in the figures: what "View evidence" adds. */
  facts: { label: string; value: string; tone: MoneyTone }[];
  evidenceNote: string;
  /** How many trades each compared group holds, so a sampled picture can say it is one. */
  counts: { subject: number; baseline: number } | null;
  /** Each group's average result, for marking it on the trade-by-trade spread; null without money. */
  averages: { subject: { minor: number; text: string }; baseline: { minor: number; text: string } } | null;
  /** What the evidence rests on, in a few words ("93 trades against 146"). */
  sample: string;
  /** The finding's own series. */
  visual: InsightVisual | null;
  /** The currency its money figures are in, or null when it states none. */
  currency: string | null;
  /**
   * Where it was found, in All accounts only ("Across your trading", an account's name, "Across 2
   * accounts"). Null in one account's view, where everything comes from the account chosen.
   */
  origin: { kind: Insight["origin"]["kind"]; label: string } | null;
  /** The finding's own group, and what it is set against, in Vertsai's words ("Trade after a loss", "Other trades"). */
  subjectLabel: string;
  comparedWith: string | null;
  /** For a pattern seen in several accounts: each account's own two figures, never combined. */
  accounts: { name: string; subject: string; baseline: string; subjectValue: number; baselineValue: number; unit: "money" | "rate"; trades: string; subjectTone: MoneyTone; baselineTone: MoneyTone }[];
  /** Both groups' plotted values, for the comparison bars: money in minor units, or a win rate. */
  bars: { unit: "money" | "rate"; currency: string | null; subject: number; baseline: number } | null;
  dates: string;
  /** Each supporting day, linking to its month in Calendar with that day outlined. */
  days: { label: string; href: string }[];
  /** Where it sits in the workspace, and what kind of finding it is, in the trader's words. */
  group: "Lately" | "Working for you" | "Worth a look";
  family: string;
  /** How Vertsai arrived at it, in one plain paragraph. */
  method: string;
  /** What Ask Coach hands over: a reference Coach resolves itself (lib/firestore/coach-handoff). */
  coach: { scope: string; ref: string } | null;
  /** The Calendar month holding most of its days, with those days outlined. */
  calendar: { href: string; label: string; detail: string } | null;
}

export interface InsightsView {
  /** Every published finding, most important first. */
  all: InsightView[];
  lead: InsightView | null;
  recent: InsightView[];
  strengths: InsightView[];
  opportunities: InsightView[];
  summary: string;
  /** What Vertsai looked at, in the trader's words; anything that could not be looked at yet says what it needs. */
  method: {
    ran: number;
    shown: number;
    /** Analysed closed trades still missing a result: counted everywhere, measured nowhere until known. */
    missing: number;
    checks: { label: string; ran: boolean; reason: string | null }[];
    skipped: { label: string; reason: string }[];
  };
  /** All accounts, or one account by name: which view this is. */
  scope: { kind: InsightScope["kind"]; name: string };
}

const pct = (rate: number | null) => (rate === null ? "n/a" : `${Math.round(rate * 100)}%`);
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const shortDate = (day: string) => `${Number(day.slice(8, 10))} ${MONTHS[Number(day.slice(5, 7)) - 1]}`;

/** What each check looks at, as a trader would say it. */
const DETECTOR_LABELS: Record<string, string> = {
  "shift.recent": "Recent performance",
  "behaviour.after-loss": "After a losing trade",
  "behaviour.session-depth": "Later trades in a day",
  "setup.edge": "Setups",
  "timing.weekday": "Weekdays",
  "timing.hour": "Time of day",
  "instrument.symbol": "Symbols",
  "instrument.direction": "Longs and shorts",
  "consistency.loss-concentration": "Biggest losing days",
  "consistency.green-run": "Green-day runs",
  "consistency.after-red-day": "After a red day",
};

/** What a check that could not run yet needs, as a trader would say it. */
const NEEDS: Record<string, string> = {
  "shift.recent": "Needs a few more closed trades to compare recent trading with earlier trading.",
  "behaviour.after-loss": "Needs more days with more than one trade.",
  "behaviour.session-depth": "Needs more days with four or more trades.",
  "setup.edge": "Needs more trades linked to a setup.",
  "timing.weekday": "Needs trades on more than one weekday.",
  "timing.hour": "Needs trades at more than one time of day.",
  "instrument.symbol": "Needs trades on more than one symbol.",
  "instrument.direction": "Needs more trades in both directions, long and short.",
  "consistency.loss-concentration": "Needs more losing days.",
  "consistency.green-run": "Needs more trading days.",
  "consistency.after-red-day": "Needs more trading days.",
};

/* A check that measures results, withheld rather than run on the trades that have one as if they were all. */
export const NEEDS_RESULT = "Some closed trades are still missing a result.";

const NEEDS_ONE_ACCOUNT = "Checked only within one account, because your accounts use different currencies or account types. No account has enough history for it on its own yet.";

function need(investigation: Investigation): string {
  if (investigation.need === "money") return NEEDS_ONE_ACCOUNT;
  if (investigation.need === "financial") return NEEDS_RESULT;
  return NEEDS[investigation.detector] ?? "Needs more trading history.";
}

function figure(group: InsightGroup, metric: Insight["statistics"]["metric"], basis: MoneyBasis | null): FigureView {
  /* A label that already says how many trades ("Last 30 trades") is not told again underneath. */
  const trades = group.label.includes(String(group.trades)) ? null : `${group.trades} trade${group.trades === 1 ? "" : "s"}`;
  const join = (...parts: (string | null)[]) => parts.filter(Boolean).join(", ");
  if (metric === "average-result" && basis && group.avgMinor !== null) {
    return { label: group.label, value: formatPnl(money(group.avgMinor, basis.currency)), detail: join(`${pct(group.winRate)} won`, trades), tone: moneyTone(group.avgMinor) };
  }
  return { label: group.label, value: pct(group.winRate), detail: join(basis && group.avgMinor !== null ? `${formatPnl(money(group.avgMinor, basis.currency))} avg` : null, trades) };
}

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** The scope as the page's `?account=` value, and as the stored report's key. */
const scopeParam = (scope: InsightScope) => (scope.kind === "all" ? "all" : scope.accountId);
const scopeKeyOf = (scope: InsightScope) => (scope.kind === "all" ? "all" : `account-${scope.accountId}`);

/** A Calendar address for one account's month with days outlined, that knows how to come back. */
function calendarHref(accountId: string, month: string, days: readonly string[], scope: InsightScope, ref: string | null): string {
  const query = new URLSearchParams({ account: accountId, month, focus: days.join(",") });
  if (ref) {
    query.set("insights", scopeParam(scope));
    query.set("insight", ref);
  }
  return `/app/calendar?${query.toString()}`;
}

/** The month, on one account, that holds most of a finding's days; the latest such month on a tie. */
function bestMonth(days: readonly DayReference[]): { accountId: string; month: string; days: string[] } | null {
  const groups = new Map<string, { accountId: string; month: string; days: string[] }>();
  for (const d of days) {
    const key = `${d.accountId}|${d.tradingDay.slice(0, 7)}`;
    const group = groups.get(key) ?? { accountId: d.accountId, month: d.tradingDay.slice(0, 7), days: [] };
    group.days.push(d.tradingDay);
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => b.days.length - a.days.length || b.month.localeCompare(a.month))[0] ?? null;
}

function methodOf(insight: Insight, accountNames: Readonly<Record<string, string>>): string {
  const period = `between ${shortDate(insight.dateScope.from)} and ${shortDate(insight.dateScope.to)}`;
  const { metric } = insight.statistics;
  if (insight.origin?.kind === "accounts") {
    const names = insight.origin.accountIds.map((id) => accountNames[id] ?? "one of your accounts");
    return `Vertsai checked each of your accounts on its own, comparing “${insight.evidence.subject.label}” with “${insight.evidence.baseline?.label ?? "the rest"}” inside that account. The same pattern showed up in ${listOf(names)}, ${insight.origin.accountIds.length} of the ${insight.origin.of} accounts with enough history to check. Each account is measured in its own terms; results from different accounts are never added together.`;
  }
  if (metric === "loss-share") return `Vertsai added up each of your losing days ${period} and measured how much of everything lost the two largest days carried, against a typical losing day.`;
  if (metric === "streak") return `Vertsai marked each trading day green or not from its own result, then measured your current run against every earlier run in the days it looked at.`;
  const subject = insight.evidence.subject;
  const baseline = insight.evidence.baseline;
  const measure = metric === "average-result" ? "the average result per trade" : "how often trades were won";
  const likely = insight.confidence === "strong" ? "very unlikely" : "unlikely";
  /* Across accounts with different money, a result is compared by how often trades were won, so every account counts alike. */
  const alike = insight.origin?.kind === "trader" && !insight.basis ? " Your accounts use different currencies or account types, so it compares how often trades were won rather than adding money together." : "";
  return `Vertsai set ${subject.trades} trades in “${subject.label}” side by side with ${baseline?.trades ?? 0} trades in “${baseline?.label ?? "the rest"}” ${period} and measured ${measure} in each. With this many trades, a gap this size is ${likely} to be a coincidence, and it still holds without your single biggest trade.${alike}`;
}

const listOf = (names: readonly string[]) => (names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

/** Where a finding came from, as All accounts labels it. */
function originLabel(origin: Insight["origin"], accountNames: Readonly<Record<string, string>>): string {
  if (origin.kind === "trader") return "Across your trading";
  if (origin.kind === "account") return accountNames[origin.accountId] ?? "One account";
  return `Across ${origin.accountIds.length} accounts`;
}

function toView(insight: Insight, scopeMoney: MoneyBasis | null, wording: InsightWording | undefined, accountNames: Readonly<Record<string, string>>, isNew: boolean, acrossAccounts: boolean, scope: InsightScope): InsightView {
  const { metric } = insight.statistics;
  /* Its own money: an account's finding in All accounts is stated in that account's currency. */
  const basis = insight.basis === undefined ? scopeMoney : insight.basis;
  const rows = insight.visual?.kind === "accounts" ? insight.visual.rows : null;
  const comparing = !rows && (metric === "average-result" || metric === "win-rate") && insight.evidence.baseline;
  /* A day is named with its account only where the finding itself spans accounts. */
  const multi = acrossAccounts && insight.origin?.kind !== "account";
  const facts = insight.evidence.facts;
  const highlight: FigureView | null = rows
    ? { label: "Seen in", value: `${rows.length} of ${insight.origin.kind === "accounts" ? insight.origin.of : rows.length}`, detail: "accounts with enough history to check" }
    : metric === "loss-share" && facts.length >= 6
      ? { label: "Carried by two days", value: facts[4]!.value, detail: `of the losses on ${facts[2]!.value} losing days` }
      : metric === "streak" && facts.length >= 2
        ? { label: "Green days in a row", value: facts[0]!.value, detail: `Longest before this: ${facts[1]!.value}` }
        : null;
  const compare = comparing
    ? { metric: metric === "average-result" ? "Average result per trade" : "Win rate", subject: figure(insight.evidence.subject, metric, basis), baseline: figure(insight.evidence.baseline!, metric, basis) }
    : null;
  const shown = comparing ? [`${insight.evidence.subject.label}:`, `${insight.evidence.baseline!.label}:`] : [];
  const ref = insightRef(insight.id);
  const month = bestMonth(insight.references.days);
  return {
    id: insight.id,
    polarity: insight.polarity,
    horizon: insight.horizon,
    confidence: insight.confidence,
    isNew,
    title: insight.title,
    /* In All accounts, one account's finding says whose it is before it says anything else. */
    observation: briefObservation(insight),
    why: wording?.why ?? insight.whyItMatters,
    compare,
    highlight: comparing ? null : highlight,
    key: rows
      ? { value: highlight!.value, label: "accounts", tone: null }
      : compare
      ? { value: compare.subject.value, label: `${metric === "average-result" ? "avg" : "won"} vs ${compare.baseline.value}`, tone: compare.subject.tone ?? null }
      : highlight
        ? { value: highlight.value, label: highlight.label, tone: null }
        : null,
    facts: insight.evidence.facts
      .filter((fact) => !shown.some((prefix) => fact.label.startsWith(prefix)) && !(highlight && !comparing && fact.value === highlight.value))
      .map((fact) => ({ ...fact, tone: factTone(fact.value) })),
    counts: comparing ? { subject: insight.evidence.subject.trades, baseline: insight.evidence.baseline!.trades } : null,
    averages:
      comparing && basis && insight.evidence.subject.avgMinor !== null && insight.evidence.baseline!.avgMinor !== null
        ? {
            subject: { minor: insight.evidence.subject.avgMinor, text: formatPnl(money(insight.evidence.subject.avgMinor, basis.currency)) },
            baseline: { minor: insight.evidence.baseline!.avgMinor, text: formatPnl(money(insight.evidence.baseline!.avgMinor, basis.currency)) },
          }
        : null,
    sample: rows
      ? `${rows.length} accounts, each checked on its own`
      : insight.statistics.p === null
        ? `Counted over ${insight.sample.days} days`
        : `${insight.sample.trades} trades against ${insight.sample.baselineTrades}`,
    visual: insight.visual ?? null,
    currency: basis?.currency ?? null,
    subjectLabel: insight.evidence.subject.label,
    comparedWith: insight.comparison?.label ?? null,
    origin: acrossAccounts && insight.origin ? { kind: insight.origin.kind, label: originLabel(insight.origin, accountNames) } : null,
    accounts: (rows ?? []).map((row) => {
      const inMoney = row.metric === "average-result" && row.currency !== null;
      const text = (value: number) => (inMoney ? formatPnl(money(value, row.currency!)) : pct(value));
      return {
        name: accountNames[row.accountId] ?? "One account",
        subject: text(row.subject),
        baseline: text(row.baseline),
        subjectValue: row.subject,
        baselineValue: row.baseline,
        unit: inMoney ? ("money" as const) : ("rate" as const),
        trades: `${row.subjectTrades} trades against ${row.baselineTrades}`,
        subjectTone: inMoney ? moneyTone(row.subject) : null,
        baselineTone: inMoney ? moneyTone(row.baseline) : null,
      };
    }),
    bars: !comparing
      ? null
      : metric === "average-result" && basis
        ? { unit: "money", currency: basis.currency, subject: insight.evidence.subject.avgMinor ?? 0, baseline: insight.evidence.baseline!.avgMinor ?? 0 }
        : { unit: "rate", currency: null, subject: insight.evidence.subject.winRate ?? 0, baseline: insight.evidence.baseline!.winRate ?? 0 },
    evidenceNote: rows
      ? `${insight.confidence === "strong" ? "Strong" : "Moderate"} evidence in every account it was found in`
      : insight.statistics.p === null
        ? `${insight.confidence === "strong" ? "Strong" : "Moderate"} evidence, counted over ${insight.sample.days} days`
        : `${insight.confidence === "strong" ? "Strong" : "Moderate"} evidence, ${insight.sample.trades} trades against ${insight.sample.baselineTrades}`,
    dates: `${shortDate(insight.dateScope.from)} to ${shortDate(insight.dateScope.to)}`,
    days: insight.references.days.map((d) => ({
      label: multi && accountNames[d.accountId] ? `${dayLabel(d.tradingDay)}, ${accountNames[d.accountId]}` : dayLabel(d.tradingDay),
      href: calendarHref(d.accountId, d.tradingDay.slice(0, 7), [d.tradingDay], scope, ref),
    })),
    group: insight.horizon === "recent" ? "Lately" : insight.polarity === "strength" ? "Working for you" : "Worth a look",
    family: FAMILY_LABELS[insight.family],
    method: methodOf(insight, accountNames),
    coach: ref ? { scope: scopeKeyOf(scope), ref } : null,
    calendar: month
      ? {
          href: calendarHref(month.accountId, month.month, month.days, scope, ref),
          label: `${MONTH_NAMES[Number(month.month.slice(5, 7)) - 1]} ${month.month.slice(0, 4)}`,
          detail: `${month.days.length} ${month.days.length === 1 ? "day" : "days"} outlined${multi && accountNames[month.accountId] ? `, ${accountNames[month.accountId]}` : ""}`,
        }
      : null,
  };
}

/**
 * "What Vertsai sees", ready to read: each account letter the model wrote ({A}) replaced by the
 * account's own name. Null when there is no summary, or it names an account the trader no longer
 * has (it is then not shown rather than shown with a hole in it).
 */
export function briefingText(summary: InsightSummary | null | undefined, accountNames: Readonly<Record<string, string>>): string | null {
  const parts = briefingParts(summary, accountNames);
  return parts ? parts.map((p) => p.text).join("") : null;
}

/** The same, in pieces, so the account names Vertsai put back can be drawn as the anchors they are. */
export function briefingParts(summary: InsightSummary | null | undefined, accountNames: Readonly<Record<string, string>>): { text: string; account: boolean }[] | null {
  if (!summary?.text) return null;
  const parts: { text: string; account: boolean }[] = [];
  let at = 0;
  for (const match of summary.text.matchAll(/\{([A-Z])\}/gu)) {
    const name = accountNames[summary.accounts[match[1]!] ?? ""];
    if (!name) return null;
    if (match.index > at) parts.push({ text: summary.text.slice(at, match.index), account: false });
    parts.push({ text: name, account: true });
    at = match.index + match[0].length;
  }
  if (at < summary.text.length) parts.push({ text: summary.text.slice(at), account: false });
  return parts.some((p) => !p.account && /[{}]/u.test(p.text)) ? null : parts;
}

export function insightsView(
  report: InsightsReport,
  wording: Readonly<Record<string, InsightWording>>,
  accountNames: Readonly<Record<string, string>>,
  hadPrevious: boolean,
): InsightsView {
  const views = report.insights.map((insight) =>
    toView(insight, report.coverage.money, wording[insight.id], accountNames, hadPrevious && insight.firstSeenAt === report.generatedAt, report.scope.kind === "all", report.scope),
  );
  const [lead = null, ...rest] = views;
  const ran = report.investigations.filter((i) => i.ran).length;
  const { coverage } = report;
  const span = coverage.from && coverage.to ? `, ${shortDate(coverage.from)} to ${shortDate(coverage.to)}` : "";
  /* Never a partial sample passed off as the whole: trades without a result are counted and said. */
  const missing = coverage.financialOutcomes?.unknownIndividualOutcomes ?? 0;
  const scope = { kind: report.scope.kind, name: report.scope.kind === "all" ? "All accounts" : (accountNames[report.scope.accountId] ?? "This account") };
  return {
    all: views,
    lead,
    recent: rest.filter((v) => v.horizon === "recent"),
    strengths: rest.filter((v) => v.horizon !== "recent" && v.polarity === "strength"),
    opportunities: rest.filter((v) => v.horizon !== "recent" && v.polarity === "opportunity"),
    /* One line, like every other page's subtitle: the scope is the chooser's, the figures are these. */
    summary: `${report.scope.kind === "all" ? "Across your accounts: " : ""}${coverage.truncated ? (report.scope.kind === "all" ? "your latest " : "Your latest ") : ""}${coverage.trades} closed trades${missing ? ` (${missing} still missing a result)` : ""}${span}`,
    method: {
      ran,
      shown: report.insights.length,
      missing,
      checks: report.investigations.map((i) => ({ label: DETECTOR_LABELS[i.detector] ?? i.detector, ran: i.ran, reason: i.ran ? null : need(i) })),
      skipped: [
        /* All accounts: an account whose checks waited for results, by name, so it can be put right. */
        ...(coverage.missingResults ?? []).map((m) => ({
          label: accountNames[m.accountId] ?? "One of your accounts",
          reason: `${m.trades} closed ${m.trades === 1 ? "trade is" : "trades are"} still missing a result, so checks that measure results did not run on this account yet.`,
        })),
        ...report.investigations.filter((i) => !i.ran).map((i) => ({ label: DETECTOR_LABELS[i.detector] ?? i.detector, reason: need(i) })),
      ],
    },
    scope,
  };
}
