/**
 * When a coach reply needs the trader's trading history, and exactly which history: decided by
 * Vertsai from the trader's own words, never by the language model.
 *
 * A conversation starts with its own fixed evidence (lib/coach-facts). When the trader asks about
 * something beyond it ("my MAX50 trades last month", "this week against last week", "what happens
 * after three losses", "my last 10 NVDA trades"), this module reads their message and says what
 * Vertsai should retrieve: which dates, which instrument or setup, and which kind of evidence.
 * lib/firestore/coach-memory reads it for one account and lib/coach-memory computes it.
 *
 * Deterministic text checks only. No model call decides any of this, and nothing the model writes
 * can cause a read. Dates are resolved here, against the account's own "today", so the model is
 * handed the dates that were examined and never has to work one out.
 *
 * Pure: no I/O, no clock. The caller passes today's civil date in the account's timezone.
 */

import { accountsNamedIn, type ResolvableAccount } from "./coach-finance-intent.ts";
import { addDays, isCivilDate, longDay, shortDay, weekStartOf } from "./coach-room.ts";

/* ─────────────────────────────────────────────────────────────── periods ───── */

/**
 * A resolved span of trading days, both ends inclusive, as civil dates in the account's timezone.
 *
 *   day | week | month   a calendar unit; comparisons step back by the same unit
 *   range                anything else: explicit dates, "the last 30 days", a default window
 *   ongoing              the period's natural end is after today, so it is still in progress
 */
export interface Period {
  from: string;
  to: string;
  unit: "day" | "week" | "month" | "range";
  /** How the trader put it, for the evidence: "this week", "last month", "September". */
  label: string;
  ongoing: boolean;
}

/** "the previous trading day": the last day before today the account traded, found by reading. */
export interface PreviousTradingDay {
  unit: "previous-trading-day";
  label: string;
}

export type PeriodSpec = Period | PreviousTradingDay;

const MONTH_NAMES = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const MONTH = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const WEEKDAY_NAMES = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const WEEKDAY = "(monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)";

const NUMBER_WORDS: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18,
  nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, couple: 2, few: 3,
};
const NUMBER = "(\\d{1,3}|a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty)";
const toNumber = (word: string): number | null => (/^\d+$/u.test(word) ? Number(word) : (NUMBER_WORDS[word.toLowerCase()] ?? null));

const pad = (n: number) => String(n).padStart(2, "0");
const monthIndex = (word: string) => MONTH_NAMES.indexOf(word.slice(0, 3).toLowerCase());

function monthBounds(year: number, month: number): { from: string; to: string } {
  const from = `${year}-${pad(month + 1)}-01`;
  const next = month === 11 ? `${year + 1}-01-01` : `${year}-${pad(month + 2)}-01`;
  return { from, to: addDays(next, -1) };
}

/** A civil date from its parts, or null when the date does not exist (30 Feb). */
function civil(year: number, month: number, day: number): string | null {
  const value = `${year}-${pad(month + 1)}-${pad(day)}`;
  return isCivilDate(value) ? value : null;
}

/** A day and month without a year: the latest one on or before today. */
function latestDate(month: number, day: number, today: string): string | null {
  const year = Number(today.slice(0, 4));
  const thisYear = civil(year, month, day);
  if (thisYear && thisYear <= today) return thisYear;
  return civil(year - 1, month, day);
}

/** Clipped to today: a period never reaches into days that have not happened. */
function period(from: string, naturalTo: string, unit: Period["unit"], label: string, today: string): Period {
  return { from, to: naturalTo > today ? today : naturalTo, unit, label, ongoing: naturalTo > today };
}

function weekOf(day: string, label: string, today: string): Period {
  const start = weekStartOf(day);
  return period(start, addDays(start, 6), "week", label, today);
}

function monthOf(year: number, month: number, label: string, today: string): Period {
  const bounds = monthBounds(year, month);
  return period(bounds.from, bounds.to, "month", label, today);
}

/** A single date written by the trader: "2026-09-28", "28 Sep", "Sep 28th", "28 September 2026". */
const DATE = `(\\d{4}-\\d{2}-\\d{2}|\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH}(?:,?\\s+\\d{4})?|${MONTH}\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s+\\d{4})?)`;

function readDate(text: string, today: string): string | null {
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(text);
  if (iso) return isCivilDate(text) ? text : null;
  const dayFirst = new RegExp(`^(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH}(?:,?\\s+(\\d{4}))?$`, "iu").exec(text);
  const monthFirst = new RegExp(`^${MONTH}\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?$`, "iu").exec(text);
  const [day, month, year] = dayFirst
    ? [Number(dayFirst[1]), monthIndex(dayFirst[2]), dayFirst[3]]
    : monthFirst
      ? [Number(monthFirst[2]), monthIndex(monthFirst[1]), monthFirst[3]]
      : [0, -1, undefined];
  if (month < 0) return null;
  return year ? civil(Number(year), month, day) : latestDate(month, day, today);
}

/** The most recent given weekday on or before (or strictly before) today. */
function lastWeekday(name: string, today: string, strictlyBefore: boolean): string {
  const target = WEEKDAY_NAMES.findIndex((w) => w.startsWith(name.slice(0, 3).toLowerCase()));
  const todayIndex = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7;
  let back = (todayIndex - target + 7) % 7;
  if (back === 0 && strictlyBefore) back = 7;
  return addDays(today, -back);
}

function addMonths(day: string, months: number): string {
  const [y, m, d] = day.split("-").map(Number);
  const index = y * 12 + (m - 1) + months;
  const year = Math.floor(index / 12);
  const month = index % 12;
  const last = Number(monthBounds(year, month).to.slice(8));
  return `${year}-${pad(month + 1)}-${pad(Math.min(d, last))}`;
}

interface Found {
  at: number;
  end: number;
  /* Null for a date that doesn't exist: it still holds its place, so "30 Feb" never becomes "February". */
  spec: PeriodSpec | null;
}

const INVALID_DATE = "invalid-date" as const;
type Rule = [RegExp, (match: RegExpExecArray, today: string) => PeriodSpec | null | typeof INVALID_DATE];

/*
 * Ranges and phrases first: a longer match wins over a shorter one inside it, so "the week before
 * last" is never also read as "last", and "from 21 Sep to 25 Sep" never as two single days.
 */
const RULES: Rule[] = [
  [new RegExp(`\\b(?:from|between)\\s+${DATE}\\s+(?:to|and|until|till|through|-)\\s+${DATE}`, "giu"), (m, today) => explicitRange(m, today)],
  [new RegExp(`\\b${DATE}\\s+(?:to|until|till|through|-)\\s+${DATE}`, "giu"), (m, today) => explicitRange(m, today)],
  [new RegExp(`\\bsince\\s+${DATE}`, "giu"), (m, today) => {
    const from = readDate(m[1], today);
    return from ? period(from, today, "range", `since ${shortDay(from)}`, today) : null;
  }],
  [new RegExp(`\\b(?:the\\s+)?week\\s+(?:of|starting|beginning)\\s+${DATE}`, "giu"), (m, today) => {
    const day = readDate(m[1], today);
    return day ? weekOf(day, `the week of ${shortDay(weekStartOf(day))}`, today) : null;
  }],
  [/\b(?:the\s+)?week\s+before\s+last\b/giu, (_m, today) => weekOf(addDays(weekStartOf(today), -14), "the week before last", today)],
  [/\b(?:the\s+)?month\s+before\s+last\b/giu, (_m, today) => {
    const at = addMonths(`${today.slice(0, 7)}-01`, -2);
    return monthOf(Number(at.slice(0, 4)), Number(at.slice(5, 7)) - 1, "the month before last", today);
  }],
  [/\b(?:the\s+)?(?:previous|prior|last)\s+trading\s+day\b|\bthe\s+last\s+day\s+i\s+traded\b|\bmy\s+last\s+(?:trading\s+)?session\b/giu, () => ({ unit: "previous-trading-day", label: "their previous trading day" })],
  [new RegExp(`\\b(?:the\\s+)?(?:last|past|previous|prior)\\s+${NUMBER}\\s+(days?|weeks?|months?)\\b`, "giu"), (m, today) => {
    const n = toNumber(m[1]);
    if (!n || n > 366) return null;
    const unit = m[2].toLowerCase().replace(/s$/u, "");
    const from = unit === "month" ? addDays(addMonths(today, -n), 1) : addDays(today, -(unit === "week" ? n * 7 : n) + 1);
    return period(from, today, "range", `the last ${n} ${unit}${n === 1 ? "" : "s"}`, today);
  }],
  [/\btoday\b|\bthis\s+(?:morning|session|afternoon)\b/giu, (_m, today) => period(today, today, "day", "today", today)],
  [/\byesterday\b/giu, (_m, today) => period(addDays(today, -1), addDays(today, -1), "day", "yesterday", today)],
  [/\bthis\s+week\b|\bthe\s+week\s+so\s+far\b/giu, (_m, today) => weekOf(today, "this week", today)],
  [/\b(?:last|previous|prior)\s+week\b|\bthe\s+week\s+before\b/giu, (_m, today) => weekOf(addDays(weekStartOf(today), -7), "last week", today)],
  [/\bthis\s+month\b|\bthe\s+month\s+so\s+far\b/giu, (_m, today) => monthOf(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1, "this month", today)],
  [/\b(?:last|previous|prior)\s+month\b|\bthe\s+month\s+before\b/giu, (_m, today) => {
    const at = addMonths(`${today.slice(0, 7)}-01`, -1);
    return monthOf(Number(at.slice(0, 4)), Number(at.slice(5, 7)) - 1, "last month", today);
  }],
  [new RegExp(`\\b(last|this|on|past)\\s+${WEEKDAY}\\b(?!s)`, "giu"), (m, today) => {
    const day = lastWeekday(m[2], today, m[1].toLowerCase() === "last" || m[1].toLowerCase() === "past");
    const name = WEEKDAY_NAMES.find((w) => w.startsWith(m[2].slice(0, 3).toLowerCase()))!;
    return period(day, day, "day", `${m[1].toLowerCase()} ${name[0].toUpperCase()}${name.slice(1)}`, today);
  }],
  [new RegExp(`\\b${DATE}`, "giu"), (m, today) => {
    const day = readDate(m[1], today);
    return day ? period(day, day, "day", longDay(day), today) : INVALID_DATE;
  }],
  /* A month by name: "in September", "September 2026", or a capitalised name on its own. "May" and "March" are words too, so alone they need a lead-in. */
  [new RegExp(`\\b(?:(?:in|during|for|of|through|over|across)\\s+)?${MONTH}(?:\\s+(\\d{4}))?\\b`, "giu"), (m, today) => monthByName(m, today)],
  [new RegExp(`\\b(in|during|for|of|through|over|across)\\s+${MONTH}(?:\\s+(\\d{4}))?\\b`, "giu"), (m, today) => monthByName([m[0], m[2], m[3]] as unknown as RegExpExecArray, today, true)],
];

function explicitRange(m: RegExpExecArray, today: string): Period | null {
  const dates = [...m[0].matchAll(new RegExp(DATE, "giu"))].map((d) => readDate(d[0], today));
  const [from, to] = dates;
  if (!from || !to) return null;
  const [a, b] = from <= to ? [from, to] : [to, from];
  return period(a, b, "range", `${shortDay(a)} to ${shortDay(b)}`, today);
}

function monthByName(m: RegExpExecArray, today: string, ledIn = false): Period | null {
  const word = m[1];
  const index = monthIndex(word);
  if (index < 0) return null;
  /* Lower-case month names, and "may"/"march" without a lead-in, are ordinary words here. */
  if (!ledIn && (word[0] !== word[0].toUpperCase() || ((index === 2 || index === 4) && !m[2] && !/^(?:in|during|for|of|through|over|across)\s/iu.test(m[0])))) return null;
  const year = m[2] ? Number(m[2]) : Number(today.slice(0, 4)) - (index > Number(today.slice(5, 7)) - 1 ? 1 : 0);
  return monthOf(year, index, `${MONTH_LONG[index]} ${year}`, today);
}

/** Every period the text names, in the order written. Overlapping matches keep the longest. */
export function periodsIn(text: string, today: string): PeriodSpec[] {
  const found: Found[] = [];
  for (const [pattern, read] of RULES) {
    pattern.lastIndex = 0;
    for (const match of text.matchAll(pattern)) {
      const spec = read(match, today);
      if (spec) found.push({ at: match.index!, end: match.index! + match[0].length, spec: spec === INVALID_DATE ? null : spec });
    }
  }
  found.sort((a, b) => a.at - b.at || b.end - b.at - (a.end - a.at));
  const kept: Found[] = [];
  for (const f of found) {
    const overlaps = kept.some((k) => f.at < k.end && k.at < f.end);
    if (!overlaps) kept.push(f);
  }
  const unique: PeriodSpec[] = [];
  for (const { spec } of kept) {
    if (!spec) continue;
    const same = unique.some((u) => (u.unit === "previous-trading-day" ? spec.unit === u.unit : spec.unit !== "previous-trading-day" && spec.from === u.from && spec.to === (u as Period).to));
    if (!same) unique.push(spec);
  }
  return unique;
}

/** The period of the same kind just before this one: the week before a week, the month before a month. */
export function previousPeriod(p: Period): Period {
  if (p.unit === "day") {
    const day = addDays(p.from, -1);
    return { from: day, to: day, unit: "day", label: `the day before (${longDay(day)})`, ongoing: false };
  }
  if (p.unit === "week") {
    const from = addDays(p.from, -7);
    return { from, to: addDays(from, 6), unit: "week", label: "the week before", ongoing: false };
  }
  if (p.unit === "month") {
    const from = addMonths(p.from, -1);
    return { from, to: addDays(p.from, -1), unit: "month", label: "the month before", ongoing: false };
  }
  /* A range: the same number of days, ending the day before it starts. */
  const days = Math.round((Date.parse(`${p.to}T00:00:00Z`) - Date.parse(`${p.from}T00:00:00Z`)) / 86_400_000) + 1;
  const to = addDays(p.from, -1);
  return { from: addDays(to, -(days - 1)), to, unit: "range", label: `the ${days} days before`, ongoing: false };
}

/* ─────────────────────────────────────────────────────────────── the ask ───── */

/**
 * What the trader's message asks Vertsai to look at, before any record is read.
 *
 * Symbol and setup are only candidates here: whether a word is an instrument they traded, or a
 * setup in their playbook, is decided against their own records (lib/firestore/coach-memory).
 */
export interface MemoryIntent {
  periods: PeriodSpec[];
  /** They asked to compare ("compare", "vs", "than", "against", "the week before"). */
  compare: boolean;
  /** "my last 10 trades": how many, at most LAST_TRADES_MAX. */
  lastN: number | null;
  /** "after three losses", "after a loss", "losing streaks": how many losses in a row. */
  streak: number | null;
  /** "on Mondays", "day of the week": results by weekday. */
  weekday: boolean;
  /** Words that might be an instrument: written in capitals, as "$xyz", or as "xyz trades". */
  symbols: { token: string; explicit: boolean }[];
  /** The words before "setup"/"strategy", if they named one that way ("my Opening Range setup"). */
  setupPhrase: string | null;
  /** They mention a setup, play or playbook at all, so the trader's setup names are worth matching. */
  mentionsSetup: boolean;
  /** "recently", "lately": the last 30 days. */
  recent: boolean;
  /** "usually", "tend to", "always": a habit, which one day can't show. */
  habitual: boolean;
  /** They are asking or asking Vertsai to look, not just telling ("I need to slow down after a loss"). */
  question: boolean;
  /** Words that say they are asking about how they traded, not only mentioning a time. */
  cue: boolean;
  /** "in one day", "same session": a streak counted within one trading day. Otherwise a streak runs across days. */
  sameDay: boolean;
  /** Any comparing word, or "which account": possibly a comparison of two accounts, decided against their names. */
  compareWord: boolean;
  /** "which account", "my accounts", "both accounts": they are asking about their accounts against each other. */
  accountsPlural: boolean;
}

export const LAST_TRADES_DEFAULT = 10;
export const LAST_TRADES_MAX = 20;
export const STREAK_DEFAULT = 3;
/** The window for a pattern question with no dates: long enough to find a pattern, still bounded. */
export const PATTERN_WINDOW_DAYS = 90;
export const RECENT_WINDOW_DAYS = 30;

const CUE =
  /\b(?:trad(?:e|es|ed|ing)|perform(?:ed|ing|ance)?|results?|p&l|pnl|p\/l|profits?|profitable|loss(?:es)?|losing|lost|wins?|won|winning|winners?|losers?|green|red|stats?|statistics|numbers|record|history|compare|comparison|versus|vs|look(?:ed|ing)?\s+at|review|went|go(?:ne)?|doing|done|happen(?:s|ed)?|how\s+(?:did|have|has|was|were|am|is|are|do)|what\s+(?:did|happened|happens))\b/iu;
const COMPARE = /\b(?:compar(?:e|ed|ing|ison)|vs\.?|versus|than|differen(?:t|ce|tly)|better|worse|improv(?:e|ed|ing))\b/iu;
const LAST_N = new RegExp(`\\b(?:my\\s+)?(?:last|latest|recent|past|previous)\\s+${NUMBER}\\s+(?:([A-Za-z$][\\w./-]{0,15})\\s+)?(?:trades|trade)\\b`, "iu");
const STREAK_PATTERNS: [RegExp, (m: RegExpExecArray) => number | null][] = [
  [new RegExp(`\\bafter\\s+(?:my\\s+|i\\s+(?:take|took|have|had|get|got|hit)\\s+|taking\\s+|having\\s+|)${NUMBER}\\s+(?:(?:straight|consecutive)\\s+)?(?:loss(?:es)?|losing\\s+trades?|losers?|red\\s+trades?)`, "iu"), (m) => toNumber(m[1])],
  [new RegExp(`\\b${NUMBER}\\s+(?:loss(?:es)?|losing\\s+trades?|losers?)\\s+in\\s+a\\s+row`, "iu"), (m) => toNumber(m[1])],
  [/\blosing\s+streaks?\b|\bstreaks?\s+of\s+losses\b|\bafter\s+(?:a\s+)?(?:string|run)\s+of\s+losses\b/iu, () => STREAK_DEFAULT],
];
const WEEKDAY_ANALYSIS = /\b(?:mondays|tuesdays|wednesdays|thursdays|fridays|saturdays|sundays|day\s+of\s+(?:the\s+)?week|days\s+of\s+(?:the\s+)?week|weekdays?|which\s+days?|what\s+days?|certain\s+days|every\s+(?:monday|tuesday|wednesday|thursday|friday))\b/iu;
const RECENT = /\b(?:recently|lately|these\s+days|of\s+late)\b/iu;
const QUESTION = /\?|\b(?:what|how|when|which|do\s+i|does|did|show\s+me|tell\s+me|look\s+at|check|compare|pull\s+up|go\s+through)\b/iu;
const SAME_DAY = /\b(?:in|within|on)\s+(?:one|a|the\s+same|a\s+single|the\s+one)\s+(?:trading\s+)?(?:day|session)\b|\bsame\s+(?:trading\s+)?(?:day|session)\b|\bintraday\b|\bper\s+(?:day|session)\b/iu;
const ACCOUNTS_PLURAL = /\bwhich\s+(?:of\s+(?:my|the)\s+)?(?:two\s+)?accounts?\b|\b(?:between|across|both(?:\s+of)?|compare|comparing)\s+(?:my\s+|the\s+)?(?:two\s+)?accounts\b|\b(?:my|the|two|all)\s+(?:two\s+)?accounts\b/iu;
const HABITUAL = /\b(?:usually|generally|typically|normally|tend\s+to|tends\s+to|always|often|ever|every\s+time|whenever)\b/iu;
const SETUP_WORD = /\b(?:setups?|playbook|strateg(?:y|ies)|plays?)\b/iu;
const SETUP_PHRASE = /\b(?:my|the|this|that|our)\s+((?:[\w&'+-]+\s+){0,5}?[\w&'+-]+)\s+(?:setup|strategy|play)s?\b/iu;

/*
 * Capitalised words that are not instruments: pronouns, time words, trading jargon. Only used to
 * skip obvious non-candidates; every candidate is still checked against their own trades.
 */
const NOT_SYMBOLS = new Set(
  "I A AM PM OK ET EST EDT CT CST PST UTC US USA USD EUR GBP PNL PL P&L RR R ATR VWAP EMA SMA RSI MACD ORB HOD LOD PDH PDL FOMC CPI NFP AI ATH TP SL BE MAX MIN TODAY WEEK MONTH YES NO NOT DONT IM IVE ID LOL OMG FYI ASAP EOD EOW YTD MTD QA".split(" "),
);
const COMMON_WORDS = new Set(
  "my the last latest recent past previous those these all losing winning losing green red good bad big small long short funded evaluation eval cash personal live sim demo practice morning afternoon open closed early late best worst first other more few".split(" "),
);

function symbolCandidates(text: string, lastNWord: string | undefined): { token: string; explicit: boolean }[] {
  const found = new Map<string, boolean>();
  const add = (token: string, explicit: boolean) => {
    const upper = token.replace(/^\$/u, "").toUpperCase();
    if (!/^[A-Z][A-Z0-9./-]{0,15}$/u.test(upper) || NOT_SYMBOLS.has(upper)) return;
    found.set(upper, (found.get(upper) ?? false) || explicit);
  };
  if (lastNWord && !COMMON_WORDS.has(lastNWord.toLowerCase())) add(lastNWord, true);
  for (const m of text.matchAll(/\$([A-Za-z][\w./-]{0,15})\b/gu)) add(m[1], true);
  for (const m of text.matchAll(/\b([A-Za-z][\w./-]{0,15})\s+(?:trades|positions)\b/gu)) {
    if (!COMMON_WORDS.has(m[1].toLowerCase()) && /[A-Z]/u.test(m[1]) && m[1] === m[1].toUpperCase()) add(m[1], true);
  }
  for (const m of text.matchAll(/\b([A-Z][A-Z0-9]{1,7})\b/gu)) add(m[1], false);
  return [...found.entries()].slice(0, 4).map(([token, explicit]) => ({ token, explicit }));
}

/** What the trader's message asks for. `today` is the account's civil date (lib/trading/finance-period todayIn). */
export function readMemoryIntent(text: string, today: string): MemoryIntent {
  const weekday = WEEKDAY_ANALYSIS.test(text);
  const lastN = LAST_N.exec(text);
  let streak: number | null = null;
  for (const [pattern, read] of STREAK_PATTERNS) {
    const match = pattern.exec(text);
    if (match) {
      streak = read(match);
      break;
    }
  }
  /* "on Mondays" asks about every Monday, so a single Monday is not also looked for. */
  const periods = periodsIn(text, today).filter((p) => !(weekday && p.unit === "day" && /\b(?:on|this|last|past)\s+\w+day$/iu.test(p.label)));
  const setupPhrase = SETUP_PHRASE.exec(text)?.[1] ?? null;
  return {
    periods,
    compare: COMPARE.test(text) && periods.length > 0,
    lastN: lastN ? Math.min(Math.max(toNumber(lastN[1]) ?? LAST_TRADES_DEFAULT, 1), LAST_TRADES_MAX) : null,
    streak: streak && streak >= 1 && streak <= 10 ? streak : null,
    weekday,
    symbols: symbolCandidates(text, lastN?.[2]),
    setupPhrase: setupPhrase && !COMMON_WORDS.has(setupPhrase.toLowerCase()) ? setupPhrase : null,
    mentionsSetup: SETUP_WORD.test(text),
    recent: RECENT.test(text),
    habitual: HABITUAL.test(text),
    question: QUESTION.test(text),
    cue: CUE.test(text),
    sameDay: SAME_DAY.test(text),
    compareWord: COMPARE.test(text) || ACCOUNTS_PLURAL.test(text),
    accountsPlural: ACCOUNTS_PLURAL.test(text),
  };
}

/**
 * Whether the message asks for trading history at all, before anything is read. A time on its own
 * ("today I felt calm") is not a question about their trading; a time with a trading cue is.
 * Instruments and setups by name are decided after reading (lib/firestore/coach-memory), and only
 * for a message this already finds relevant, or one that mentions a setup.
 */
export function memoryRelevant(intent: MemoryIntent): boolean {
  if (intent.lastN !== null) return true;
  /* "after a loss" is said as often as it is asked: only a question about it reads history. */
  if (intent.streak !== null) return intent.question || intent.habitual;
  if (intent.symbols.some((s) => s.explicit)) return true;
  /* "Which of my accounts is going better?" is about their trading whatever words it uses. */
  if (intent.accountsPlural && intent.compareWord) return true;
  if (!intent.cue) return false;
  return intent.periods.length > 0 || intent.weekday || intent.recent;
}

/* ───────────────────────────────────────────────────────────── the request ───── */

export interface SetupRef {
  id: string;
  name: string;
}

/** An account a request is about: its id and display name, nothing more. */
export interface AccountRef {
  id: string;
  name: string;
}

/**
 * Exactly what Vertsai will read and compute: one account, resolved dates, an optional instrument
 * or setup. Its key identifies the evidence, so the same request is never read twice while it holds.
 */
export type MemoryRequest =
  | { analysis: "summary"; period: Period; symbol: string | null; setup: SetupRef | null }
  | { analysis: "last-trades"; count: number; symbol: string | null; setup: SetupRef | null }
  | { analysis: "compare"; periods: [Period, Period]; symbol: string | null; setup: SetupRef | null }
  | { analysis: "after-losses"; streak: number; sameDay: boolean; period: Period; symbol: string | null; setup: SetupRef | null }
  | { analysis: "weekday"; period: Period; symbol: string | null; setup: SetupRef | null }
  /* Two accounts over the same dates: each read and computed on its own, then set side by side. */
  | { analysis: "accounts"; accounts: [AccountRef, AccountRef]; period: Period; symbol: string | null; setup: SetupRef | null };

/* A window Vertsai chose because they gave no dates: said so, so the coach answers from it rather than asking for dates. */
export function defaultWindow(days: number, today: string, label = `the last ${days} days, chosen by Vertsai as no dates were given`): Period {
  return { from: addDays(today, -(days - 1)), to: today, unit: "range", label, ongoing: false };
}

/**
 * The request, from the intent and what was found in the trader's records: the instrument and
 * setup (already checked as theirs), and the previous trading day if they asked for it. Null when
 * the message, read against their records, asks for nothing Vertsai can look up.
 */
export function memoryRequest(
  intent: MemoryIntent,
  found: { symbol: string | null; setup: SetupRef | null; previousTradingDay: string | null; accounts?: [AccountRef, AccountRef] | null },
  today: string,
): MemoryRequest | null {
  const periods = intent.periods.flatMap((spec): Period[] => {
    if (spec.unit !== "previous-trading-day") return [spec];
    const day = found.previousTradingDay;
    return day ? [{ from: day, to: day, unit: "day", label: `their previous trading day (${longDay(day)})`, ongoing: false }] : [];
  });
  /* They asked for the previous trading day, and there is none: an empty day before today says so honestly. */
  if (intent.periods.some((p) => p.unit === "previous-trading-day") && !found.previousTradingDay) {
    periods.push({ from: addDays(today, -1), to: addDays(today, -1), unit: "day", label: "their previous trading day (none found before today)", ongoing: false });
  }
  const { symbol, setup } = found;
  const filters = { symbol, setup };
  const window = (days: number) => periods[0] ?? (intent.recent ? defaultWindow(RECENT_WINDOW_DAYS, today) : defaultWindow(days, today));
  /*
   * A pattern ("what usually happens after three losses") is looked for over a span. A single day
   * mentioned in passing ("before we get into today") doesn't narrow a habit to that day; a single
   * day asked about plainly ("after my three losses yesterday") does.
   */
  const patternWindow = () => {
    const span = periods.find((p) => p.unit !== "day");
    if (span) return span;
    if (periods.length && !intent.habitual) return periods[0];
    return intent.recent ? defaultWindow(RECENT_WINDOW_DAYS, today) : defaultWindow(PATTERN_WINDOW_DAYS, today);
  };

  /* Two accounts: one span (the first they named, or the last 30 days), both accounts over it. */
  if (found.accounts) return { analysis: "accounts", accounts: found.accounts, period: periods[0] ?? defaultWindow(RECENT_WINDOW_DAYS, today), ...filters };
  if (intent.streak !== null) return { analysis: "after-losses", streak: intent.streak, sameDay: intent.sameDay, period: patternWindow(), ...filters };
  if (intent.weekday) return { analysis: "weekday", period: patternWindow(), ...filters };
  if (periods.length >= 2 || (intent.compare && periods.length === 1)) {
    const [first, second] = periods.length >= 2 ? periods : [periods[0], previousPeriod(periods[0])];
    /* The later period first: "this week" against "last week", whatever order they were written in. */
    const ordered: [Period, Period] = first.from >= second.from ? [first, second] : [second, first];
    return { analysis: "compare", periods: ordered, ...filters };
  }
  if (periods.length === 1) return { analysis: "summary", period: periods[0], ...filters };
  if (intent.lastN !== null) return { analysis: "last-trades", count: intent.lastN, ...filters };
  if (symbol || setup) {
    return symbol && !setup && !intent.recent
      ? { analysis: "last-trades", count: LAST_TRADES_DEFAULT, ...filters }
      : { analysis: "summary", period: window(PATTERN_WINDOW_DAYS), ...filters };
  }
  if (intent.recent && intent.cue) return { analysis: "summary", period: defaultWindow(RECENT_WINDOW_DAYS, today), ...filters };
  return null;
}

/** A stable identity for a request on one account: the same key is the same evidence. */
export function requestKey(accountId: string, request: MemoryRequest): string {
  const span = (p: Period) => `${p.from}..${p.to}`;
  const filter = `${request.symbol ?? ""}|${request.setup?.id ?? ""}`;
  switch (request.analysis) {
    case "summary":
      return `${accountId}|summary|${span(request.period)}|${filter}`;
    case "last-trades":
      return `${accountId}|last|${request.count}|${filter}`;
    case "compare":
      return `${accountId}|compare|${span(request.periods[0])}|${span(request.periods[1])}|${filter}`;
    case "after-losses":
      return `${accountId}|after-losses|${request.streak}${request.sameDay ? "|same-day" : ""}|${span(request.period)}|${filter}`;
    case "weekday":
      return `${accountId}|weekday|${span(request.period)}|${filter}`;
    case "accounts":
      return `${request.accounts.map((a) => a.id).join("+")}|accounts|${span(request.period)}|${filter}`;
  }
}

/** Whether a request's evidence can still change: it reaches today, or it is "the latest N". */
export function requestOpen(request: MemoryRequest, today: string): boolean {
  switch (request.analysis) {
    case "last-trades":
      return true;
    case "compare":
      return request.periods.some((p) => p.to >= today);
    default:
      return request.period.to >= today;
  }
}

/** The trader's setup a text names: by name (any case, the part before brackets is enough), or by the words before "setup". */
export function setupNamedIn(text: string, phrase: string | null, setups: readonly SetupRef[]): SetupRef | "ambiguous" | null {
  const norm = (value: string) => ` ${value.toLowerCase().replace(/\([^)]*\)/gu, " ").replace(/\b(?:setup|strategy|play)s?\b/gu, " ").replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;
  const haystack = norm(text);
  const byName = setups.filter((s) => norm(s.name).trim().length > 1 && haystack.includes(norm(s.name)));
  if (byName.length === 1) return byName[0];
  if (byName.length > 1) {
    /* The longest name wins when one contains the other ("Opening Range" inside "Opening Range Retest"). */
    const longest = [...byName].sort((a, b) => norm(b.name).length - norm(a.name).length);
    return norm(longest[0].name).includes(norm(longest[1].name).trim()) && norm(longest[0].name).length > norm(longest[1].name).length ? longest[0] : "ambiguous";
  }
  if (!phrase) return null;
  const wanted = norm(phrase);
  if (wanted.trim().length < 2) return null;
  const partial = setups.filter((s) => norm(s.name).includes(wanted));
  return partial.length === 1 ? partial[0] : partial.length > 1 ? "ambiguous" : null;
}

/** Said in the evidence: what was examined, in words and dates. */
export function describePeriod(p: Period): string {
  const span = p.from === p.to ? longDay(p.from) : `${shortDay(p.from)} to ${shortDay(p.to)}`;
  return `${p.label} (${span}${p.ongoing ? ", still in progress" : ""})`;
}

/* ───────────────────────────────────────────────────────────── which account ───── */

export interface AccountClues {
  /** What the trader just wrote. */
  latest: string;
  /** The message that asked for history, when the latest one answers "which account?". */
  asked: string | null;
  /** Their earlier messages, newest first, not including `latest` or `asked`. */
  earlier: readonly string[];
  /** The account the conversation is about, when Vertsai knows it (lib/coach-room AccountScope). */
  scopeAccountId: string | null;
  /** The account the last history looked at in this conversation, so a follow-up stays on it. */
  lastMemoryAccountId: string | null;
}

/** How many of the trader's earlier messages may still say which account they mean. */
export const MEMORY_LOOKBACK = 10;

/**
 * Which one account to look at, or ambiguous (the coach asks). Never all of them.
 *
 *   1. the account the latest message names (by name, or as their only account of a kind);
 *      two named at once is ambiguous: Vertsai looks at one account at a time
 *   2. the account named in the message that asked, when the latest answers "which account?"
 *   3. the account the last history in this conversation looked at: a follow-up stays on it
 *   4. the account the conversation is about
 *   5. their only account
 *   6. the account an earlier message named
 */
/** One account, or ambiguous: with the accounts their words fit, by name, when there were several. */
export type MemoryAccountResolution = { kind: "account"; accountId: string } | { kind: "ambiguous"; options: string[] };

/** The most account names offered back to the trader in one question. */
export const ASK_OPTIONS_MAX = 4;

export function resolveMemoryAccount(clues: AccountClues, accounts: readonly ResolvableAccount[]): MemoryAccountResolution {
  const owned = (id: string | null) => (id && accounts.some((a) => a.id === id) ? id : null);
  for (const text of [clues.latest, clues.asked]) {
    if (!text) continue;
    const named = namedForMemory(text, accounts);
    if (named.length === 1) return { kind: "account", accountId: named[0].id };
    /* Words that try to name an account and don't settle on one are asked about, never replaced by a default. */
    if (named.length > 1 || namesAnUnknownAccount(text)) return { kind: "ambiguous", options: named.slice(0, ASK_OPTIONS_MAX).map((a) => a.name) };
  }
  const known = owned(clues.lastMemoryAccountId) ?? owned(clues.scopeAccountId) ?? (accounts.length === 1 ? accounts[0].id : null);
  if (known) return { kind: "account", accountId: known };
  for (const text of clues.earlier.slice(0, MEMORY_LOOKBACK)) {
    const named = namedForMemory(text, accounts);
    if (named.length === 1) return { kind: "account", accountId: named[0].id };
    if (named.length > 1) break;
  }
  return { kind: "ambiguous", options: [] };
}

const plain = (text: string) => ` ${text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;

/**
 * The accounts a text names, as Finance reads names (lib/coach-finance-intent accountsNamedIn), and
 * also by the name without a bracketed note, as people say it: "QA Coach" for "QA Coach (synthetic)".
 * Every account the short form fits is returned: two fitting is ambiguous, never a guess.
 */
export function namedForMemory(text: string, accounts: readonly ResolvableAccount[]): ResolvableAccount[] {
  const named = accountsNamedIn(text, accounts);
  if (named.length) return named;
  const haystack = plain(text);
  const short = accounts.filter((a) => {
    const core = plain(a.name.replace(/\([^)]*\)/gu, " "));
    return core !== plain(a.name) && core.trim().length >= 3 && haystack.includes(core);
  });
  return short;
}

/* "this account", "my main account": words that point at an account without naming one. */
const NOT_A_NAME = /^(?:this|that|my|the|same|other|main|trading|one|own|an?|which|what|whole|entire|every|each|all|current|new|old)$/iu;

/**
 * Whether the text tries to name an account Vertsai doesn't recognise: "my Topstep account" when no
 * account is called that. Only called once no account name matched, so a match never reaches here.
 * A capital kind ("my funded account") is already matched, or ambiguous, by accountsNamedIn.
 */
export function namesAnUnknownAccount(text: string): boolean {
  for (const match of text.matchAll(/\b(?:my|the|on|in|from|for)\s+((?:[\w&'.-]+\s+){0,3}?[\w&'.-]+)\s+account\b/giu)) {
    const words = match[1].split(/\s+/u).filter((w) => !NOT_A_NAME.test(w));
    if (words.length && !words.every((w) => /^(?:funded|evaluation|eval|challenge|personal|cash|brokerage|prop)$/iu.test(w))) return true;
  }
  return false;
}

/* ───────────────────────────────────────────────────── two accounts at once ───── */

/* What a capital kind is called, for "compare MAX50 with my evaluation account". */
const KIND_NAMES: Record<ResolvableAccount["capitalKind"], RegExp> = {
  funded: /\bfunded\b/iu,
  evaluation: /\b(?:evaluation|eval|challenge)\b/iu,
  cash: /\b(?:personal|cash|brokerage)\b/iu,
};

/**
 * Every account a text names, in the order written: by full name, by name without its bracketed
 * note (every account that fits), and by kind ("my evaluation account") when exactly one account of
 * that kind is not already named. Used to find the two accounts of a comparison.
 */
export function accountsIn(text: string, accounts: readonly ResolvableAccount[]): ResolvableAccount[] {
  const haystack = plain(text);
  const at = (needle: string) => haystack.indexOf(needle);
  const found = new Map<string, { account: ResolvableAccount; at: number }>();
  for (const account of accounts) {
    const full = plain(account.name);
    const core = plain(account.name.replace(/\([^)]*\)/gu, " "));
    const where = full.trim() && at(full) >= 0 ? at(full) : core.trim().length >= 3 && at(core) >= 0 ? at(core) : -1;
    if (where >= 0) found.set(account.id, { account, at: where });
  }
  /* A name inside a longer name ("QA Coach" inside "QA Coach Funded") is that longer account only. */
  for (const [id, { account }] of found) {
    const own = plain(account.name.replace(/\([^)]*\)/gu, " "));
    if ([...found.values()].some((other) => other.account.id !== id && plain(other.account.name).includes(own) && plain(other.account.name).length > own.length && haystack.includes(plain(other.account.name)))) found.delete(id);
  }
  for (const kind of Object.keys(KIND_NAMES) as ResolvableAccount["capitalKind"][]) {
    const match = KIND_NAMES[kind].exec(text);
    if (!match) continue;
    const rest = accounts.filter((a) => !a.archived && a.capitalKind === kind && !found.has(a.id));
    const named = [...found.values()].some((f) => plain(f.account.name).includes(plain(match[0])));
    if (rest.length === 1 && !named) found.set(rest[0].id, { account: rest[0], at: match.index });
  }
  return [...found.values()].sort((a, b) => a.at - b.at).map((f) => f.account);
}

export interface ComparisonClues extends AccountClues {
  /** The request (the latest message, or the one that asked) compares something. */
  comparing: boolean;
  /** It speaks of their accounts against each other ("which account", "my accounts"). */
  accountsPlural: boolean;
  /** The coach is waiting for them to say which two accounts. */
  pairAsked: boolean;
  /** The two accounts the last history in this conversation compared, if it compared two. */
  lastPair: readonly [string, string] | null;
  /**
   * The request is a plain look at dates (no streak, weekday or "latest N"): the only kind two accounts
   * are compared on, and the only follow-up that stays on the last pair ("and last month?").
   */
  plainFollowUp: boolean;
}

export type AccountsResolution = MemoryAccountResolution | { kind: "pair"; accountIds: [string, string] } | { kind: "ambiguous-pair"; options: string[] };

/**
 * One account, two accounts, or a question. Two only when the request compares accounts: both named
 * (or one named and the other the only one of the kind they name), the pair last compared, or their
 * only two accounts. Never more than two, and never every account: past that the coach asks which two.
 */
export function resolveMemoryAccounts(clues: ComparisonClues, accounts: readonly ResolvableAccount[]): AccountsResolution {
  const named: ResolvableAccount[] = [];
  for (const text of [clues.latest, clues.asked]) {
    for (const account of text ? accountsIn(text, accounts) : []) if (!named.includes(account)) named.push(account);
  }
  const owned = (ids: readonly string[] | null) => (ids && ids.every((id) => accounts.some((a) => a.id === id)) ? ids : null);
  const lastPair = owned(clues.lastPair);
  /* Patterns (streaks, weekdays, the latest N) are one account at a time: naming two for one is a question. */
  const wantsTwo = clues.plainFollowUp && (clues.pairAsked || (clues.comparing && (named.length >= 2 || clues.accountsPlural)) || (named.length === 0 && lastPair !== null && !clues.accountsPlural));
  if (!wantsTwo) return resolveMemoryAccount({ ...clues, lastMemoryAccountId: lastPair ? null : clues.lastMemoryAccountId }, accounts);

  const options = named.slice(0, ASK_OPTIONS_MAX).map((a) => a.name);
  if (named.length === 2) return { kind: "pair", accountIds: [named[0].id, named[1].id] };
  if (named.length > 2) return { kind: "ambiguous-pair", options };
  /* The last pair carries a plain follow-up; a question about "my accounts" in general is asked again. */
  if (named.length === 0 && lastPair && !clues.accountsPlural) return { kind: "pair", accountIds: [lastPair[0], lastPair[1]] };
  const active = accounts.filter((a) => !a.archived);
  const only = accounts.length === 2 ? accounts : active.length === 2 ? active : null;
  if (only && (named.length === 0 || only.includes(named[0]))) {
    const first = named[0] ?? only[0];
    const second = only.find((a) => a !== first)!;
    return { kind: "pair", accountIds: [first.id, second.id] };
  }
  return { kind: "ambiguous-pair", options };
}

/** Words of the trader's account names, which are never read as an instrument ("my MAX50 trades"). */
export function accountWords(accounts: readonly Pick<ResolvableAccount, "name">[]): Set<string> {
  return new Set(accounts.flatMap((a) => a.name.toUpperCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)));
}
