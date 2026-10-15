/**
 * What the Development screens say, as data: every sentence deterministic, every figure Vertsai's.
 *
 * The screens draw this and nothing else, so the words a trader reads and the words Coach is
 * handed (lib/development/coach-handoff) come from one place. Language rules, from the directive:
 * observable behaviour only, no judgement of the trader, no targets Vertsai cannot defend, and
 * results described as context, never as the verdict.
 *
 * Pure and client-safe.
 */

import { DIRECTIVE } from "./directive.ts";
import { ordinal, windowLabel } from "./evaluators/index.ts";
import type { Baseline, Evaluation, Focus, FocusRule, FocusScope, OutcomeGroup, Progress, ReviewReason } from "./types.ts";

/* ─────────────────────────────────────────────────────────────── the rule ───── */

export interface RuleCopy {
  title: string;
  /** The behaviour, as the trader would say it to themselves. */
  behaviour: string;
  situation: { one: string; many: string };
  /** How a followed and a missed situation are labelled on the track. */
  followed: string;
  missed: string;
  /** What counts as a situation and as following it, in plain words. */
  definition: string;
}

const hh = (hour: number) => `${String(hour).padStart(2, "0")}:00`;

export function ruleCopy(rule: FocusRule): RuleCopy {
  switch (rule.family) {
    case "post-loss-reset":
      return {
        title: "Reset after a loss",
        behaviour: `After a losing trade, wait ${rule.minutes} minutes before opening the next one.`,
        situation: { one: "loss", many: "losses" },
        followed: "Reset",
        missed: `Next trade within ${rule.minutes} min`,
        definition: `Every losing trade is a situation. It counts as followed when no new trade opened on that account in the ${rule.minutes} minutes after the loss closed. A trade that was already open does not count against you.`,
      };
    case "session-limit":
      return {
        title: `Finish within ${rule.maxTrades} trades`,
        behaviour: `End each session by your ${ordinal(rule.maxTrades)} trade.`,
        situation: { one: "session", many: "sessions" },
        followed: `${rule.maxTrades} or fewer`,
        missed: `More than ${rule.maxTrades}`,
        definition: `Each session, one account on one trading day, is a situation. It counts as followed when the session ends with ${rule.maxTrades} trades or fewer. A session still in progress is counted once its day is over, or as soon as a trade goes past the limit.`,
      };
    case "time-window":
      return {
        title: `Keep ${windowLabel(rule.hour)} clear`,
        behaviour: `On days you trade, don't open a trade between ${hh(rule.hour)} and ${hh((rule.hour + 1) % 24)}.`,
        situation: { one: "trading day", many: "trading days" },
        followed: "Kept clear",
        missed: `Traded ${windowLabel(rule.hour)}`,
        definition: `Each day you trade is a situation. It counts as followed when no trade opened between ${hh(rule.hour)} and ${hh((rule.hour + 1) % 24)}, on that account's own clock. A day still in progress is counted once it is over, or as soon as a trade opens in that hour.`,
      };
  }
}

/**
 * The skill a counted habit builds, as the start page suggests it (option C, approved 2026-10-13):
 * waiting out a loss is emotional regulation; trading less, or not at a set hour, is patience.
 * Display only for now: choosing another skill and storing it come with the brief's section 8.
 */
export function suggestedSkill(rule: FocusRule): string {
  return rule.family === "post-loss-reset" ? "Emotional regulation" : "Patience";
}

/** The habit as the trader would say it to themselves, first person (the start page's rule line). */
export function ruleSentence(rule: FocusRule): string {
  switch (rule.family) {
    case "post-loss-reset":
      return `After a losing trade, I wait ${rule.minutes} minutes before the next one.`;
    case "session-limit":
      return `I stop after ${rule.maxTrades} trades a day.`;
    case "time-window":
      return `I don't open trades between ${hh(rule.hour)} and ${hh((rule.hour + 1) % 24)}.`;
  }
}

/** The problem a counted habit answers, in the trader's words: the start page's goal names. */
export function goalName(rule: FocusRule): string {
  switch (rule.family) {
    case "post-loss-reset":
      return "Jumping straight back in after a loss";
    case "session-limit":
      return "Overtrading";
    case "time-window":
      return "Trading at my worst hour";
  }
}

/** "You reset after 9 of 11 losses", in the rule's own words. */
export function countSentence(rule: FocusRule, followed: number, situations: number): string {
  const c = ruleCopy(rule);
  const noun = situations === 1 ? c.situation.one : c.situation.many;
  switch (rule.family) {
    case "post-loss-reset":
      return `You reset after ${followed} of ${situations} ${noun}`;
    case "session-limit":
      return `${followed} of ${situations} ${noun} ended within ${rule.maxTrades} trades`;
    case "time-window":
      return `You kept ${windowLabel(rule.hour)} clear on ${followed} of ${situations} ${noun}`;
  }
}

/* ───────────────────────────────────────────────────────────────── format ───── */

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2 Oct" from a day or an instant (the instant's UTC day, which is what the trader saw when they acted). */
export function shortDate(value: string): string {
  const [y, m, d] = value.slice(0, 10).split("-").map(Number) as [number, number, number];
  return Number.isFinite(y) ? `${d} ${MONTHS[m - 1]}` : value;
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** "Mon 12 Oct" from a trading day ("2026-10-12"). */
export function dayLabel(day: string): string {
  const [y, m, d] = day.slice(0, 10).split("-").map(Number) as [number, number, number];
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return day;
  return `${WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${d} ${MONTHS[m - 1]}`;
}

export const pct = (rate: number | null) => (rate === null ? "None" : `${Math.round(rate * 100)}%`);

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/* ──────────────────────────────────────────────────────────────── progress ───── */

export const PROGRESS_LABEL: Record<Progress, string> = {
  building: "Gathering evidence",
  tracking: "Following",
  improving: "Improving",
  steady: "Holding steady",
  "below-start": "Below your start",
  "baseline-changed": "Starting point changed",
  "scope-unavailable": "Accounts unavailable",
};

export type Tone = "accent" | "neutral" | "attention";

export const PROGRESS_TONE: Record<Progress, Tone> = {
  building: "neutral",
  tracking: "neutral",
  improving: "accent",
  steady: "neutral",
  "below-start": "attention",
  "baseline-changed": "attention",
  "scope-unavailable": "attention",
};

export function scopeLabel(scope: FocusScope, names: Readonly<Record<string, string>>): { short: string; long: string } {
  const named = scope.accountIds.map((id) => names[id] ?? "An account no longer in Vertsai");
  if (scope.kind === "account") return { short: named[0]!, long: named[0]! };
  if (scope.kind === "trader") return { short: `All accounts (${named.length})`, long: `All your accounts when you started: ${named.join(", ")}` };
  return { short: plural(named.length, "account", "accounts"), long: named.join(", ") };
}

export interface Mark {
  key: string;
  state: "followed" | "missed" | "pending";
  /** Arrived since the evidence last changed. */
  fresh: boolean;
}

export interface TrackView {
  start: Mark[];
  /** Starting-point situations before the shown ones, not drawn. */
  startHidden: number;
  since: Mark[];
  /** Tracked situations before the shown ones (older, or carried), not drawn. */
  sinceHidden: number;
  startedOn: string;
}

/** The situation track: the starting point's marks, then everything since, pending last. Bounded for drawing. */
export function trackView(focus: Pick<Focus, "baseline" | "activatedAt">, evaluation: Evaluation | null, max = { start: 30, since: 60 }): TrackView {
  const start = focus.baseline.keys.slice(-max.start).map((k) => ({ key: k.k, state: k.f ? ("followed" as const) : ("missed" as const), fresh: false }));
  const outcomes = evaluation?.outcomes ?? [];
  const fresh = evaluation?.previous ? Math.max(0, evaluation.tracked.situations - evaluation.previous.situations) : 0;
  const pending = Array.from({ length: Math.min(evaluation?.pending ?? 0, 3) }, (_, i) => ({ key: `pending-${i}`, state: "pending" as const, fresh: false }));
  const room = Math.max(0, max.since - pending.length);
  const shown = outcomes.slice(-room);
  const since = shown.map((o, i) => ({ key: o.k, state: o.f ? ("followed" as const) : ("missed" as const), fresh: i >= shown.length - fresh }));
  return {
    start,
    startHidden: focus.baseline.keys.length - start.length,
    since: [...since, ...pending],
    sinceHidden: (evaluation?.tracked.situations ?? 0) - shown.length,
    startedOn: shortDate(focus.activatedAt),
  };
}

export interface ReviewView {
  reason: ReviewReason;
  title: string;
  body: string;
  /** The suggested way to close it, when closing is what the evidence points to. */
  completes: boolean;
}

function reviewView(rule: FocusRule, evaluation: Evaluation): ReviewView | null {
  const r = evaluation.review;
  if (!r) return null;
  const many = ruleCopy(rule).situation.many;
  switch (r.reason) {
    case "improved":
      return { reason: r.reason, completes: true, title: "Ready to review", body: `This has held across your latest ${evaluation.recent.situations} ${many}, clearly above where you started. You may be ready to close this focus.` };
    case "held":
      return { reason: r.reason, completes: true, title: "Ready to review", body: `You started strong and have kept it there across ${evaluation.tracked.situations} ${many}. You may be ready to close this focus, or keep following it.` };
    case "no-change":
      return { reason: r.reason, completes: false, title: "Worth a review", body: `After ${evaluation.tracked.situations} ${many}, this is close to where you started. Talking it through with Coach, or choosing a different focus, may help more than more of the same.` };
    case "below-start":
      return { reason: r.reason, completes: false, title: "Worth a review", body: `Lately this has happened less often than when you started. Coach can go through the ${many} where it slipped with you.` };
  }
}

export interface Figure {
  label: string;
  value: string;
  detail: string;
}

export interface OutcomeRow {
  label: string;
  trades: number;
  winRate: string;
  /** Average result per trade when the group's money is one currency; otherwise each currency's net. */
  money: { currency: string; minor: number; average: boolean }[];
  /** Too few trades to read anything into: drawn quieter, and said so. */
  few: boolean;
}

export interface FocusView {
  id: string;
  /** The skill the habit builds (suggestedSkill), the goal it answers and the rule, as the start page named them. */
  skill: string;
  goal: string;
  ruleLine: string;
  /** How full the focus ring is: how often it has held since the start, once that is a rate; empty until then. */
  ring: number;
  /** Why this focus: the Insight it came from, or the trader's own choice. */
  why: { source: string; text: string };
  /** The latest situations, newest first: the day, its account and whether it was followed. */
  recent: { key: string; day: string; account: string; followed: boolean; label: string }[];
  title: string;
  behaviour: string;
  definition: string;
  situation: { one: string; many: string };
  legend: { followed: string; missed: string };
  scope: { short: string; long: string };
  lifecycle: Focus["status"];
  progress: Progress;
  label: string;
  tone: Tone;
  /** The one sentence that answers "how am I doing?". */
  headline: string;
  /** What it is being compared with, or why it is not. */
  comparison: string;
  start: Figure | null;
  since: Figure | null;
  /** "Up 38 percentage points on your start", only with a verdict that compares. */
  change: string | null;
  track: TrackView;
  /** What the track shows, in words, for assistive technology. */
  trackLabel: string;
  review: ReviewView | null;
  /** "What changed": the latest change in the evidence, in a sentence. */
  latest: string | null;
  /** Status changes over the life of the focus, oldest first. */
  history: { at: string; label: string; detail: string }[];
  notices: { tone: Tone; text: string }[];
  /** When older history changed enough that the comparison no longer holds: the trader's decision. */
  baselineDecision: { differing: number; recorded: string; now: string | null; recordedOn: string } | null;
  outcome: { rows: OutcomeRow[]; note: string } | null;
  source: { title: string; observation: string; publishedOn: string; insightsHref: string } | null;
  startedOn: string;
  baselineNote: string;
  pausedSince: string | null;
  /** The stamp a Coach conversation about this evidence is keyed on. */
  coachStamp: string | null;
}

function outcomeRow(group: OutcomeGroup): OutcomeRow {
  const currencies = Object.entries(group.net);
  return {
    label: group.label,
    trades: group.trades,
    winRate: pct(group.winRate),
    few: group.trades < 3,
    money: currencies.length === 1 && group.trades > 0 ? [{ currency: currencies[0]![0], minor: Math.round(currencies[0]![1] / group.trades), average: true }] : currencies.map(([currency, minor]) => ({ currency, minor, average: false })),
  };
}

function baselineNote(baseline: Baseline, many: string): string {
  if (baseline.status !== "set" || baseline.rate === null) {
    return baseline.situations === 0
      ? `Vertsai found no earlier ${many} to set a starting point from, so it follows how often, not whether it changed.`
      : `Vertsai found only ${baseline.situations} earlier ${baseline.situations === 1 ? "situation" : many}, fewer than the ${DIRECTIVE.minBaseline} a starting point needs, so it follows how often, not whether it changed.`;
  }
  const range = baseline.from && baseline.to ? `, ${shortDate(baseline.from)} to ${shortDate(baseline.to)}` : "";
  return `Your latest ${baseline.situations} ${many} before you began${range}. Recorded once${baseline.resetAt ? ` (re-recorded ${shortDate(baseline.resetAt)})` : ""} and not moved since.`;
}

export function focusView(focus: Focus, names: Readonly<Record<string, string>>, insightsHref: (scopeKey: string, insightId: string) => string): FocusView {
  const c = ruleCopy(focus.rule);
  const e = focus.evaluation;
  const b = focus.baseline;
  const progress: Progress = e?.progress ?? "building";
  const tracked = e?.tracked ?? { situations: 0, followed: 0, rate: null };
  const compares = progress === "improving" || progress === "steady" || progress === "below-start";

  let headline: string;
  let comparison: string;
  if (progress === "scope-unavailable") {
    headline = "None of this focus's accounts are in Vertsai any more.";
    comparison = "There is nothing left to follow. You can set it aside and start a new focus.";
  } else if (progress === "baseline-changed") {
    headline = tracked.situations ? `${countSentence(focus.rule, tracked.followed, tracked.situations)} since you started.` : `No ${c.situation.many} since you started yet.`;
    comparison = "Your history from before this focus has changed, so it is not compared with your starting point until you decide what to do.";
  } else if (tracked.situations === 0) {
    headline = `No ${c.situation.many} since you started yet.`;
    comparison = `The next ${c.situation.one} is where this begins. Vertsai needs ${DIRECTIVE.minTracked} before it says anything about change.`;
  } else {
    headline = `${countSentence(focus.rule, tracked.followed, tracked.situations)} since you started.`;
    if (progress === "building") comparison = `${plural(DIRECTIVE.minTracked - tracked.situations, "more is", "more are")} needed before Vertsai says anything about change.`;
    else if (progress === "tracking") comparison = "There is no starting point to compare with, so this shows how often, not whether it changed.";
    else if (b.rate !== null) {
      const at = `${b.followed} of ${b.situations} at the start`;
      comparison = progress === "improving" ? `Clearly more often than ${at}.` : progress === "below-start" ? `Less often than ${at}.` : `Close to ${at}: not a clear change yet.`;
    } else comparison = "";
  }

  /*
   * A rate from a handful of situations is false precision: until there are enough for a verdict
   * the figure is the count itself ("3 of 4"), and a starting point that is not being compared
   * says so instead of standing there as if it were.
   */
  const sinceNoun = tracked.situations === 1 ? c.situation.one : c.situation.many;
  const settled = progress !== "building" && progress !== "scope-unavailable";
  const start: Figure | null =
    b.status === "set" && b.rate !== null
      ? { label: "At the start", value: pct(b.rate), detail: progress === "baseline-changed" ? `Not compared while your earlier history differs` : `${b.followed} of ${b.situations} ${c.situation.many}` }
      : null;
  const since: Figure | null =
    tracked.situations > 0
      ? settled
        ? { label: "Since you started", value: pct(tracked.rate), detail: `${tracked.followed} of ${tracked.situations} ${sinceNoun}` }
        : { label: "Since you started", value: `${tracked.followed} of ${tracked.situations}`, detail: `${sinceNoun} so far` }
      : null;
  const points = compares && e?.change !== null && e?.change !== undefined ? Math.round(e.change * 100) : null;

  const notices: FocusView["notices"] = [];
  if (e) {
    if (e.baselineCheck.status === "drift") notices.push({ tone: "neutral", text: `${plural(e.baselineCheck.differing, "situation", "situations")} from before this focus changed after you started. Not enough to matter: progress is still compared with the starting point recorded on ${shortDate(b.computedAt)}.` });
    if (e.accountsMissing.length && progress !== "scope-unavailable") notices.push({ tone: "attention", text: `${plural(e.accountsMissing.length, "account", "accounts")} in this focus ${e.accountsMissing.length === 1 ? "is" : "are"} no longer in Vertsai. ${e.accountsMissing.length === 1 ? "Its" : "Their"} new situations are not counted.` });
    if (e.unjudged > 0) notices.push({ tone: "neutral", text: `${plural(e.unjudged, "closed trade has", "closed trades have")} no result yet, so Vertsai cannot tell whether ${e.unjudged === 1 ? "it was a loss" : "they were losses"}. Not counted either way.` });
    if (e.pending > 0) notices.push({ tone: "neutral", text: `${plural(e.pending, `${c.situation.one} is`, `${c.situation.many} are`)} still in progress and will be counted once ${e.pending === 1 ? "it is" : "they are"} settled.` });
  }

  const history = (e?.checkpoints ?? []).map((cp) => ({ at: shortDate(cp.at), label: PROGRESS_LABEL[cp.progress], detail: cp.situations ? `${cp.followed} of ${cp.situations}` : "Started" }));

  let latest: string | null = null;
  if (e?.previous) {
    const added = tracked.situations - e.previous.situations;
    const addedFollowed = tracked.followed - e.previous.followed;
    if (added > 0) {
      const f = Math.max(0, Math.min(added, addedFollowed));
      const tally = added === 1 ? (f ? "followed" : "not followed") : f === added ? (added === 2 ? "both followed" : `all ${added} followed`) : f === 0 ? "none followed" : `${f} followed, ${added - f} not`;
      latest = `${plural(added, `new ${c.situation.one}`, `new ${c.situation.many}`)} since ${shortDate(e.previous.at)}: ${tally}.`;
    }
    else if (added < 0) latest = `Your trades changed since ${shortDate(e.previous.at)}, and ${plural(-added, `${c.situation.one} no longer counts`, `${c.situation.many} no longer count`)}.`;
  }

  const outcome = e?.outcome && (e.outcome.followed.trades > 0 || e.outcome.missed.trades > 0)
    ? {
        rows: [outcomeRow(e.outcome.followed), outcomeRow(e.outcome.missed)].filter((r) => r.trades > 0),
        note: `Context only. Progress is judged on the behaviour, not on results over a few trades.${e.outcome.unknownResults ? ` ${plural(e.outcome.unknownResults, "trade", "trades")} without a result yet ${e.outcome.unknownResults === 1 ? "is" : "are"} not included.` : ""}`,
      }
    : null;

  const openPause = focus.status === "paused" ? focus.pauses.findLast((p) => p.to === null) : undefined;

  const recent = [...(e?.outcomes ?? [])]
    .slice(-5)
    .reverse()
    .map((o) => ({ key: o.k, day: dayLabel(o.day), account: names[o.acc] ?? "An account no longer in Vertsai", followed: o.f, label: o.f ? c.followed : c.missed }));

  return {
    id: focus.id,
    skill: suggestedSkill(focus.rule),
    goal: goalName(focus.rule),
    ruleLine: ruleSentence(focus.rule),
    ring: settled && tracked.rate !== null ? tracked.rate : 0,
    why:
      focus.source.kind === "insight"
        ? { source: "Insights noticed", text: focus.source.observation }
        : { source: "You chose this", text: `You picked it from the common goals. Vertsai counts it from your trades, so there is nothing for you to log.` },
    recent,
    title: c.title,
    behaviour: c.behaviour,
    definition: c.definition,
    situation: c.situation,
    legend: { followed: c.followed, missed: c.missed },
    scope: scopeLabel(focus.scope, names),
    lifecycle: focus.status,
    progress,
    label: focus.status === "paused" ? "Paused" : PROGRESS_LABEL[progress],
    tone: focus.status === "paused" ? "neutral" : PROGRESS_TONE[progress],
    headline,
    comparison,
    start,
    since,
    change:
      points === null
        ? null
        : points === 0
          ? "Level with your start"
          : progress === "steady"
            ? `${Math.abs(points)} percentage ${Math.abs(points) === 1 ? "point" : "points"} ${points > 0 ? "higher" : "lower"} so far, not a clear change yet`
            : `${points > 0 ? "Up" : "Down"} ${Math.abs(points)} percentage ${Math.abs(points) === 1 ? "point" : "points"} on your start`,
    track: trackView(focus, e),
    trackLabel: `${b.status === "set" ? `Before you started: ${b.followed} of ${b.situations} ${c.situation.many} followed.` : "No starting point."} ${tracked.situations ? `Since you started: ${tracked.followed} of ${tracked.situations} ${sinceNoun} followed.` : `No ${c.situation.many} since you started yet.`}${e?.pending ? ` ${e.pending} in progress.` : ""}`,
    review: e && focus.status === "active" ? reviewView(focus.rule, e) : null,
    latest,
    history,
    notices,
    outcome,
    source: focus.source.kind === "insight" ? { title: focus.source.title, observation: focus.source.observation, publishedOn: shortDate(focus.source.generatedAt), insightsHref: insightsHref(focus.source.scopeKey, focus.source.insightId) } : null,
    startedOn: shortDate(focus.activatedAt),
    baselineNote: baselineNote(b, c.situation.many),
    pausedSince: openPause ? shortDate(openPause.from) : null,
    baselineDecision:
      e && progress === "baseline-changed"
        ? { differing: e.baselineCheck.differing, recorded: b.rate === null ? "none" : pct(b.rate), now: e.baselineCheck.currentRate === null ? null : pct(e.baselineCheck.currentRate), recordedOn: shortDate(b.resetAt ?? b.computedAt) }
        : null,
    coachStamp: e ? `e${e.revision}` : null,
  };
}

/**
 * When the starting point is already high, the focus has little room to change, and an Insight
 * that led here may be about something else. Said plainly rather than letting the trader start a
 * focus that cannot show much.
 */
export function proposalFit(rule: FocusRule, baseline: Baseline, fromInsight: boolean): string | null {
  if (baseline.status !== "set" || baseline.rate === null || baseline.rate < DIRECTIVE.heldFrom) return null;
  const many = ruleCopy(rule).situation.many;
  return `You already do this in ${pct(baseline.rate)} of your recent ${many}, so there is little room for it to change. It can still be worth following to keep it there${fromInsight ? ", but what the Insight found may come from something else. Coach can go through those trades with you" : ""}.`;
}

/** How progress is measured, for a proposal: the same rules the orchestrator applies. */
export function measurementSteps(rule: FocusRule, baseline: Baseline): string[] {
  const many = ruleCopy(rule).situation.many;
  return [
    `From the moment you start, every ${ruleCopy(rule).situation.one} is counted, followed or not.`,
    baseline.status === "set"
      ? `After ${DIRECTIVE.minTracked} ${many}, Vertsai compares how often you follow it with where you started, and only calls it a change when the difference is clear.`
      : `With no starting point, Vertsai shows how often you follow it, but never claims it changed.`,
    "When the change holds, Vertsai suggests a review. You decide when the focus is done.",
  ];
}

/* ─────────────────────────────────────────────────────────── past focuses ───── */

export interface PastFocusInput {
  id: string;
  status: "active" | "paused" | "completed" | "set-aside";
  rule: FocusRule;
  scope: FocusScope;
  sourceTitle: string | null;
  activatedAt: string;
  endedAt: string | null;
  baselineRate: number | null;
  tracked: { situations: number; followed: number } | null;
}

export interface PastFocusView {
  id: string;
  /** As the start page named them (suggestedSkill, goalName). */
  skill: string;
  goal: string;
  /** How often it held at the start and over the focus, as 0 to 1; null when there was none. */
  startRate: number | null;
  endRate: number | null;
  /** "16 of 17 losses", or that none were counted. */
  count: string;
  title: string;
  status: string;
  period: string;
  scope: string;
  result: string;
}

export function pastFocusView(p: PastFocusInput, names: Readonly<Record<string, string>>): PastFocusView {
  const c = ruleCopy(p.rule);
  const t = p.tracked;
  const result = t && t.situations
    ? `${t.followed} of ${t.situations} ${t.situations === 1 ? c.situation.one : c.situation.many}${p.baselineRate !== null ? `, from ${pct(p.baselineRate)} at the start to ${pct(t.followed / t.situations)}` : ""}`
    : `No ${c.situation.many} counted`;
  return {
    id: p.id,
    skill: suggestedSkill(p.rule),
    goal: goalName(p.rule),
    startRate: p.baselineRate,
    endRate: t && t.situations ? t.followed / t.situations : null,
    count: t && t.situations ? `${t.followed} of ${t.situations} ${t.situations === 1 ? c.situation.one : c.situation.many}` : `No ${c.situation.many} counted`,
    title: c.title,
    status: p.status === "completed" ? "Done" : "Set aside",
    period: `${shortDate(p.activatedAt)} to ${p.endedAt ? shortDate(p.endedAt) : "now"}`,
    scope: scopeLabel(p.scope, names).short,
    result,
  };
}
