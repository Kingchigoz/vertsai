/**
 * The Development orchestrator: proposes a focus, and decides whether, when and how its progress
 * changed.
 *
 * Pure: the caller reads the records (lib/development/store) and hands them in. Nothing here calls
 * a language model, reads a clock it was not given, or writes anything.
 *
 *   propose    which evaluator applies, the situations in the trader's history, and the baseline
 *              the focus would start from (the latest resolved situations before now)
 *   evaluate   for a running focus: every situation in the trades read, which of them are tracked
 *              (after activation, outside pauses), what the starting point looks like now, how the
 *              tracked rate compares with it, whether to suggest a review, and whether anything the
 *              trader would see changed (the revision Coach conversations key on)
 *
 * Whether to evaluate at all is the store's decision (lib/development/version needsEvaluation):
 * only when the trades or the focus changed, or a pending situation has resolved.
 */

import { DEVELOPMENT_ENGINE_VERSION, DIRECTIVE } from "./directive.ts";
import { outcomeFor, situationsFor, type EvaluatorContext } from "./evaluators/index.ts";
import { rate, twoProportionP } from "./stats.ts";
import type { Baseline, BaselineCheck, Evaluation, Focus, FocusRule, FocusScope, FocusSource, Progress, Review, Situation, StoredOutcome, Tally } from "./types.ts";

export function tallyOf(list: readonly { status?: Situation["status"]; f?: boolean }[]): Tally {
  let followed = 0;
  for (const s of list) if (s.f === true || s.status === "followed") followed += 1;
  return { situations: list.length, followed, rate: rate(followed, list.length) };
}

/* ──────────────────────────────────────────────────────────────── baseline ───── */

/**
 * The starting point as of `cutoff`: the latest DIRECTIVE.baselineWindow resolved situations
 * anchored before it. Situations anchored before it but still unresolved (a session in progress at
 * activation) are recorded as excluded, so they count on neither side later. `skip` removes
 * situations a baseline already excluded when it was first recorded.
 */
export function computeBaseline(situations: readonly Situation[], cutoff: string, computedAt: string, skip: ReadonlySet<string> = new Set()): Baseline {
  const before = situations.filter((s) => s.anchor < cutoff && !skip.has(s.key));
  const resolved = before.filter((s) => s.status !== "pending").slice(-DIRECTIVE.baselineWindow);
  const tally = tallyOf(resolved);
  return {
    status: resolved.length >= DIRECTIVE.minBaseline ? "set" : "insufficient",
    ...tally,
    from: resolved[0]?.day ?? null,
    to: resolved.at(-1)?.day ?? null,
    computedAt,
    keys: resolved.map((s) => ({ k: s.key, f: s.status === "followed" })),
    excluded: [...skip, ...before.filter((s) => s.status === "pending").map((s) => s.key)],
  };
}

export interface Proposal {
  rule: FocusRule;
  scope: FocusScope;
  source: FocusSource;
  baseline: Baseline;
  /** The baseline's situations, oldest first: what the starting point is drawn from. */
  baselineSituations: Situation[];
  /** Situations Vertsai could not judge in the history read. */
  unjudged: number;
}

/**
 * Situations an account's trades read cannot fully show: on or before the day its read stops
 * (a session there may be missing its earlier trades). Dropped everywhere rather than judged.
 */
export function reliable(situations: readonly Situation[], windowStart: Readonly<Record<string, string>>): Situation[] {
  return situations.filter((s) => !(windowStart[s.accountId] && s.day < windowStart[s.accountId]!));
}

export function propose(input: { rule: FocusRule; scope: FocusScope; source: FocusSource; ctx: EvaluatorContext; windowStart?: Readonly<Record<string, string>> }): Proposal {
  const nowIso = input.ctx.now.toISOString();
  const found = situationsFor(input.rule, input.ctx);
  const result = { ...found, situations: reliable(found.situations, input.windowStart ?? {}) };
  const baseline = computeBaseline(result.situations, nowIso, nowIso);
  const keys = new Set(baseline.keys.map((k) => k.k));
  return {
    rule: input.rule,
    scope: input.scope,
    source: input.source,
    baseline,
    baselineSituations: result.situations.filter((s) => keys.has(s.key)),
    unjudged: result.unjudged,
  };
}

/* ─────────────────────────────────────────────────────────────── evaluating ───── */

export interface EvaluateInput {
  focus: Focus;
  ctx: EvaluatorContext;
  /** The evaluation key it is computed for (lib/development/version evaluationKey). */
  version: string;
  /**
   * For each account whose trades were read from a given day on (because the read was bounded, or
   * cut at DIRECTIVE.maxTradesPerAccount): the first day whose situations the read fully shows.
   * Situations before it are not judged from the trades; stored outcomes carry them, and the
   * starting point cannot be re-checked if it lies before it.
   */
  windowStart: Readonly<Record<string, string>>;
  accountsMissing: string[];
}

const inPause = (anchor: string, pauses: Focus["pauses"]) => pauses.some((p) => anchor >= p.from && (p.to === null || anchor < p.to));

/** How the recorded starting point compares with the same rule applied to the history as it is now. */
export function checkBaseline(baseline: Baseline, situations: readonly Situation[], activatedAt: string, windowStart: Readonly<Record<string, string>>): BaselineCheck {
  const reachable = Object.values(windowStart).every((start) => baseline.from === null || start < baseline.from);
  if (!reachable) return { status: "unchecked", differing: 0, currentRate: null };
  const now = computeBaseline(situations, activatedAt, activatedAt, new Set(baseline.excluded));
  const stored = new Map(baseline.keys.map((k) => [k.k, k.f]));
  const current = new Map(now.keys.map((k) => [k.k, k.f]));
  let differing = 0;
  for (const [k, f] of stored) if (current.get(k) !== f) differing += 1;
  for (const k of current.keys()) if (!stored.has(k)) differing += 1;
  if (differing === 0) return { status: "same", differing, currentRate: now.rate };
  const share = differing / Math.max(1, baseline.keys.length);
  const moved = baseline.rate === null || now.rate === null ? true : Math.abs(now.rate - baseline.rate) >= DIRECTIVE.minChange;
  const statusFlip = (baseline.status === "set") !== (now.status === "set");
  return { status: share <= DIRECTIVE.maxBaselineDrift && !moved && !statusFlip ? "drift" : "changed", differing, currentRate: now.rate };
}

/** Classification of tracked evidence against the starting point. */
export function classify(baseline: Baseline, tracked: Tally, check: BaselineCheck, scopeAvailable: boolean): { progress: Progress; change: number | null; p: number | null } {
  if (!scopeAvailable) return { progress: "scope-unavailable", change: null, p: null };
  if (check.status === "changed") return { progress: "baseline-changed", change: null, p: null };
  if (tracked.situations < DIRECTIVE.minTracked) return { progress: "building", change: null, p: null };
  if (baseline.status !== "set" || baseline.rate === null || tracked.rate === null) return { progress: "tracking", change: null, p: null };
  const change = tracked.rate - baseline.rate;
  const p = twoProportionP(tracked.followed, tracked.situations, baseline.followed, baseline.situations);
  if (p < DIRECTIVE.pChange && change >= DIRECTIVE.minChange) return { progress: "improving", change, p };
  if (p < DIRECTIVE.pChange && change <= -DIRECTIVE.minChange) return { progress: "below-start", change, p };
  return { progress: "steady", change, p };
}

/** Whether to suggest the trader look at the focus again. Never completes it. */
export function reviewFor(input: { progress: Progress; baseline: Baseline; tracked: Tally; recent: Tally; dismissedAt: number | null; previous: Review | null; now: string }): Review | null {
  const { progress, baseline, tracked, recent } = input;
  if (input.dismissedAt !== null && tracked.situations < input.dismissedAt + DIRECTIVE.reviewSnooze) return null;
  const b = baseline.status === "set" ? baseline.rate : null;
  let reason: Review["reason"] | null = null;
  if (b !== null && progress === "improving" && tracked.situations >= DIRECTIVE.reviewImproved && recent.rate !== null && recent.rate - b >= DIRECTIVE.minChange) reason = "improved";
  else if (b !== null && b >= DIRECTIVE.heldFrom && (progress === "steady" || progress === "improving") && tracked.situations >= DIRECTIVE.reviewHeld && tracked.rate !== null && tracked.rate >= b - 0.05 && recent.rate !== null && recent.rate >= b - 0.05) reason = "held";
  else if (progress === "below-start" && tracked.situations >= DIRECTIVE.reviewBelow) reason = "below-start";
  else if (progress === "steady" && tracked.situations >= DIRECTIVE.reviewNoChange) reason = "no-change";
  if (!reason) return null;
  return { reason, since: input.previous?.reason === reason ? input.previous.since : input.now };
}

export function evaluate(input: EvaluateInput): Evaluation {
  const { focus, ctx } = input;
  const now = ctx.now.toISOString();
  const prev = focus.evaluation;
  const found = situationsFor(focus.rule, ctx);
  const result = { ...found, situations: reliable(found.situations, input.windowStart) };
  const excluded = new Set(focus.baseline.excluded);

  /* Tracked: after activation, outside pauses, resolved. Pending ones are counted separately. */
  const fresh = result.situations.filter((s) => s.anchor >= focus.activatedAt && !excluded.has(s.key) && !inPause(s.anchor, focus.pauses));
  const resolved = fresh.filter((s) => s.status !== "pending");
  const pending = fresh.length - resolved.length;

  /*
   * Situations older than an account's read window are not in the trades read: their stored
   * outcomes (and any count already carried for that account) stand in for them.
   */
  const carried: Record<string, { situations: number; followed: number; until: string }> = {};
  const keptFromBefore: StoredOutcome[] = [];
  if (prev) {
    for (const [accountId, start] of Object.entries(input.windowStart)) {
      /* Only a count wholly before the window: one reaching into it would count those situations twice. */
      const older = prev.carried[accountId];
      if (older && older.until < start) carried[accountId] = { ...older };
      for (const o of prev.outcomes) if (o.acc === accountId && o.day < start) keptFromBefore.push(o);
    }
  }
  const seen = new Set(resolved.map((s) => s.key));
  const outcomes: StoredOutcome[] = [
    ...keptFromBefore.filter((o) => !seen.has(o.k)),
    ...resolved.map((s) => ({ k: s.key, a: s.anchor, acc: s.accountId, day: s.day, f: s.status === "followed" })),
  ].sort((a, b) => a.a.localeCompare(b.a) || a.k.localeCompare(b.k));
  const overflow = Math.max(0, outcomes.length - DIRECTIVE.outcomesKept);
  for (const o of outcomes.slice(0, overflow)) {
    const c = (carried[o.acc] ??= { situations: 0, followed: 0, until: o.day });
    c.situations += 1;
    if (o.f) c.followed += 1;
    if (o.day > c.until) c.until = o.day;
  }
  const kept = outcomes.slice(overflow);

  const carriedTotal = Object.values(carried).reduce((t, c) => ({ situations: t.situations + c.situations, followed: t.followed + c.followed }), { situations: 0, followed: 0 });
  const keptTally = tallyOf(kept);
  const trackedSituations = keptTally.situations + carriedTotal.situations;
  const trackedFollowed = keptTally.followed + carriedTotal.followed;
  const tracked: Tally = { situations: trackedSituations, followed: trackedFollowed, rate: rate(trackedFollowed, trackedSituations) };
  const recent = tallyOf(kept.slice(-DIRECTIVE.recentWindow));

  const baselineCheck = checkBaseline(focus.baseline, result.situations, focus.activatedAt, input.windowStart);
  const scopeAvailable = input.accountsMissing.length < focus.scope.accountIds.length;
  const { progress, change, p } = classify(focus.baseline, tracked, baselineCheck, scopeAvailable);
  const review = focus.status === "active" ? reviewFor({ progress, baseline: focus.baseline, tracked, recent, dismissedAt: focus.reviewDismissedAt, previous: prev?.review ?? null, now }) : null;

  /* Outcome context: the tracked situations still in the trades read. */
  const outcome = resolved.length ? outcomeFor(focus.rule, resolved, ctx) : null;

  /* Did anything the trader would see change? Then this is a new revision, and "what changed" moves. */
  const signature = (e: Pick<Evaluation, "progress" | "tracked" | "pending" | "review" | "baselineCheck" | "accountsMissing">) =>
    JSON.stringify([e.progress, e.tracked.situations, e.tracked.followed, e.pending, e.review?.reason ?? null, e.baselineCheck.status, e.accountsMissing]);
  const next = { progress, tracked, pending, review, baselineCheck, accountsMissing: input.accountsMissing };
  const changed = !prev || prev.engine !== DEVELOPMENT_ENGINE_VERSION || signature(prev) !== signature(next);
  const trackedChanged = !!prev && (prev.tracked.situations !== tracked.situations || prev.tracked.followed !== tracked.followed);

  const checkpoints = prev?.checkpoints ?? [];
  const nextCheckpoints =
    !prev || prev.progress !== progress
      ? [...checkpoints, { at: now, progress, situations: tracked.situations, followed: tracked.followed }].slice(-DIRECTIVE.checkpointsKept)
      : checkpoints;

  return {
    engine: DEVELOPMENT_ENGINE_VERSION,
    version: input.version,
    evaluatedAt: now,
    revision: (prev?.revision ?? 0) + (changed ? 1 : 0),
    progress,
    tracked,
    recent,
    pending,
    change,
    p,
    review,
    outcomes: kept,
    carried,
    outcome,
    baselineCheck,
    pendingUntil: result.pendingUntil,
    accountsMissing: input.accountsMissing,
    unjudged: result.unjudged,
    previous: trackedChanged ? { at: prev!.evaluatedAt, situations: prev!.tracked.situations, followed: prev!.tracked.followed } : (prev?.previous ?? null),
    checkpoints: nextCheckpoints,
  };
}
