/**
 * A stored focus, read back defensively. Focuses are only ever written by the server
 * (lib/development/store), but a document that does not have the shape this version writes is
 * never trusted: a malformed definition reads as no focus at all, and a malformed evaluation reads
 * as none, so it is simply evaluated again from the trades.
 */

import { DIRECTIVE, readRule } from "./directive.ts";
import { LIFECYCLE, type Baseline, type BaselineCheck, type Evaluation, type Focus, type FocusScope, type FocusSource, type Lifecycle, type OutcomeContext, type OutcomeGroup, type Progress, type Review, type Tally } from "./types.ts";

const SAFE_ID = /^[A-Za-z0-9_-]{1,128}$/u;
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isIso = (v: unknown): v is string => typeof v === "string" && v.length <= 40 && !Number.isNaN(Date.parse(v));
const isDay = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/u.test(v);
const isCount = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : null);

export const isSafeFocusId = (v: unknown): v is string => typeof v === "string" && SAFE_ID.test(v);

const PROGRESS: readonly Progress[] = ["building", "tracking", "improving", "steady", "below-start", "baseline-changed", "scope-unavailable"];

function readTally(v: unknown): Tally | null {
  if (!isObject(v) || !isCount(v.situations) || !isCount(v.followed) || v.followed > v.situations) return null;
  return { situations: v.situations, followed: v.followed, rate: v.situations > 0 ? v.followed / v.situations : null };
}

function readScope(v: unknown): FocusScope | null {
  if (!isObject(v) || (v.kind !== "account" && v.kind !== "accounts" && v.kind !== "trader") || !Array.isArray(v.accountIds)) return null;
  const ids = v.accountIds.filter(isSafeFocusId);
  if (ids.length === 0 || ids.length !== v.accountIds.length || ids.length > DIRECTIVE.maxAccounts) return null;
  if (v.kind === "account" && ids.length !== 1) return null;
  return { kind: v.kind, accountIds: ids };
}

function readSource(v: unknown): FocusSource | null {
  if (!isObject(v)) return null;
  if (v.kind === "manual") return { kind: "manual" };
  if (v.kind !== "insight") return null;
  const insightId = str(v.insightId, 200);
  const scopeKey = str(v.scopeKey, 80);
  const key = str(v.key, 200);
  const detector = str(v.detector, 80);
  const title = str(v.title, 300);
  const observation = str(v.observation, 1200);
  if (!insightId || !scopeKey || !key || !detector || !title || observation === null || !isIso(v.generatedAt)) return null;
  return { kind: "insight", insightId, scopeKey, key, detector, title, observation, generatedAt: v.generatedAt };
}

function readBaseline(v: unknown): Baseline | null {
  const tally = readTally(v);
  if (!tally || !isObject(v) || (v.status !== "set" && v.status !== "insufficient") || !isIso(v.computedAt) || !Array.isArray(v.keys) || !Array.isArray(v.excluded)) return null;
  const keys = v.keys.filter((k): k is { k: string; f: boolean } => isObject(k) && typeof k.k === "string" && typeof k.f === "boolean").slice(0, DIRECTIVE.baselineWindow);
  if (keys.length !== tally.situations) return null;
  return {
    status: v.status,
    ...tally,
    from: isDay(v.from) ? v.from : null,
    to: isDay(v.to) ? v.to : null,
    computedAt: v.computedAt,
    keys,
    excluded: v.excluded.filter((k): k is string => typeof k === "string").slice(0, 200),
    ...(isIso(v.resetAt) ? { resetAt: v.resetAt } : {}),
  };
}

function readGroup(v: unknown): OutcomeGroup | null {
  if (!isObject(v) || typeof v.label !== "string" || !isCount(v.trades) || !isCount(v.wins) || !isCount(v.losses) || !isObject(v.net)) return null;
  const net: Record<string, number> = {};
  for (const [c, n] of Object.entries(v.net)) if (/^[A-Z]{3}$/u.test(c) && typeof n === "number" && Number.isSafeInteger(n)) net[c] = n;
  const decided = v.wins + v.losses;
  return { label: v.label.slice(0, 120), trades: v.trades, wins: v.wins, losses: v.losses, winRate: decided ? v.wins / decided : null, net };
}

function readOutcome(v: unknown): OutcomeContext | null {
  if (!isObject(v)) return null;
  const followed = readGroup(v.followed);
  const missed = readGroup(v.missed);
  return followed && missed && isCount(v.unknownResults) ? { followed, missed, unknownResults: v.unknownResults } : null;
}

function readReview(v: unknown): Review | null {
  if (!isObject(v) || !isIso(v.since)) return null;
  return v.reason === "improved" || v.reason === "held" || v.reason === "no-change" || v.reason === "below-start" ? { reason: v.reason, since: v.since } : null;
}

function readCheck(v: unknown): BaselineCheck | null {
  if (!isObject(v) || !["same", "drift", "changed", "unchecked"].includes(String(v.status)) || !isCount(v.differing)) return null;
  return { status: v.status as BaselineCheck["status"], differing: v.differing, currentRate: typeof v.currentRate === "number" ? v.currentRate : null };
}

export function readEvaluation(v: unknown): Evaluation | null {
  if (!isObject(v) || typeof v.engine !== "number" || typeof v.version !== "string" || !isIso(v.evaluatedAt) || !isCount(v.revision)) return null;
  const tracked = readTally(v.tracked);
  const recent = readTally(v.recent);
  const baselineCheck = readCheck(v.baselineCheck);
  if (!tracked || !recent || !baselineCheck || !PROGRESS.includes(v.progress as Progress) || !isCount(v.pending) || !Array.isArray(v.outcomes) || !isObject(v.carried)) return null;
  const outcomes = v.outcomes
    .filter((o): o is Evaluation["outcomes"][number] => isObject(o) && typeof o.k === "string" && isIso(o.a) && typeof o.acc === "string" && isDay(o.day) && typeof o.f === "boolean")
    .slice(-DIRECTIVE.outcomesKept);
  const carried: Evaluation["carried"] = {};
  for (const [acc, c] of Object.entries(v.carried)) {
    if (isObject(c) && isCount(c.situations) && isCount(c.followed) && c.followed <= c.situations && isDay(c.until)) carried[acc] = { situations: c.situations, followed: c.followed, until: c.until };
  }
  const previous = isObject(v.previous) && isIso(v.previous.at) && isCount(v.previous.situations) && isCount(v.previous.followed) ? { at: v.previous.at, situations: v.previous.situations, followed: v.previous.followed } : null;
  const checkpoints = Array.isArray(v.checkpoints)
    ? v.checkpoints
        .filter((c): c is Evaluation["checkpoints"][number] => isObject(c) && isIso(c.at) && PROGRESS.includes(c.progress as Progress) && isCount(c.situations) && isCount(c.followed))
        .slice(-DIRECTIVE.checkpointsKept)
    : [];
  return {
    engine: v.engine,
    version: v.version.slice(0, 64),
    evaluatedAt: v.evaluatedAt,
    revision: v.revision,
    progress: v.progress as Progress,
    tracked,
    recent,
    pending: v.pending,
    change: typeof v.change === "number" ? v.change : null,
    p: typeof v.p === "number" ? v.p : null,
    review: readReview(v.review),
    outcomes,
    carried,
    outcome: readOutcome(v.outcome),
    baselineCheck,
    pendingUntil: isIso(v.pendingUntil) ? v.pendingUntil : null,
    accountsMissing: Array.isArray(v.accountsMissing) ? v.accountsMissing.filter(isSafeFocusId).slice(0, DIRECTIVE.maxAccounts) : [],
    unjudged: isCount(v.unjudged) ? v.unjudged : 0,
    previous,
    checkpoints,
  };
}

export function readFocus(id: string, data: unknown): Focus | null {
  if (!isSafeFocusId(id) || !isObject(data)) return null;
  const rule = readRule(data.rule);
  const scope = readScope(data.scope);
  const source = readSource(data.source);
  const baseline = readBaseline(data.baseline);
  const status = (LIFECYCLE as readonly unknown[]).includes(data.status) ? (data.status as Lifecycle) : null;
  if (!rule || !scope || !source || !baseline || !status || typeof data.engine !== "number" || !isIso(data.createdAt) || !isIso(data.activatedAt) || !isCount(data.revision)) return null;
  const pauses = Array.isArray(data.pauses)
    ? data.pauses.filter((p): p is Focus["pauses"][number] => isObject(p) && isIso(p.from) && (p.to === null || isIso(p.to))).slice(-DIRECTIVE.pausesKept)
    : [];
  return {
    id,
    engine: data.engine,
    status,
    rule,
    scope,
    source,
    createdAt: data.createdAt,
    activatedAt: data.activatedAt,
    endedAt: isIso(data.endedAt) ? data.endedAt : null,
    pauses,
    baseline,
    evaluation: readEvaluation(data.evaluation),
    reviewDismissedAt: isCount(data.reviewDismissedAt) ? data.reviewDismissedAt : null,
    revision: data.revision,
  };
}
