import "server-only";

import { AggregateField, FieldValue } from "firebase-admin/firestore";

import { getAdminDb } from "@/lib/firestore/admin";
import { listTrades } from "@/lib/firestore/trades";
import type { TradingAccount } from "@/lib/trading/accounts";
import { DEVELOPMENT_ENGINE_VERSION, DIRECTIVE } from "@/lib/development/directive";
import { situationsFor } from "@/lib/development/evaluators";
import { computeBaseline, evaluate, propose, reliable, type Proposal } from "@/lib/development/orchestrator";
import { isSafeFocusId, readFocus } from "@/lib/development/stored";
import { sameInsightFocus, sameRuleFocus } from "@/lib/development/scope";
import { buildTrades, type DevAccount } from "@/lib/development/trades";
import type { Focus, FocusRule, FocusScope, FocusSource } from "@/lib/development/types";
import { evaluationKey, needsEvaluation, proposalBasis, type TradesFingerprint } from "@/lib/development/version";

/**
 * Development's reads and writes. Always beneath one trader's uid, which the caller takes from the
 * verified session, never from the request: there is no path here to another trader's records.
 *
 *   users/{uid}/developmentFocuses/{focusId}   one document per focus, current or past: its
 *                                              definition, source, frozen starting point, pauses
 *                                              and latest evaluation (bounded: DIRECTIVE)
 *   users/{uid}/development/current            which focus is the current one, if any: read and
 *                                              written only inside transactions, which is what
 *                                              makes "one current focus" hold under concurrency
 *
 * Written only by the server; firestore.rules denies every client path, as everywhere else.
 *
 * ─── What a visit costs ─────────────────────────────────────────────────────────────
 *
 * Unchanged history: the pointer, the focus, five index aggregations (the trades fingerprint) and
 * a short list of past focuses (summary fields only). No trade is read. Changed history, or a
 * pending situation whose moment has passed: that, plus the focus's accounts' trades since a
 * couple of days before its starting point, at most DIRECTIVE.maxTradesPerAccount + 1 per account.
 */

const db = () => getAdminDb();
const focuses = (uid: string) => db().collection("users").doc(uid).collection("developmentFocuses");
const currentDoc = (uid: string) => db().collection("users").doc(uid).collection("development").doc("current");

/** One line per outcome; never the uid, an account or a figure. */
const note = (outcome: string) => console.info(`[development] ${outcome}`);

export class FocusChangedError extends Error {}

export async function tradesFingerprint(uid: string): Promise<TradesFingerprint> {
  const trades = db().collection("users").doc(uid).collection("trades");
  /* Single-field aggregations, each answered from a field's own automatic index (as Insights does). */
  const [count, revisions, net, latest, known] = await Promise.all([
    trades.count().get(),
    trades.aggregate({ value: AggregateField.sum("revision") }).get(),
    trades.aggregate({ value: AggregateField.sum("netPnlMinor") }).get(),
    trades.orderBy("updatedAt", "desc").limit(1).select("updatedAt").get(),
    trades.where("netPnlMinor", "!=", null).count().get(),
  ]);
  const at = latest.docs[0]?.get("updatedAt");
  return { count: count.data().count, revisions: revisions.data().value ?? 0, net: net.data().value ?? 0, latest: typeof at === "string" ? at : null, known: known.data().count };
}

const devAccount = (a: TradingAccount): DevAccount => ({ id: a.id, timezone: a.timezone, dayBoundaryMinutes: a.dayBoundaryMinutes });

function shiftDay(day: string, days: number): string {
  const at = new Date(`${day}T00:00:00Z`);
  at.setUTCDate(at.getUTCDate() + days);
  return at.toISOString().slice(0, 10);
}

/**
 * The trades of the given accounts, and for each account the first day its read fully shows. Read
 * newest first per account, bounded; when `fromDay` is given only from a day before it.
 */
async function readScopeTrades(uid: string, accounts: readonly TradingAccount[], fromDay: string | null) {
  const limit = DIRECTIVE.maxTradesPerAccount + 1;
  const windowStart: Record<string, string> = {};
  const reads = await Promise.all(
    accounts.map(async (account) => {
      const read = await listTrades(uid, { accountId: account.id, limit, ...(fromDay ? { fromTradingDay: shiftDay(fromDay, -2) } : {}) });
      let trades = read;
      let start = fromDay ? shiftDay(fromDay, -1) : null;
      if (read.length >= limit) {
        /* Cut: the oldest day read may be missing trades, so it is not judged. */
        const oldest = read.reduce((m, t) => (t.tradingDay < m ? t.tradingDay : m), read[0]!.tradingDay);
        trades = read.filter((t) => t.tradingDay > oldest);
        const cut = shiftDay(oldest, 1);
        start = start && start > cut ? start : cut;
      }
      if (start) windowStart[account.id] = start;
      return trades;
    }),
  );
  return { trades: buildTrades(reads.flat(), accounts.map(devAccount)), windowStart };
}

/* ─────────────────────────────────────────────────────────────── reading ───── */

export interface FocusSummary {
  id: string;
  status: Focus["status"];
  rule: FocusRule;
  scope: FocusScope;
  sourceTitle: string | null;
  activatedAt: string;
  endedAt: string | null;
  baselineRate: number | null;
  tracked: { situations: number; followed: number } | null;
}

export type LoadedDevelopment =
  | { ok: true; current: Focus | null; past: FocusSummary[] }
  | { ok: false };

async function getFocus(uid: string, id: string): Promise<Focus | null> {
  if (!isSafeFocusId(id)) return null;
  const snapshot = await focuses(uid).doc(id).get();
  return snapshot.exists ? readFocus(snapshot.id, snapshot.data()) : null;
}

export async function currentFocusId(uid: string): Promise<string | null> {
  const id = (await currentDoc(uid).get()).get("focusId");
  return isSafeFocusId(id) ? id : null;
}

/** The trader's past focuses, most recent first: summary fields only, so long evaluations are not read. */
export async function pastFocuses(uid: string, except: string | null, limit = 6): Promise<FocusSummary[]> {
  const snapshot = await focuses(uid)
    .orderBy("createdAt", "desc")
    .limit(limit + 1)
    .select("status", "rule", "scope", "source.title", "source.kind", "activatedAt", "endedAt", "baseline.rate", "baseline.status", "evaluation.tracked")
    .get();
  const out: FocusSummary[] = [];
  for (const doc of snapshot.docs) {
    if (doc.id === except) continue;
    const data = doc.data();
    const status = data.status;
    if (status !== "completed" && status !== "set-aside") continue;
    const rule = data.rule as FocusRule | undefined;
    const scope = data.scope as FocusScope | undefined;
    if (!rule || !scope || typeof data.activatedAt !== "string") continue;
    const tracked = data.evaluation?.tracked;
    out.push({
      id: doc.id,
      status,
      rule,
      scope,
      sourceTitle: data.source?.kind === "insight" && typeof data.source.title === "string" ? data.source.title : null,
      activatedAt: data.activatedAt,
      endedAt: typeof data.endedAt === "string" ? data.endedAt : null,
      baselineRate: data.baseline?.status === "set" && typeof data.baseline.rate === "number" ? data.baseline.rate : null,
      tracked: tracked && Number.isSafeInteger(tracked.situations) && Number.isSafeInteger(tracked.followed) ? { situations: tracked.situations, followed: tracked.followed } : null,
    });
  }
  return out.slice(0, limit);
}

/**
 * The current focus, evaluated if its evidence could have changed, and the past ones. `owned` are
 * the trader's own accounts, already read: a focus's accounts that are no longer among them are
 * reported missing and never read.
 */
export async function loadDevelopment(uid: string, owned: readonly TradingAccount[], now: Date = new Date()): Promise<LoadedDevelopment> {
  try {
    const id = await currentFocusId(uid);
    const [focus, past] = await Promise.all([id ? getFocus(uid, id) : Promise.resolve(null), pastFocuses(uid, id)]);
    const current = focus && (focus.status === "active" || focus.status === "paused") ? await evaluated(uid, focus, owned, now) : null;
    return { ok: true, current, past };
  } catch (error) {
    console.error("[development] could not load development", error instanceof Error ? error.name : "unknown");
    return { ok: false };
  }
}

/** A running focus with an evaluation that is current for its trades, stored if it was recomputed. */
export async function evaluated(uid: string, focus: Focus, owned: readonly TradingAccount[], now: Date): Promise<Focus> {
  const byId = new Map(owned.map((a) => [a.id, a]));
  const accounts = focus.scope.accountIds.map((id) => byId.get(id)).filter((a): a is TradingAccount => a !== undefined);
  const accountsMissing = focus.scope.accountIds.filter((id) => !byId.has(id));
  const fingerprint = await tradesFingerprint(uid);
  const key = evaluationKey({ focus, fingerprint, accounts: accounts.map(devAccount) });
  if (!needsEvaluation(focus, key, now)) {
    note("evaluation reused");
    return focus;
  }
  const fromDay = focus.baseline.status === "set" && focus.baseline.from ? focus.baseline.from : null;
  const { trades, windowStart } = accounts.length ? await readScopeTrades(uid, accounts, fromDay) : { trades: [], windowStart: {} };
  const evaluation = evaluate({ focus, ctx: { trades, accounts: new Map(accounts.map((a) => [a.id, devAccount(a)])), now }, version: key, windowStart, accountsMissing });

  /* Only onto the same focus revision: a pause or completion meanwhile wins, and is evaluated next time. */
  const stored = await db().runTransaction(async (tx) => {
    const ref = focuses(uid).doc(focus.id);
    const latest = readFocus(focus.id, (await tx.get(ref)).data());
    if (!latest || latest.revision !== focus.revision) return latest;
    if (latest.evaluation?.version === key && latest.evaluation.evaluatedAt >= evaluation.evaluatedAt) return latest;
    tx.update(ref, { evaluation });
    return { ...latest, evaluation };
  });
  note(`evaluated: ${evaluation.progress}, ${evaluation.tracked.situations} tracked`);
  return stored ?? { ...focus, evaluation };
}

/* ───────────────────────────────────────────────────────────── proposing ───── */

export async function proposalFor(uid: string, input: { rule: FocusRule; scope: FocusScope; source: FocusSource }, owned: readonly TradingAccount[], now: Date = new Date()): Promise<Proposal> {
  return (await proposalsFor(uid, input.scope, [input], owned, now))[0]!;
}

/** Several proposals over the same accounts, from one read of their trades (the start page's choices). */
export async function proposalsFor(uid: string, scope: FocusScope, inputs: readonly { rule: FocusRule; scope: FocusScope; source: FocusSource }[], owned: readonly TradingAccount[], now: Date = new Date()): Promise<Proposal[]> {
  const accounts = owned.filter((a) => scope.accountIds.includes(a.id));
  const { trades, windowStart } = await readScopeTrades(uid, accounts, null);
  const ctx = { trades, accounts: new Map(accounts.map((a) => [a.id, devAccount(a)])), now };
  return inputs.map((input) => propose({ ...input, ctx, windowStart }));
}

/** The trader's current focus as stored, if it is still running: no evaluation, no trade read. */
export async function currentFocus(uid: string): Promise<Focus | null> {
  const id = await currentFocusId(uid);
  const focus = id ? await getFocus(uid, id) : null;
  return focus && (focus.status === "active" || focus.status === "paused") ? focus : null;
}

/* ──────────────────────────────────────────────────────────────── writing ───── */

export type StartResult =
  | { ok: true; focusId: string; existing: boolean }
  | { ok: false; reason: "changed" | "conflict" | "unavailable" };

/**
 * Starts a focus from a proposal recomputed on the server just now. Refused when:
 *
 *   changed     what would be recorded differs from what the trader confirmed (`basis`)
 *   conflict    another focus is current and the trader did not choose to replace exactly that one
 *
 * The same Insight confirmed twice (two tabs, a double submit) returns the focus it already
 * started rather than a second one. Replacing sets the current focus aside in the same transaction.
 */
export async function startFocus(uid: string, proposal: Proposal, basis: string, replace: string | null, now: Date = new Date()): Promise<StartResult> {
  if (proposalBasis(proposal) !== basis) return { ok: false, reason: "changed" };
  const nowIso = now.toISOString();
  return db().runTransaction(async (tx) => {
    const pointer = await tx.get(currentDoc(uid));
    const currentId = pointer.get("focusId");
    const current = isSafeFocusId(currentId) ? readFocus(currentId, (await tx.get(focuses(uid).doc(currentId))).data()) : null;
    const running = current && (current.status === "active" || current.status === "paused") ? current : null;
    if (running) {
      if (proposal.source.kind === "insight" ? sameInsightFocus(running, proposal.source.key, proposal.scope) : sameRuleFocus(running, proposal.rule, proposal.scope)) {
        return { ok: true as const, focusId: running.id, existing: true };
      }
      if (replace !== running.id) return { ok: false as const, reason: "conflict" as const };
      tx.update(focuses(uid).doc(running.id), { status: "set-aside", endedAt: nowIso, pauses: closePauses(running.pauses, nowIso), revision: running.revision + 1 });
    }
    const ref = focuses(uid).doc();
    const focus: Omit<Focus, "id"> = {
      engine: DEVELOPMENT_ENGINE_VERSION,
      status: "active",
      rule: proposal.rule,
      scope: proposal.scope,
      source: proposal.source,
      createdAt: nowIso,
      activatedAt: nowIso,
      endedAt: null,
      pauses: [],
      baseline: proposal.baseline,
      evaluation: null,
      reviewDismissedAt: null,
      revision: 0,
    };
    tx.set(ref, focus);
    tx.set(currentDoc(uid), { focusId: ref.id, updatedAt: nowIso });
    note("focus started");
    return { ok: true as const, focusId: ref.id, existing: false };
  });
}

const closePauses = (pauses: Focus["pauses"], at: string) => pauses.map((p) => (p.to === null ? { ...p, to: at } : p));

export type LifecycleAction = "pause" | "resume" | "complete" | "set-aside" | "keep-going" | "reset-baseline";

/**
 * One lifecycle change to the trader's current focus, against the revision they were looking at.
 * Every one is the trader's explicit choice; nothing here is ever called by an evaluation.
 */
export async function changeFocus(uid: string, focusId: string, expectedRevision: number, action: LifecycleAction, owned: readonly TradingAccount[], now: Date = new Date()): Promise<Focus> {
  if (!isSafeFocusId(focusId)) throw new FocusChangedError();
  const nowIso = now.toISOString();

  /* A new starting point is computed outside the transaction (it reads trades), then written only if nothing moved. */
  let baseline: Focus["baseline"] | null = null;
  if (action === "reset-baseline") {
    const focus = await getFocus(uid, focusId);
    if (!focus || focus.revision !== expectedRevision) throw new FocusChangedError();
    const accounts = owned.filter((a) => focus.scope.accountIds.includes(a.id));
    const { trades, windowStart } = await readScopeTrades(uid, accounts, null);
    const found = situationsFor(focus.rule, { trades, accounts: new Map(accounts.map((a) => [a.id, devAccount(a)])), now });
    baseline = { ...computeBaseline(reliable(found.situations, windowStart), focus.activatedAt, nowIso, new Set(focus.baseline.excluded)), resetAt: nowIso };
  }

  return db().runTransaction(async (tx) => {
    const ref = focuses(uid).doc(focusId);
    const pointer = await tx.get(currentDoc(uid));
    const focus = readFocus(focusId, (await tx.get(ref)).data());
    if (!focus || pointer.get("focusId") !== focusId || focus.revision !== expectedRevision) throw new FocusChangedError();
    const running = focus.status === "active" || focus.status === "paused";
    if (!running) throw new FocusChangedError();
    let update: Partial<Focus>;
    switch (action) {
      case "pause":
        if (focus.status !== "active") throw new FocusChangedError();
        update = { status: "paused", pauses: [...focus.pauses, { from: nowIso, to: null }].slice(-DIRECTIVE.pausesKept) };
        break;
      case "resume":
        if (focus.status !== "paused") throw new FocusChangedError();
        update = { status: "active", pauses: closePauses(focus.pauses, nowIso) };
        break;
      case "complete":
      case "set-aside":
        update = { status: action === "complete" ? "completed" : "set-aside", endedAt: nowIso, pauses: closePauses(focus.pauses, nowIso) };
        break;
      case "keep-going":
        update = { reviewDismissedAt: focus.evaluation?.tracked.situations ?? 0 };
        break;
      case "reset-baseline":
        update = { baseline: baseline!, reviewDismissedAt: null };
        break;
    }
    const next = { ...focus, ...update, revision: focus.revision + 1 };
    tx.update(ref, { ...update, revision: next.revision });
    if (action === "complete" || action === "set-aside") tx.set(currentDoc(uid), { focusId: FieldValue.delete(), updatedAt: nowIso }, { merge: true });
    note(`focus ${action}`);
    return next;
  });
}

/** One of the trader's own focuses by id, current or past (for Coach, and the page's links). */
export async function focusById(uid: string, id: string): Promise<Focus | null> {
  return getFocus(uid, id);
}
