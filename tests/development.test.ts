import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { DEVELOPMENT_ENGINE_VERSION, DIRECTIVE, readRule } from "../lib/development/directive.ts";
import { insightEligibility } from "../lib/development/eligibility.ts";
import { situationsFor } from "../lib/development/evaluators/index.ts";
import { checkBaseline, classify, computeBaseline, evaluate, propose, reviewFor } from "../lib/development/orchestrator.ts";
import { twoProportionP } from "../lib/development/stats.ts";
import { readFocus } from "../lib/development/stored.ts";
import { buildTrades, type DevAccount, type SourceTrade } from "../lib/development/trades.ts";
import type { Baseline, Focus, FocusRule, Situation } from "../lib/development/types.ts";
import { evaluationKey, needsEvaluation, proposalBasis } from "../lib/development/version.ts";
import { computeTradingDay } from "../lib/trading/trading-day.ts";

/*
 * Vertsai Development: deterministic measurement of one behaviour per focus, against a starting
 * point recorded once. Vertsai computes every situation, rate and verdict; nothing here is a model.
 */

const NY: DevAccount = { id: "ny", timezone: "America/New_York", dayBoundaryMinutes: 0 };
const LDN: DevAccount = { id: "ldn", timezone: "Europe/London", dayBoundaryMinutes: 0 };
const ACCOUNTS = new Map([NY, LDN].map((a) => [a.id, a]));

let seq = 0;
/** One trade: opened at `open` (ISO), held `holdMin` minutes, with result `net` (null = unknown, undefined = still open). */
function trade(account: DevAccount, open: string, net: number | null | undefined, holdMin = 5, currency = "USD"): SourceTrade {
  seq += 1;
  const opened = new Date(open);
  const closed = net === undefined ? null : new Date(opened.getTime() + holdMin * 60_000);
  return {
    id: `t${String(seq).padStart(5, "0")}`,
    accountId: account.id,
    currency,
    status: net === undefined ? "open" : "closed",
    openedAt: opened.toISOString(),
    closedAt: closed ? closed.toISOString() : null,
    openTradingDay: computeTradingDay(opened, account.timezone),
    tradingDay: computeTradingDay(closed ?? opened, account.timezone),
    netPnlMinor: net === undefined ? null : net,
  };
}

const ctxOf = (trades: SourceTrade[], now: string) => ({ trades: buildTrades(trades, [NY, LDN]), accounts: ACCOUNTS, now: new Date(now) });

/** A weekday session in New York: `n` trades from 10:00 local, every `gap` minutes, results from `nets`. */
function nySession(day: string, nets: (number | null)[], gap = 30, account = NY): SourceTrade[] {
  return nets.map((net, i) => {
    const at = new Date(`${day}T14:00:00Z`);
    at.setUTCMinutes(at.getUTCMinutes() + i * gap);
    return trade(account, at.toISOString(), net);
  });
}

function weekdays(start: string, count: number): string[] {
  const out: string[] = [];
  const d = new Date(`${start}T00:00:00Z`);
  while (out.length < count) {
    if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6) out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

const RESET: FocusRule = { family: "post-loss-reset", minutes: 10 };
const LIMIT3: FocusRule = { family: "session-limit", maxTrades: 3 };

function focusFrom(rule: FocusRule, baseline: Baseline, activatedAt: string, extra: Partial<Focus> = {}): Focus {
  return {
    id: "f1",
    engine: DEVELOPMENT_ENGINE_VERSION,
    status: "active",
    rule,
    scope: { kind: "account", accountIds: ["ny"] },
    source: { kind: "manual" },
    createdAt: activatedAt,
    activatedAt,
    endedAt: null,
    pauses: [],
    baseline,
    evaluation: null,
    reviewDismissedAt: null,
    revision: 0,
    ...extra,
  };
}

describe("reset after a loss", () => {
  it("judges each loss by whether a trade opened within the window, on the same account only", () => {
    const loss = trade(NY, "2026-09-01T14:00:00Z", -100); /* closes 14:05 */
    const quick = trade(NY, "2026-09-01T14:09:00Z", 50); /* 4 minutes later: missed */
    const loss2 = trade(NY, "2026-09-01T15:00:00Z", -100); /* closes 15:05 */
    const other = trade(LDN, "2026-09-01T15:07:00Z", 10); /* another account: not a re-entry */
    const later = trade(NY, "2026-09-01T15:30:00Z", 20); /* 25 minutes later: followed */
    const { situations } = situationsFor(RESET, ctxOf([loss, quick, loss2, other, later], "2026-09-02T00:00:00Z"));
    const byLoss = new Map(situations.map((s) => [s.tradeIds[0], s]));
    assert.equal(byLoss.get(loss.id)!.status, "missed");
    assert.deepEqual(byLoss.get(loss.id)!.detail, { family: "post-loss-reset", lossTradeId: loss.id, nextTradeId: quick.id, gapMinutes: 4 });
    assert.equal(byLoss.get(loss2.id)!.status, "followed");
    assert.equal(byLoss.get(loss2.id)!.tradeIds[1], later.id);
    assert.equal(situations.length, 2, "only losses are situations; wins are not");
  });

  it("is pending until the window passes, and an unknown result is unjudged rather than guessed", () => {
    const loss = trade(NY, "2026-09-01T14:00:00Z", -100);
    const unknown = trade(NY, "2026-09-01T16:00:00Z", null);
    const r = situationsFor(RESET, ctxOf([loss, unknown], "2026-09-01T14:08:00Z"));
    assert.equal(r.situations.length, 1);
    assert.equal(r.situations[0]!.status, "pending");
    assert.equal(r.pendingUntil, "2026-09-01T14:15:00.000Z");
    assert.equal(r.unjudged, 1);
  });

  it("ignores a trade already open before the loss closed, and counts an open trade as a re-entry", () => {
    const overlap = trade(NY, "2026-09-01T13:58:00Z", 30, 20); /* open across the loss */
    const loss = trade(NY, "2026-09-01T14:00:00Z", -100);
    const reentry = trade(NY, "2026-09-01T14:06:00Z", undefined); /* still open */
    const s = situationsFor(RESET, ctxOf([overlap, loss, reentry], "2026-09-02T00:00:00Z")).situations;
    assert.equal(s.length, 1);
    assert.equal(s[0]!.status, "missed");
    assert.equal(s[0]!.detail.family === "post-loss-reset" && s[0]!.detail.nextTradeId, reentry.id);
  });
});

describe("sessions", () => {
  it("a session over the limit is missed at once; one within it is followed only once its day is over", () => {
    const today = nySession("2026-09-02", [10, 10, 10, 10]);
    const todaySmall = nySession("2026-09-02", [10], 30, LDN);
    const past = nySession("2026-09-01", [10, -10, 10]);
    const r = situationsFor(LIMIT3, ctxOf([...past, ...today, ...todaySmall], "2026-09-02T18:00:00Z"));
    const status = Object.fromEntries(r.situations.map((s) => [s.key, s.status]));
    assert.equal(status["S-ny-2026-09-01"], "followed");
    assert.equal(status["S-ny-2026-09-02"], "missed");
    assert.equal(status["S-ldn-2026-09-02"], "pending");
    assert.ok(r.pendingUntil);
  });

  it("an hour is read on each account's own clock", () => {
    /* 13:00 New York is 18:00 London: the same instant is in the window for one account only. */
    const rule: FocusRule = { family: "time-window", hour: 13 };
    const ny = trade(NY, "2026-09-01T17:15:00Z", 10);
    const ldn = trade(LDN, "2026-09-01T17:15:00Z", 10);
    const s = situationsFor(rule, ctxOf([ny, ldn], "2026-09-03T00:00:00Z")).situations;
    assert.equal(s.find((x) => x.accountId === "ny")!.status, "missed");
    assert.equal(s.find((x) => x.accountId === "ldn")!.status, "followed");
  });

  it("keeps outcome money per currency and never adds currencies together", () => {
    const usd = nySession("2026-09-01", [100, 100, 100, -500]);
    const cad = nySession("2026-09-01", [40, 40, 40, -90], 30, LDN).map((t) => ({ ...t, currency: "CAD" }));
    const ctx = ctxOf([...usd, ...cad], "2026-09-05T00:00:00Z");
    const f = focusFrom(LIMIT3, computeBaseline([], "2026-08-01T00:00:00Z", "2026-08-01T00:00:00Z"), "2026-08-01T00:00:00Z", { scope: { kind: "accounts", accountIds: ["ny", "ldn"] } });
    const e = evaluate({ focus: f, ctx, version: "v", windowStart: {}, accountsMissing: [] });
    assert.deepEqual(e.outcome!.missed.net, { USD: -500, CAD: -90 });
    assert.deepEqual(e.outcome!.followed.net, { USD: 300, CAD: 120 });
  });
});

describe("baseline", () => {
  const sits = (statuses: Situation["status"][]): Situation[] =>
    statuses.map((status, i) => ({ key: `k${i}`, accountId: "ny", anchor: `2026-08-${String(i + 1).padStart(2, "0")}T14:00:00.000Z`, day: `2026-08-${String(i + 1).padStart(2, "0")}`, status, tradeIds: [], detail: { family: "session-limit", trades: 1 } }));

  it("takes the latest resolved situations before the cutoff, and excludes ones still pending", () => {
    const list = sits([...Array(28).fill("missed"), "followed", "pending", "followed"]);
    const b = computeBaseline(list, "2026-08-31T00:00:00Z", "2026-08-31T00:00:00Z");
    assert.equal(b.situations, 29);
    assert.equal(b.followed, 1);
    assert.deepEqual(b.excluded, ["k29"]);
    assert.equal(b.status, "set");
    assert.equal(computeBaseline(list, "2026-08-31T00:00:00Z", "x").keys.length <= DIRECTIVE.baselineWindow, true);
  });

  it("is insufficient below the minimum, and a proposal still says so honestly", () => {
    const b = computeBaseline(sits(["followed", "missed"]), "2026-09-01T00:00:00Z", "x");
    assert.equal(b.status, "insufficient");
    const p = propose({ rule: RESET, scope: { kind: "account", accountIds: ["ny"] }, source: { kind: "manual" }, ctx: ctxOf([], "2026-09-01T00:00:00Z") });
    assert.equal(p.baseline.status, "insufficient");
    assert.equal(p.baseline.rate, null);
  });

  it("notices when older history changes, and only calls the comparison broken when it changes a lot", () => {
    const list = sits(Array(20).fill("missed"));
    const b = computeBaseline(list, "2026-09-01T00:00:00Z", "x");
    assert.equal(checkBaseline(b, list, "2026-09-01T00:00:00Z", {}).status, "same");
    const one = list.map((s, i) => (i === 3 ? { ...s, status: "followed" as const } : s));
    assert.equal(checkBaseline(b, one, "2026-09-01T00:00:00Z", {}).status, "drift");
    const many = list.map((s, i) => (i < 8 ? { ...s, status: "followed" as const } : s));
    assert.equal(checkBaseline(b, many, "2026-09-01T00:00:00Z", {}).status, "changed");
    assert.equal(checkBaseline(b, list, "2026-09-01T00:00:00Z", { ny: "2026-08-10" }).status, "unchecked", "a read that does not reach back is not a check");
  });
});

describe("progress", () => {
  const base = (followed: number, situations: number): Baseline => ({
    status: situations >= DIRECTIVE.minBaseline ? "set" : "insufficient",
    situations,
    followed,
    rate: situations ? followed / situations : null,
    from: "2026-08-01",
    to: "2026-08-30",
    computedAt: "x",
    keys: Array.from({ length: situations }, (_, i) => ({ k: `b${i}`, f: i < followed })),
    excluded: [],
  });
  const same = { status: "same" as const, differing: 0, currentRate: null };

  it("waits for enough situations, never compares without a starting point, and needs a real change", () => {
    assert.equal(classify(base(10, 30), { situations: 5, followed: 5, rate: 1 }, same, true).progress, "building");
    assert.equal(classify(base(1, 3), { situations: 12, followed: 10, rate: 10 / 12 }, same, true).progress, "tracking");
    assert.equal(classify(base(10, 30), { situations: 12, followed: 11, rate: 11 / 12 }, same, true).progress, "improving");
    assert.equal(classify(base(10, 30), { situations: 8, followed: 4, rate: 0.5 }, same, true).progress, "steady", "a small sample's change is not called a change");
    assert.equal(classify(base(25, 30), { situations: 12, followed: 4, rate: 4 / 12 }, same, true).progress, "below-start");
    assert.equal(classify(base(25, 30), { situations: 12, followed: 4, rate: 4 / 12 }, { status: "changed", differing: 9, currentRate: 0.5 }, true).progress, "baseline-changed");
    assert.equal(classify(base(25, 30), { situations: 12, followed: 4, rate: 4 / 12 }, same, false).progress, "scope-unavailable");
  });

  it("suggests a review only when the change holds recently too, and respects keep going", () => {
    const b = base(10, 30);
    const tracked = { situations: 16, followed: 15, rate: 15 / 16 };
    const recent = { situations: 10, followed: 10, rate: 1 };
    assert.equal(reviewFor({ progress: "improving", baseline: b, tracked, recent, dismissedAt: null, previous: null, now: "n" })!.reason, "improved");
    assert.equal(reviewFor({ progress: "improving", baseline: b, tracked, recent: { situations: 10, followed: 4, rate: 0.4 }, dismissedAt: null, previous: null, now: "n" }), null);
    assert.equal(reviewFor({ progress: "improving", baseline: b, tracked, recent, dismissedAt: 12, previous: null, now: "n" }), null);
    assert.equal(reviewFor({ progress: "improving", baseline: b, tracked: { ...tracked, situations: 22 }, recent, dismissedAt: 12, previous: null, now: "n" })!.reason, "improved");
    assert.equal(reviewFor({ progress: "steady", baseline: base(27, 30), tracked: { situations: 15, followed: 14, rate: 14 / 15 }, recent, dismissedAt: null, previous: null, now: "n" })!.reason, "held");
  });

  it("follows a focus end to end: tracked after activation only, pauses excluded, and never completes it", () => {
    /* Before: 20 sessions of 5 trades (over a limit of 3). After: 16 sessions of 2 trades. */
    const before = weekdays("2026-06-01", 20).flatMap((d) => nySession(d, [10, -10, 10, -10, 10]));
    const after = weekdays("2026-07-01", 16).flatMap((d) => nySession(d, [10, -10]));
    const activatedAt = "2026-06-30T12:00:00.000Z";
    const all = ctxOf([...before, ...after], "2026-08-01T00:00:00Z");
    const proposal = propose({ rule: LIMIT3, scope: { kind: "account", accountIds: ["ny"] }, source: { kind: "manual" }, ctx: { ...all, now: new Date(activatedAt) } });
    assert.equal(proposal.baseline.situations, 20);
    assert.equal(proposal.baseline.rate, 0);

    const focus = focusFrom(LIMIT3, proposal.baseline, activatedAt);
    const e = evaluate({ focus, ctx: all, version: "v1", windowStart: {}, accountsMissing: [] });
    assert.equal(e.tracked.situations, 16);
    assert.equal(e.tracked.followed, 16);
    assert.equal(e.progress, "improving");
    assert.equal(e.review?.reason, "improved");
    assert.equal(e.baselineCheck.status, "same");
    assert.equal(focus.status, "active", "a review is a suggestion; the focus is untouched");

    const paused = focusFrom(LIMIT3, proposal.baseline, activatedAt, { pauses: [{ from: "2026-07-01T00:00:00.000Z", to: "2026-07-15T00:00:00.000Z" }] });
    const ep = evaluate({ focus: paused, ctx: all, version: "v1", windowStart: {}, accountsMissing: [] });
    assert.ok(ep.tracked.situations < 16, "situations inside a pause are not counted");
  });

  it("bumps the revision only when something the trader sees changes, and remembers what changed", () => {
    const days = weekdays("2026-07-01", 8);
    const trades = days.flatMap((d) => nySession(d, [10, 10]));
    const focus = focusFrom(LIMIT3, computeBaseline([], "2026-06-30T00:00:00Z", "x"), "2026-06-30T00:00:00.000Z");
    const first = evaluate({ focus, ctx: ctxOf(trades, "2026-08-01T00:00:00Z"), version: "a", windowStart: {}, accountsMissing: [] });
    const again = evaluate({ focus: { ...focus, evaluation: first }, ctx: ctxOf(trades, "2026-08-01T00:00:00Z"), version: "b", windowStart: {}, accountsMissing: [] });
    assert.equal(again.revision, first.revision);
    const more = [...trades, ...nySession("2026-07-20", [1, 1, 1, 1])];
    const third = evaluate({ focus: { ...focus, evaluation: again }, ctx: ctxOf(more, "2026-08-01T00:00:00Z"), version: "c", windowStart: {}, accountsMissing: [] });
    assert.equal(third.revision, first.revision + 1);
    assert.deepEqual(third.previous && [third.previous.situations, third.previous.followed], [8, 8]);
  });

  it("carries stored outcomes for situations older than an account's read window", () => {
    const days = weekdays("2026-07-01", 10);
    const trades = days.flatMap((d) => nySession(d, [10]));
    const focus = focusFrom(LIMIT3, computeBaseline([], "2026-06-30T00:00:00Z", "x"), "2026-06-30T00:00:00.000Z");
    const full = evaluate({ focus, ctx: ctxOf(trades, "2026-08-01T00:00:00Z"), version: "a", windowStart: {}, accountsMissing: [] });
    assert.equal(full.tracked.situations, 10);
    /* Later only the last few days are read: the earlier ones still count, from what was stored. */
    const recentOnly = trades.filter((t) => t.openTradingDay >= days[6]!);
    const cut = evaluate({ focus: { ...focus, evaluation: full }, ctx: ctxOf(recentOnly, "2026-08-01T00:00:00Z"), version: "b", windowStart: { ny: days[6]! }, accountsMissing: [] });
    assert.equal(cut.tracked.situations, 10);
  });
});

describe("eligibility", () => {
  const insight = (detector: string, key: string, polarity = "opportunity", origin?: never) => ({ id: key, key, detector, polarity, ...(origin ? { origin } : {}) });

  it("only behaviours Development can follow, in their worth-a-look form", () => {
    const all = { kind: "all" } as const;
    assert.deepEqual(insightEligibility(insight("behaviour.after-loss", "behaviour.after-loss:next-trade:opportunity"), all), { eligible: true, rule: RESET, scope: { kind: "trader" } });
    assert.deepEqual(insightEligibility(insight("behaviour.session-depth", "behaviour.session-depth:3:opportunity"), all), { eligible: true, rule: LIMIT3, scope: { kind: "trader" } });
    assert.deepEqual(insightEligibility(insight("timing.hour", "timing.hour:13:opportunity"), all), { eligible: true, rule: { family: "time-window", hour: 13 }, scope: { kind: "trader" } });
    assert.equal(insightEligibility(insight("behaviour.after-loss", "behaviour.after-loss:next-trade:strength", "strength"), all).eligible, false);
    for (const d of ["timing.weekday", "setup.edge", "instrument.symbol", "instrument.direction", "consistency.green-run", "consistency.loss-concentration", "consistency.after-red-day", "shift.recent"]) {
      assert.equal(insightEligibility(insight(d, `${d}:x:opportunity`), all).eligible, false, d);
    }
  });

  it("inherits the Insight's scope and never promotes one account's finding to the trader", () => {
    const one = { id: "k@a1", key: "behaviour.after-loss:next-trade:opportunity", detector: "behaviour.after-loss", polarity: "opportunity", origin: { kind: "account" as const, accountId: "a1" } };
    assert.deepEqual(insightEligibility(one, { kind: "all" }), { eligible: true, rule: RESET, scope: { kind: "account", accountIds: ["a1"] } });
    const several = { ...one, origin: { kind: "accounts" as const, accountIds: ["a1", "a2"], of: 4 } };
    assert.deepEqual(insightEligibility(several, { kind: "all" }), { eligible: true, rule: RESET, scope: { kind: "accounts", accountIds: ["a1", "a2"] } });
    assert.deepEqual(insightEligibility({ ...one, origin: { kind: "trader" } }, { kind: "account", accountId: "a9" }), { eligible: true, rule: RESET, scope: { kind: "account", accountIds: ["a9"] } });
  });
});

describe("records", () => {
  it("reads rules strictly and rejects malformed focus documents", () => {
    assert.equal(readRule({ family: "post-loss-reset", minutes: 3 }), null, "the reset window is Vertsai's, not a free number");
    assert.equal(readRule({ family: "time-window", hour: 24 }), null);
    assert.deepEqual(readRule({ family: "session-limit", maxTrades: 3 }), LIMIT3);
    const good = focusFrom(LIMIT3, computeBaseline([], "2026-06-30T00:00:00Z", "2026-06-30T00:00:00.000Z"), "2026-06-30T00:00:00.000Z");
    const doc: Partial<Focus> = { ...good };
    delete doc.id;
    assert.ok(readFocus("f1", doc));
    assert.equal(readFocus("../f1", doc), null);
    assert.equal(readFocus("f1", { ...doc, scope: { kind: "account", accountIds: ["a", "b"] } }), null);
    assert.equal(readFocus("f1", { ...doc, status: "deleted" }), null);
    assert.equal(readFocus("f1", { ...doc, evaluation: { junk: true } })!.evaluation, null, "a malformed evaluation is simply recomputed");
  });

  it("re-evaluates only when the trades or focus change, or a pending moment passes", () => {
    const f = focusFrom(LIMIT3, computeBaseline([], "2026-06-30T00:00:00Z", "x"), "2026-06-30T00:00:00.000Z");
    const fp = { count: 10, revisions: 10, net: 0, latest: "2026-07-01T00:00:00Z", known: 10 };
    const key = evaluationKey({ focus: f, fingerprint: fp, accounts: [NY] });
    assert.notEqual(key, evaluationKey({ focus: { ...f, revision: 1 }, fingerprint: fp, accounts: [NY] }));
    assert.notEqual(key, evaluationKey({ focus: f, fingerprint: { ...fp, revisions: 11 }, accounts: [NY] }));
    const e = evaluate({ focus: f, ctx: ctxOf([], "2026-08-01T00:00:00Z"), version: key, windowStart: {}, accountsMissing: [] });
    assert.equal(needsEvaluation({ ...f, evaluation: e }, key, new Date("2026-08-02T00:00:00Z")), false);
    assert.equal(needsEvaluation({ ...f, evaluation: { ...e, pendingUntil: "2026-08-01T01:00:00.000Z" } }, key, new Date("2026-08-02T00:00:00Z")), true);
    assert.equal(needsEvaluation({ ...f, status: "completed", evaluation: null }, key, new Date()), false);
  });

  it("a confirmation is bound to the exact starting point the trader saw", () => {
    const scope = { kind: "account" as const, accountIds: ["ny"] };
    const b = computeBaseline([], "x", "x");
    assert.equal(proposalBasis({ rule: LIMIT3, scope, baseline: b }), proposalBasis({ rule: LIMIT3, scope, baseline: { ...b } }));
    assert.notEqual(proposalBasis({ rule: LIMIT3, scope, baseline: b }), proposalBasis({ rule: LIMIT3, scope, baseline: { ...b, keys: [{ k: "x", f: true }] } }));
    assert.notEqual(proposalBasis({ rule: LIMIT3, scope, baseline: b }), proposalBasis({ rule: RESET, scope, baseline: b }));
  });

  it("the two-proportion test behaves at known points", () => {
    assert.ok(twoProportionP(5, 10, 5, 10) > 0.999);
    assert.ok(twoProportionP(18, 20, 6, 20) < 0.001);
    assert.equal(twoProportionP(0, 0, 3, 5), 1);
  });
});

describe("boundaries", () => {
  const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
  it("Development never imports Coach or a model, and the pure engine never touches the server", () => {
    for (const file of ["directive", "eligibility", "orchestrator", "stats", "stored", "trades", "types", "version", "evaluators/index", "evaluators/shared", "evaluators/post-loss-reset", "evaluators/sessions"]) {
      const source = read(`lib/development/${file}.ts`);
      assert.doesNotMatch(source, /from "[^"]*(coach|gemini|generative|firebase|server-only)[^"]*"|import "server-only"/iu, file);
    }
    for (const file of ["store", "insight-source"]) assert.doesNotMatch(read(`lib/development/${file}.ts`), /from "[^"]*(coach|gemini|generative|insights\/(provider|interpret|model))[^"]*"/iu, file);
  });
});

describe("what the screen says", () => {
  const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

  it("shows a count, not a rate, until there is enough evidence, and never compares without a starting point", async () => {
    const { focusView } = await import("../lib/development/view.ts");
    const days = weekdays("2026-07-01", 3);
    const trades = days.flatMap((d) => nySession(d, [-100, 50], 30));
    const baseline = computeBaseline([], "2026-06-30T00:00:00Z", "2026-06-30T00:00:00.000Z");
    const focus = focusFrom(RESET, baseline, "2026-06-30T00:00:00.000Z");
    const evaluation = evaluate({ focus, ctx: ctxOf(trades, "2026-08-01T00:00:00Z"), version: "v", windowStart: {}, accountsMissing: [] });
    const view = focusView({ ...focus, evaluation }, { ny: "Main" }, () => "");
    assert.equal(view.progress, "building");
    assert.equal(view.since?.value, "3 of 3", "three situations are a count, not 100%");
    assert.equal(view.start, null);
    assert.equal(view.change, null);
    assert.match(view.headline, /You reset after 3 of 3 losses since you started\./);
  });

  it("says plainly when the starting point leaves little room to change", async () => {
    const { proposalFit } = await import("../lib/development/view.ts");
    const high = { ...computeBaseline([], "x", "x"), status: "set" as const, situations: 30, followed: 28, rate: 28 / 30 };
    assert.match(proposalFit(RESET, high, true)!, /already do this in 93%/);
    assert.match(proposalFit(RESET, high, true)!, /something else/);
    assert.equal(proposalFit(RESET, { ...high, followed: 12, rate: 0.4 }, true), null);
  });

  it("uses no psychological labels, no judgement and no em dashes in anything Development writes", async () => {
    const view = await import("../lib/development/view.ts");
    const words = [RESET, LIMIT3, { family: "time-window" as const, hour: 13 }].flatMap((r) => Object.values(view.ruleCopy(r)).flatMap((v) => (typeof v === "string" ? [v] : Object.values(v))));
    const sources = [read("lib/development/view.ts"), read("components/app/development/FocusWorkspace.tsx"), read("components/app/development/ProposalPanel.tsx"), read("app/app/development/new/page.tsx"), read("components/app/development/StartPanel.tsx"), read("components/app/development/ReviewWorkspace.tsx"), read("app/app/development/history/page.tsx"), read("components/app/development/FocusParts.tsx"), ...words];
    /* "Emotional regulation" is the name of a skill in the approved design (King, 2026-10-13), never a label on the trader. */
    const visible = sources.join("\n").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replaceAll('"Emotional regulation"', "");
    assert.doesNotMatch(visible, /revenge|fomo|greed|fear|emotional|undisciplined|lack of discipline|failing|bad trader/iu);
    for (const r of [RESET, LIMIT3]) for (const s of Object.values(view.ruleCopy(r))) if (typeof s === "string") assert.doesNotMatch(s, /[–—]/u);
  });

  it("hands Coach a bounded description, and Development's preview never reaches production", () => {
    const handoff = read("lib/development/coach-handoff.ts");
    assert.match(handoff, /\.slice\(-10\)/, "at most the latest ten situations");
    assert.doesNotMatch(handoff, /listTrades|getTrade/, "Coach is handed the stored evaluation, never trades");
    assert.match(read("lib/firestore/coach-handoff.ts"), /case "development":\s*return developmentHandoff\(uid, subject\.focusId\);/);
    assert.match(read("lib/firestore/coach-conversations.ts"), /case "development":\s*query = query\.where\("subject\.focusId", "==", subject\.focusId\)\.where\("subject\.stamp", "==", subject\.stamp\);/);
    assert.match(read("app/app/development/page.tsx"), /process\.env\.NODE_ENV === "development" && \(PREVIEW_STATES/);
    /* The review and history previews are development-only too (nothing read or written). */
    assert.match(read("app/app/development/review/page.tsx"), /process\.env\.NODE_ENV === "development" && \(PREVIEW_STATES/);
    assert.match(read("app/app/development/history/page.tsx"), /process\.env\.NODE_ENV === "development" && params\.preview === "1"/);
  });

  it("offers Work on this only where Development can follow the Insight, decided by Development", () => {
    const page = read("app/app/insights/page.tsx");
    assert.match(page, /insightEligibility\(insight, report\.scope\)/);
    assert.match(page, /\{ kind: "view", href: "\/app\/development" \}/);
    assert.doesNotMatch(read("lib/insights/orchestrator.ts"), /lib\/development/, "the Insights engine never imports Development");
  });
});

describe("Start a focus, the counted habits (King, 2026-10-14)", () => {
  const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
  const OWNED = [
    { id: "a1", status: "active", createdAt: "2026-01-01T00:00:00.000Z" },
    { id: "a2", status: "active", createdAt: "2026-02-01T00:00:00.000Z" },
  ];

  it("lets the trader choose the hour to keep clear by hand, and refuses anything that is not an hour", async () => {
    const { manualInput } = await import("../lib/development/scope.ts");
    assert.deepEqual(manualInput("time-window", "", "a1", OWNED, "13")?.rule, { family: "time-window", hour: 13 });
    assert.deepEqual(manualInput("time-window", "", "all", OWNED, "0")?.rule, { family: "time-window", hour: 0 });
    for (const bad of ["", "24", "-1", "9.5", "1e1", "abc", "123"]) assert.equal(manualInput("time-window", "", "a1", OWNED, bad), null, bad);
    assert.equal(manualInput("time-window", "", "someone-else", OWNED, "13"), null, "only the trader's own accounts");
  });

  it("keeps the other counted habits as they were", async () => {
    const { manualInput } = await import("../lib/development/scope.ts");
    assert.deepEqual(manualInput("session-limit", "4", "a1", OWNED)?.rule, { family: "session-limit", maxTrades: 4 });
    assert.equal(manualInput("session-limit", "9", "a1", OWNED), null);
    assert.equal(manualInput("post-loss-reset", "", "all", OWNED)?.rule.family, "post-loss-reset");
    assert.equal(manualInput("plan-adherence", "", "a1", OWNED), null, "check-in habits are not startable yet");
  });

  it("names each goal, its rule and its skill in the trader's words", async () => {
    const { goalName, ruleSentence, suggestedSkill } = await import("../lib/development/view.ts");
    assert.equal(ruleSentence({ family: "time-window", hour: 9 }), "I don't open trades between 09:00 and 10:00.");
    assert.equal(ruleSentence(LIMIT3), "I stop after 3 trades a day.");
    assert.match(ruleSentence(RESET), /^After a losing trade, I wait \d+ minutes before the next one\.$/u);
    assert.equal(goalName({ family: "time-window", hour: 9 }), "Trading at my worst hour");
    assert.equal(suggestedSkill(RESET), "Emotional regulation");
    assert.equal(suggestedSkill(LIMIT3), "Patience");
  });

  it("never hands the server page a constant from a client module", () => {
    const page = read("app/app/development/new/page.tsx");
    assert.doesNotMatch(page, /import \{[^}]*\b(CARD|CARD_SELECTED)\b[^}]*\} from "@\/components\/app\/development\/StartPanel"/u);
    assert.doesNotMatch(read("components/app/development/card-styles.ts"), /^\s*["']use client["'];?\s*$/mu);
  });

  it("starts nothing on its own: the only write is the confirmed start", () => {
    const page = read("app/app/development/new/page.tsx");
    assert.doesNotMatch(page.replace(/\/\*[\s\S]*?\*\//g, ""), /startFocusAction|saveFocus|setDoc|addDoc|firebase-admin|\.collection\(/u);
    assert.match(read("components/app/development/StartPanel.tsx"), /useActionState\(startFocusAction/u);
  });

  it("draws the current focus, its review and history from Vertsai's figures only, and closes nothing on its own", () => {
    const workspace = read("components/app/development/FocusWorkspace.tsx");
    const review = read("components/app/development/ReviewWorkspace.tsx");
    for (const [path, source] of [["FocusWorkspace", workspace], ["ReviewWorkspace", review]] as const) {
      assert.doesNotMatch(source, /coach-model|generative|gemini|fetch\(/iu, `${path}: no model`);
      assert.match(source, /changeFocusAction\(view\.id, revision,/u, `${path}: the existing lifecycle action, against the drawn revision`);
    }
    /* Finishing and switching are the trader's decision on the review, never a single click in Manage. */
    assert.match(workspace, /href="\/app\/development\/review\?choice=finish"/u);
    assert.match(workspace, /href="\/app\/development\/review\?choice=switch"/u);
    assert.doesNotMatch(workspace, /act\("complete"\)|act\("set-aside"\)/u);
    assert.match(review, /disabled=\{!choice \|\| pending\}/u, "nothing until a choice is made");
    /* Keep going only when Vertsai suggested the review. */
    assert.match(review, /const canKeep = view\.review !== null;/u);
    const history = read("app/app/development/history/page.tsx");
    assert.match(history, /focusById\(user\.uid, opened\)/u, "a past focus is read under the trader's own path");
    assert.doesNotMatch(history, /changeFocusAction|startFocusAction/u, "history only reads");
  });

  it("names each recent situation by its day and account, newest first", async () => {
    const { dayLabel } = await import("../lib/development/view.ts");
    assert.equal(dayLabel("2026-10-12"), "Mon 12 Oct");
    assert.equal(dayLabel("2026-02-28"), "Sat 28 Feb");
    assert.equal(dayLabel("nonsense"), "nonsense");
  });
});
