import { readFinancialGroupInvalidation, commitFinancialGroupInvalidation } from "@/lib/firestore/import-financial-groups";
import { validateHistoricalFinancialEvidence,validateSourceFinancialMetrics } from "@/lib/trading/import/financial-plan";
import "server-only";
import { coverageFromCounts, unavailableCoverage } from "@/lib/trading/financial-coverage";
import { isTradeFinancialKnowledge, financialNumber, type FinancialGroupDescriptor } from "@/lib/trading/financial-knowledge";
import { randomUUID } from "node:crypto";

import { AggregateField } from "firebase-admin/firestore";

import { getAdminDb } from "@/lib/firestore/admin";
import { getAccount } from "@/lib/firestore/accounts";
import {
  MalformedSetupError,
  assertSetupRevisionMatches,
  freezeSetupRevision,
  getSetupInTransaction,
  getSetupRevisionInTransaction,
  isSafeId as isSafeSetupId,
  touchSetupForTrade,
} from "@/lib/firestore/setups";
import { setupSuitsTrade, type Setup, type SetupRevision } from "@/lib/trading/playbook";
import { deleteReviewInTransaction } from "@/lib/firestore/reviews";
import { commitDays, readDays } from "@/lib/firestore/account-days";
import { dayDeltas, mergeDayDeltas, type DayDelta, type DayContribution } from "@/lib/trading/account-days";
import {
  NO_TRADES,
  UNAVAILABLE_TOTALS,
  type AccountTotalsResult,
} from "@/lib/trading/performance";
import { isCurrency } from "@/lib/trading/money";
import { MARKET_SPECS, MARKETS, isMarket, type Market } from "@/lib/trading/markets";
import { compareDecimal, parseDecimal } from "@/lib/trading/decimal";
import { isInstrument, validateInstrument, type Instrument } from "@/lib/trading/instruments";
import { executionFingerprints, isExactInstant, type FinancialExecution } from "@/lib/trading/executions";
import { computeTradingDay, isTradingDay } from "@/lib/trading/trading-day";
import {
  EMPTY_JOURNAL,
  buildTrade,
  buildFinancialTrade,
  buildTradeForEdit,
  isTradeDisplaySymbol,
  isFinancialTradeInput,
  type ImportTradeInput,
  preserveFinancialBasis,
  describeTradeFailure,
  type Trade,
  type LegacyTrade,
  type FinancialTrade,
  type TradeInput,
  type TradeUpdateInput,
  rebuildFinancialTradeForEdit,
  validateEditedEnrichedTrade,
  type TradeSetupLink,
  type TradeGrouping,
  type TradeJournal,
  type TradeSource,
} from "@/lib/trading/trades";
import { executionIdentityBasis } from "@/lib/trading/executions";
import type { CapitalKind } from "@/lib/trading/accounts";
import { deriveFinancialTrade, deriveTrade, type Direction, type PnlMethod, type TradeStatus } from "@/lib/trading/trade-derivation";
import { tradeIdForCreateRequest } from "@/lib/trading/trade-request";

/**
 * Trade storage.
 *
 * Flat under the owner: users/{uid}/trades/{tradeId}, with the account named by a
 * field. Every function takes the uid first and builds its path from it, so there is no
 * query here — correct or buggy — that can read across traders. The uid is never
 * accepted from a request; callers take it from the verified session cookie.
 *
 * Creation and updates resolve the owned account and delegate derivation to lib/trading.
 * No repository mutation accepts a patch of derived or classification fields.
 */
function tradesCollection(uid: string) {
  return getAdminDb().collection("users").doc(uid).collection("trades");
}

/**
 * Rebuilds a typed trade from an untyped document.
 *
 * Nothing here has a default that carries financial meaning. An earlier version of this
 * file fell back to "long", to "evaluation", to "USD", to "0" — and every one of those
 * is a lie a reader cannot detect. A short trade rendered as long shows the wrong sign
 * on its P&L. A funded trade rendered as evaluation moves real money into the segment
 * that is explicitly not earnings. A quantity of "0" makes a position vanish.
 *
 * Malformed documents fail the read explicitly. Returning null or skipping a record
 * would make corrupt financial data indistinguishable from absent history.
 *
 * Genuinely optional fields stay optional: a trade that is still open has no closedAt,
 * an unimported trade has no importId, and an empty journal is an empty journal.
 */
export class MalformedTradeError extends Error {}

const CAPITAL_KINDS = ["cash", "funded", "evaluation"] as const;
const DIRECTIONS = ["long", "short"] as const;
const STATUSES = ["open", "closed"] as const;
const SOURCES = ["manual", "import"] as const;
/*
 * Both, now that both can be written. It held only "derived" while that was the only
 * value buildTrade produced — and a whitelist narrower than what the writer can emit is
 * a document that saves and then refuses to open.
 */
const PNL_SOURCES = ["derived", "reported"] as const;
const PNL_METHODS = ["weighted-average"] as const;
const GROUPING_STRATEGIES = ["manual", "flat-to-flat"] as const;

const CURSOR_ID = /^(?!\.\.?$)(?!__.*__$)[^/]{1,1500}$/u;

function bad(field: string): never {
  throw new MalformedTradeError(`invalid or missing field: ${field}`);
}

/** A required string that must be present and non-empty. */
function reqText(value: unknown, field: string): string {
  if (typeof value !== "string" || value.trim() === "") bad(field);
  return value;
}

function reqEnum<T extends readonly string[]>(
  value: unknown,
  allowed: T,
  field: string,
): T[number] {
  if (typeof value !== "string" || !(allowed as readonly string[]).includes(value)) {
    bad(field);
  }
  return value as T[number];
}

/** Money and counts. Absent is only acceptable where the caller says so. */
function reqInt(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value)) bad(field);
  return value;
}

function optIntOrNull(value: unknown, field: string): number | null {
  if (value === undefined || value === null) return null;
  return reqInt(value, field);
}

/** A canonical decimal string. Never coerced, never defaulted. */
function reqDecimal(value: unknown, field: string): string {
  if (typeof value !== "string" || parseDecimal(value) === null) bad(field);
  return value;
}

function optDecimalOrNull(value: unknown, field: string): string | null {
  if (value === undefined || value === null) return null;
  return reqDecimal(value, field);
}

function reqInstant(value: unknown, field: string): string {
  if (!isExactInstant(value)) bad(field);
  return value;
}

function optInstantOrNull(value: unknown, field: string): string | null {
  if (value === undefined || value === null) return null;
  return reqInstant(value, field);
}

function reqTradingDay(value: unknown, field: string): string {
  if (!isTradingDay(value)) bad(field);
  return value;
}

function toExecution(raw: unknown, index: number, nullableFees = false): FinancialExecution {
  if (typeof raw !== "object" || raw === null) bad(`executions[${index}]`);
  const data = raw as Record<string, unknown>;

  return {
    sequence: reqInt(data.sequence, `executions[${index}].sequence`),
    side: reqEnum(data.side, ["buy", "sell"] as const, `executions[${index}].side`),
    quantity: reqDecimal(data.quantity, `executions[${index}].quantity`),
    price: reqDecimal(data.price, `executions[${index}].price`),
    at: reqInstant(data.at, `executions[${index}].at`),
    feeMinor: nullableFees && data.feeMinor === null ? null : reqInt(data.feeMinor, `executions[${index}].feeMinor`),
    externalId: typeof data.externalId === "string" ? data.externalId : null,
    fingerprint: reqText(data.fingerprint, `executions[${index}].fingerprint`),
  };
}

function sameDecimal(actual: string, expected: string, field: string): void {
  const a = parseDecimal(actual);
  const b = parseDecimal(expected);
  if (a === null || b === null || compareDecimal(a, b) !== 0) bad(field);
}

function sameNullableDecimal(
  actual: string | null,
  expected: string | null,
  field: string,
): void {
  if (actual === null || expected === null) {
    if (actual !== expected) bad(field);
    return;
  }
  sameDecimal(actual, expected, field);
}

/** Recompute every execution-derived field and reject any persisted disagreement. */
function reconcileDerivedFields(trade: Trade): void {
  const derived = trade.financial ? deriveFinancialTrade(trade.executions, {
    market: trade.market, instrument: trade.instrument, currency: trade.currency, pnlMethod: trade.pnlMethod,
  }) : deriveTrade(trade.executions, {
    market: trade.market,
    instrument: trade.instrument,
    currency: trade.currency,
    pnlMethod: trade.pnlMethod,
  });
  if (!derived.ok) bad(`executions.${derived.reason}`);

  const expected = derived.trade;
  if (trade.direction !== expected.direction) bad("direction");
  if (trade.status !== expected.status) bad("status");
  if (trade.openedAt !== expected.openedAt) bad("openedAt");
  if (trade.closedAt !== expected.closedAt) bad("closedAt");
  if (trade.grossPnlMinor !== expected.grossPnlMinor) bad("grossPnlMinor");
  if (trade.commissionMinor !== (trade.financial?financialNumber(trade.financial.commission):expected.commissionMinor)) bad("commissionMinor");
  if (trade.pnlMethod !== expected.pnlMethod) bad("pnlMethod");
  if (trade.quantityUnit !== MARKET_SPECS[trade.market].quantityUnit) bad("quantityUnit");

  sameDecimal(trade.quantity, expected.quantity, "quantity");
  sameDecimal(trade.remainingQuantity, expected.remainingQuantity, "remainingQuantity");
  sameDecimal(trade.avgEntry, expected.avgEntry, "avgEntry");
  sameNullableDecimal(trade.avgExit, expected.avgExit, "avgExit");

  if (trade.financial) {
    const f=trade.financial;
    if(f.version===3&&f.basisState!=="source-valid"&&!validateEditedEnrichedTrade(trade))bad("financial.explicit-edit");
    if (f.currency!==trade.currency || financialNumber(f.computedGross)!==trade.grossPnlMinor || financialNumber(f.otherFees)!==trade.otherFeesMinor || financialNumber(f.totalCost)!==trade.feesTotalMinor || financialNumber(f.effectiveNet)!==trade.netPnlMinor || financialNumber(f.reportedNet)!==trade.reportedNetPnlMinor) bad("financial.aliases");
    if (trade.feesTotalMinor===null || trade.netPnlMinor===null&&f.basisState==="invalidated") {
      if (trade.pnlAdjustmentMinor!==null || trade.pnlBoundMinor!==null || trade.pnlSource!==(trade.netPnlMinor===null?"unavailable":"reported-independent") || trade.netPnlMinor!==null && (trade.netPnlMinor!==trade.reportedNetPnlMinor || f.effectiveNet.state!=="known" || f.effectiveNet.basis!=="source-reported")) bad("financial.effectiveNet");
    } else {
      if (trade.pnlAdjustmentMinor===null || trade.netPnlMinor!==trade.grossPnlMinor-trade.feesTotalMinor+trade.pnlAdjustmentMinor || !["derived","reported"].includes(trade.pnlSource)) bad("financial.reconciliation");
      if(trade.pnlSource==="reported" && (trade.reportedNetPnlMinor!==trade.netPnlMinor || trade.pnlBoundMinor===null || Math.abs(trade.pnlAdjustmentMinor)>trade.pnlBoundMinor))bad("financial.reconciliation");
    }
    const prints=executionFingerprints(trade.accountId,trade.symbol,trade.executions);
    if(trade.executions.some((e,i)=>e.fingerprint!==prints[i]))bad("executions.fingerprint");
    return;
  }
  const feesTotalMinor = trade.commissionMinor + trade.otherFeesMinor;
  if (!Number.isSafeInteger(feesTotalMinor) || trade.feesTotalMinor !== feesTotalMinor) {
    bad("feesTotalMinor");
  }
  /*
   * The identity, with the one honest exception.
   *
   * Every figure above still has to be exactly what the fills produce. What may differ is
   * the net, and only by a named adjustment that the trade carries with it — so the sum
   * still closes, and a reader can see both what the executions said and what was
   * actually realised without either being hidden inside the other.
   */
  const netPnlMinor = trade.grossPnlMinor - feesTotalMinor + trade.pnlAdjustmentMinor;
  if (!Number.isSafeInteger(netPnlMinor) || trade.netPnlMinor !== netPnlMinor) {
    bad("netPnlMinor");
  }

  if (trade.pnlSource === "derived" && trade.pnlAdjustmentMinor !== 0) {
    bad("pnlAdjustmentMinor");
  }
  if (trade.pnlSource === "reported") {
    /*
     * An adopted figure has to still be the figure that was adopted, and still inside the
     * bound that admitted it. Checked here rather than trusted, because the adapter, the
     * file and the capabilities that produced this decision are all long gone by now.
     */
    if (trade.reportedNetPnlMinor === null) bad("reportedNetPnlMinor");
    if (trade.netPnlMinor !== trade.reportedNetPnlMinor) bad("netPnlMinor");
    if (trade.pnlBoundMinor === null || trade.pnlBoundMinor < 0) bad("pnlBoundMinor");
    if (Math.abs(trade.pnlAdjustmentMinor) > trade.pnlBoundMinor) bad("pnlAdjustmentMinor");
  }

  /*
   * Fingerprinted as a set, exactly as buildTrade wrote them.
   *
   * One at a time was wrong and dangerously so: a trade holding two fills identical in
   * every published field has an occurrence number on the second, and recomputing them
   * individually produced the unnumbered form for both. The trade wrote cleanly and then
   * could not be read back — a document that only fails on the way out, which is the worst
   * shape a bug of this kind can take.
   */
  const fingerprints = executionFingerprints(trade.accountId, trade.symbol, trade.executions);
  trade.executions.forEach((execution, index) => {
    if (execution.fingerprint !== fingerprints[index]) bad("executions.fingerprint");
  });
}

export function decodeStoredTrade(id: string, data: FirebaseFirestore.DocumentData): Trade {
  const market = data.market;
  if (!isMarket(market)) bad("market");

  if (!Array.isArray(data.executions) || data.executions.length === 0) {
    bad("executions");
  }
  const financial=data.financial;
  if (financial!==undefined && (!isTradeFinancialKnowledge(financial) || financial.version===2&&!validateSourceFinancialMetrics(financial) || financial.sourceEvidence!==null&&!validateHistoricalFinancialEvidence(financial.sourceEvidence) || financial.originalSourceEvidence!==null&&!validateHistoricalFinancialEvidence(financial.originalSourceEvidence))) bad("financial");
  const executions = data.executions.map((value:unknown,index:number)=>toExecution(value,index,financial!==undefined));
  const financialInt=(value:unknown,field:string)=>financial!==undefined&&value===null?null:reqInt(value,field);

  if (!isInstrument(data.instrument)) bad("instrument");
  const instrument = data.instrument as Instrument;
  if (instrument.market !== market) bad("instrument.market");
  if (validateInstrument(instrument).length > 0) bad("instrument");

  const currency = reqText(data.currency, "currency");
  if (!isCurrency(currency) || currency !== currency.toUpperCase()) bad("currency");

  const grouping = data.grouping;
  if (typeof grouping !== "object" || grouping === null) bad("grouping");

  const journal: TradeJournal = {
    ...EMPTY_JOURNAL,
    ...(typeof data.journal === "object" && data.journal !== null ? data.journal : {}),
  };

  const status = reqEnum(data.status, STATUSES, "status");
  const closedAt = optInstantOrNull(data.closedAt, "closedAt");
  const direction = reqEnum(data.direction, DIRECTIONS, "direction");
  const avgExit = optDecimalOrNull(data.avgExit, "avgExit");

  const decoded = {
    id,
    revision: reqInt(data.revision, "revision"),
    accountId: reqText(data.accountId, "accountId"),
    capitalKind: reqEnum(data.capitalKind, CAPITAL_KINDS, "capitalKind") as CapitalKind,
    currency,

    market,
    symbol: reqText(data.symbol, "symbol"),
    instrument,

    direction: direction as Direction,
    status: status as TradeStatus,
    quantity: reqDecimal(data.quantity, "quantity"),
    quantityUnit: reqText(data.quantityUnit, "quantityUnit"),
    remainingQuantity: reqDecimal(data.remainingQuantity, "remainingQuantity"),
    avgEntry: reqDecimal(data.avgEntry, "avgEntry"),
    avgExit,
    openedAt: reqInstant(data.openedAt, "openedAt"),
    closedAt,

    tradingDay: reqTradingDay(data.tradingDay, "tradingDay"),
    openTradingDay: reqTradingDay(data.openTradingDay, "openTradingDay"),

    grossPnlMinor: reqInt(data.grossPnlMinor, "grossPnlMinor"),
    commissionMinor: financialInt(data.commissionMinor, "commissionMinor"),
    otherFeesMinor: financialInt(data.otherFeesMinor, "otherFeesMinor"),
    feesTotalMinor: financialInt(data.feesTotalMinor, "feesTotalMinor"),
    netPnlMinor: financialInt(data.netPnlMinor, "netPnlMinor"),
    reportedNetPnlMinor: optIntOrNull(data.reportedNetPnlMinor, "reportedNetPnlMinor"),
    pnlSource: reqEnum(data.pnlSource, financial!==undefined ? [...PNL_SOURCES,"reported-independent","unavailable"] as const : PNL_SOURCES, "pnlSource"),
    /*
     * Absent on every trade written before provenance existed, which is all of them.
     * Read as "no adjustment, derived", because that is exactly what those trades are —
     * not a default standing in for a missing answer, but the answer itself. Nothing has
     * to be migrated for this to be true.
     */
    pnlAdjustmentMinor: data.pnlAdjustmentMinor === undefined
      ? 0
      : financialInt(data.pnlAdjustmentMinor, "pnlAdjustmentMinor"),
    pnlBoundMinor: optIntOrNull(data.pnlBoundMinor, "pnlBoundMinor"),
    pnlMethod: reqEnum(data.pnlMethod, PNL_METHODS, "pnlMethod") as PnlMethod,

    executions,
    journal,

    source: reqEnum(data.source, SOURCES, "source") as TradeSource,
    importId: typeof data.importId === "string" ? data.importId : null,
    setup: toSetupLink(data.setup),
    grouping: {
      strategy: reqEnum(
        (grouping as Record<string, unknown>).strategy,
        GROUPING_STRATEGIES,
        "grouping.strategy",
      ),
      version: reqInt((grouping as Record<string, unknown>).version, "grouping.version"),
    } as TradeGrouping,

    createdAt: reqInstant(data.createdAt, "createdAt"),
    updatedAt: reqInstant(data.updatedAt, "updatedAt"),
  };

  const trade:Trade = financial!==undefined ? {...decoded,financial} as FinancialTrade : decoded as LegacyTrade;
  if (!isTradeDisplaySymbol(trade.symbol) || trade.symbol !== trade.symbol.toUpperCase()) bad("symbol");
  if (trade.setup && !isSafeSetupId(trade.setup.setupId)) bad("setup.setupId");
  if (trade.revision < 1) bad("revision");
  if (trade.grouping.version < 1) bad("grouping.version");
  reconcileDerivedFields(trade);
  return trade;
}

/**
 * A stored setup link, or none.
 *
 * Absent is the normal reading for every trade written before the playbook existed, so
 * it is not a malformation. Present but incomplete is: a link naming a setup without the
 * revision it was taken at is precisely the inconsistent state this relationship must
 * never be in, and silently reading it as "no setup" would hide that it happened.
 */
function toSetupLink(value: unknown): TradeSetupLink | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "object") bad("setup");

  const link = value as Record<string, unknown>;
  const revision = reqInt(link.revision, "setup.revision");
  if (revision < 1) bad("setup.revision");

  return {
    setupId: reqText(link.setupId, "setup.setupId"),
    revision,
    associatedAt: reqInstant(link.associatedAt, "setup.associatedAt"),
  };
}

async function validateAgainstOwnedAccount(
  uid: string,
  trade: Trade,
  cache?: Map<string, ReturnType<typeof getAccount>>,
  transaction?: FirebaseFirestore.Transaction,
): Promise<void> {
  let accountPromise = cache?.get(trade.accountId);
  if (!accountPromise) {
    accountPromise = getAccount(uid, trade.accountId, transaction);
    cache?.set(trade.accountId, accountPromise);
  }
  const account = await accountPromise;
  if (!account) bad("accountId");
  if (trade.capitalKind !== account.capitalKind) bad("capitalKind");
  if (trade.currency !== account.currency) bad("currency");
  if (!account.markets.includes(trade.market)) bad("market");

  const openTradingDay = computeTradingDay(
    trade.openedAt,
    account.timezone,
    account.dayBoundaryMinutes,
  );
  const tradingDay = trade.status === "closed" && trade.closedAt
    ? computeTradingDay(trade.closedAt, account.timezone, account.dayBoundaryMinutes)
    : openTradingDay;
  if (trade.openTradingDay !== openTradingDay) bad("openTradingDay");
  if (trade.tradingDay !== tradingDay) bad("tradingDay");
}

async function buildOwnedTrade(
  uid: string,
  input: TradeInput,
  transaction: FirebaseFirestore.Transaction,
  cache?: Map<string, ReturnType<typeof getAccount>>,
  editing = false,
): Promise<Omit<Trade, "id" | "setup">> {
  let accountPromise = cache?.get(input.accountId);
  if (!accountPromise) {
    accountPromise = getAccount(uid, input.accountId, transaction);
    cache?.set(input.accountId, accountPromise);
  }
  const account = await accountPromise;
  if (!account) throw new Error("The account is missing or invalid; trade was not saved.");
  if (account.status !== "active") throw new Error("Account is archived; trade was not saved.");
  const result = editing ? buildTradeForEdit(input, account) : buildTrade(input, account);
  if (!result.ok) throw new Error(describeTradeFailure(result));
  return result.trade;
}

/**
 * Refused because of the setup, not because of the trade.
 *
 * Separate from MalformedTradeError so the action layer can put it on the Setup field
 * rather than reporting a sound trade as a corrupt record.
 */
export class TradeSetupError extends Error {}

/**
 * What a trade contributes to a day's rollup.
 *
 * One function, used by all three write paths, so a create, an edit and a delete cannot
 * disagree about which day a trade belongs to or what it was worth. The day is the
 * trade's own tradingDay — derived in the account's timezone and boundary, and already
 * reconciled on every read — so nothing here decides it a second time.
 */
function contributionOf(
  trade: { accountId: string; tradingDay: string; netPnlMinor: number|null; financial?:unknown },
): DayContribution {
  return {
    accountId: trade.accountId,
    tradingDay: trade.tradingDay,
    netPnlMinor: trade.netPnlMinor,
    ...(trade.financial ? {financialVersion:2 as const} : {}),
  };
}

/**
 * The setup half of a trade write, in two halves of its own.
 *
 * Firestore requires every read in a transaction to precede every write, and freezing a
 * revision is a write. So resolving a link is split: this reads, commitSetupLink writes.
 * Callers do all of their reading — this one and the account — before either writes.
 *
 * ─── What "keep" is for ────────────────────────────────────────────────────────────
 *
 * An edit that does not change the setup must not change the revision it recorded. A
 * trade taken in January against revision 3 stays against revision 3 when its fees are
 * corrected in March, or the playbook would appear to have been rewritten backwards —
 * which is the single thing this whole relationship exists to prevent.
 */
type SetupResolution =
  | { kind: "none" }
  | { kind: "keep"; link: TradeSetupLink }
  | { kind: "fresh"; setup: Setup; revisionExists: boolean };

async function readSetupForLink(
  transaction: FirebaseFirestore.Transaction,
  uid: string,
  requested: string | null | undefined,
  existing: TradeSetupLink | null,
  trade: Pick<Trade, "market" | "direction">,
): Promise<SetupResolution> {
  const wanted = typeof requested === "string" && requested !== "" ? requested : null;
  if (wanted === null) return { kind: "none" };

  if (!isSafeSetupId(wanted)) throw new TradeSetupError("That setup could not be found.");

  /*
   * Read beneath this uid. A setup id belonging to somebody else is not rejected by a
   * check that could be forgotten — it is simply not at this path, so it does not exist.
   */
  let setup: Setup | null;
  try {
    setup = await getSetupInTransaction(transaction, uid, wanted);
  } catch (error) {
    if (error instanceof MalformedSetupError) {
      throw new TradeSetupError("That setup's record is unreadable, so it was not used.");
    }
    throw error;
  }
  if (!setup) throw new TradeSetupError("That setup could not be found.");

  if (existing && existing.setupId === wanted) {
    let revision: SetupRevision | null;
    try {
      revision = await getSetupRevisionInTransaction(
        transaction,
        uid,
        existing.setupId,
        existing.revision,
      );
    } catch (error) {
      if (error instanceof MalformedSetupError) {
        throw new TradeSetupError(
          "That setup's historical revision is unreadable, so the trade was not changed.",
        );
      }
      throw error;
    }
    if (!revision) {
      throw new TradeSetupError(
        "That setup's historical revision is missing, so the trade was not changed.",
      );
    }
    if (!setupSuitsTrade(revision, trade)) {
      throw new TradeSetupError(
        "That setup does not match this trade's market and direction. Choose another setup or no setup.",
      );
    }
    return { kind: "keep", link: existing };
  }

  /*
   * A new association has to be to a setup the trader still trades. An existing one is
   * kept above regardless of status, so archiving never rewrites history — it only stops
   * the setup being chosen again.
   */
  if (setup.status !== "active") {
    throw new TradeSetupError("That setup is archived, so it cannot be assigned to a trade.");
  }

  if (!setupSuitsTrade(setup, trade)) {
    throw new TradeSetupError(
      "That setup does not match this trade's market and direction. Choose another setup or no setup.",
    );
  }

  let revision: SetupRevision | null;
  try {
    revision = await getSetupRevisionInTransaction(
      transaction,
      uid,
      setup.id,
      setup.revision,
    );
    if (revision) assertSetupRevisionMatches(setup, revision);
  } catch (error) {
    if (error instanceof MalformedSetupError) {
      throw new TradeSetupError(
        "That setup's historical revision is unreadable, so it was not used.",
      );
    }
    throw error;
  }

  return { kind: "fresh", setup, revisionExists: revision !== null };
}

/** The write half. Freezes the definition beside the link that names it, atomically. */
function commitSetupLink(
  transaction: FirebaseFirestore.Transaction,
  uid: string,
  resolved: SetupResolution,
  now: string,
): TradeSetupLink | null {
  if (resolved.kind === "none") return null;
  if (resolved.kind === "keep") return resolved.link;

  if (!resolved.revisionExists) {
    freezeSetupRevision(transaction, uid, resolved.setup, now);
  }
  touchSetupForTrade(transaction, uid, resolved.setup.id);
  return {
    setupId: resolved.setup.id,
    revision: resolved.setup.revision,
    associatedAt: now,
  };
}

/** Internal server-only transaction extension for durable import accounting. */
export interface ImportWriteHooks {
  mutationToken: string;
  financialGroup?: FinancialGroupDescriptor;
  prepare(transaction: FirebaseFirestore.Transaction, existing: Trade | null): Promise<{ skip: boolean; deltas?:DayDelta[]; commit(): void }>;
}
export function decodeTradeForImportIndex(id:string,data:FirebaseFirestore.DocumentData):Trade;
export function decodeTradeForImportIndex(id:string,data:FirebaseFirestore.DocumentData,context:{uid:string;transaction:FirebaseFirestore.Transaction}):Promise<Trade>;
export function decodeTradeForImportIndex(id:string,data:FirebaseFirestore.DocumentData,context?:{uid:string;transaction:FirebaseFirestore.Transaction}):Trade|Promise<Trade>{
 const trade=decodeStoredTrade(id,data);
 if(context)return verifyEnrichedTrades(context.uid,[trade],context.transaction).then(()=>trade);
 if(trade.financial?.version===3)bad("financial.receipt-join-required");
 return trade;
}
export async function createTrade(
  uid: string,
  input: ImportTradeInput,
  requestId?: string,
  /**
   * An id the caller has already derived, for a write that must be idempotent on its
   * own content rather than on a request.
   *
   * An import uses this: its id is a hash of the trade's own fingerprinted fills, so the
   * same file read twice addresses the same document and the second write finds it
   * already there. Mutually exclusive with `requestId` — a trade has one identity, and
   * two ways of deciding it would eventually disagree.
   */
  documentId?: string,
  importHooks?: ImportWriteHooks,
): Promise<string> {
  if (requestId !== undefined && documentId !== undefined) {
    throw new Error("A trade cannot be identified by both a request and an explicit id.");
  }
  if(isFinancialTradeInput(input)&&!importHooks)throw new Error("Financial authority requires the validated importer transaction.");
  if (importHooks && !documentId) throw new Error("Import accounting requires a deterministic trade identity.");

  const ref = requestId !== undefined
    ? tradesCollection(uid).doc(tradeIdForCreateRequest(requestId))
    : documentId !== undefined
      ? tradesCollection(uid).doc(documentId)
      : tradesCollection(uid).doc();
  await getAdminDb().runTransaction(async (transaction) => {
    let importWrite: Awaited<ReturnType<ImportWriteHooks["prepare"]>> | undefined;
    /*
     * A manual save carries the same request id across retries and hard reloads. Read
     * its deterministic document before any other transaction read: if a prior request
     * committed but its response was lost, the retry confirms that document and does
     * not create another Trade. Concurrent requests for the same save are serialized by
     * Firestore's read/write conflict retry.
     *
     * A caller-supplied id is read for the same reason and with the same effect: an
     * import that is re-run finds its own earlier work rather than duplicating it.
     */
    if (requestId !== undefined || documentId !== undefined) {
      const existing = await transaction.get(ref);
      if (importHooks) {
        const current=existing.exists?decodeStoredTrade(existing.id,existing.data()??{}):null;
        if(current)await verifyEnrichedTrades(uid,[current],transaction);
        importWrite = await importHooks.prepare(transaction,current);
        if (importWrite.skip) { importWrite.commit(); return; }
      }
      if (existing.exists) {
        decodeStoredTrade(existing.id, existing.data() ?? {});
        return;
      }
    }

    /*
     * Both reads before either write, which is what Firestore requires and what keeps
     * the trade and its frozen revision in one commit: there is no ordering here that
     * lands a trade naming a revision whose definition was not written beside it.
     */
    let trade:Omit<Trade,"id"|"setup">;
    if(isFinancialTradeInput(input)){
      const account=await getAccount(uid,input.accountId,transaction);
      if(!account||account.status!=="active")throw new Error("The active destination account is unavailable.");
      const built=buildFinancialTrade(input,account,new Date(),importHooks?.financialGroup);
      if(!built.ok)throw new Error(describeTradeFailure(built));trade=built.trade;
    }else trade=await buildOwnedTrade(uid,input,transaction);
    const resolvedSetup = await readSetupForLink(
      transaction,
      uid,
      input.setupId,
      null,
      trade,
    );

    // The day this trade lands on, read while reads are still allowed.
    const deltas = mergeDayDeltas([...dayDeltas(null, contributionOf(trade)),...(importWrite?.deltas??[])]);
    const days = await readDays(transaction, uid, deltas);

    const setup = commitSetupLink(transaction, uid, resolvedSetup, trade.createdAt);
    transaction.create(ref, { ...trade, setup });
    commitDays(transaction, uid, days, deltas);
    touchTradeAccount(transaction, uid, input.accountId, {
      executionIdentity: true,
      financialRollup: true,
      token: importHooks?.mutationToken,
    });
    importWrite?.commit();
  });
  return ref.id;
}

/** Finds a completed retry before form validation reaches a changed Account. */
export async function getTradeForCreateRequest(
  uid: string,
  requestId: string,
): Promise<Trade | null> {
  return getTrade(uid, tradeIdForCreateRequest(requestId));
}

/**
 * Two independent Account fences share one write without sharing meaning:
 *
 * - tradeMutationToken invalidates execution-claim coverage and coordinates Account
 *   usage checks. It changes only when the set or canonical identity of executions can
 *   have changed.
 * - tradeFinancialMutationToken protects a full account-day rebuild. It changes when a
 *   Trade's account/day/net contribution can have changed.
 *
 * A create/delete belongs to both classes. An edit can belong to either, both or neither.
 */
function touchTradeAccount(
  transaction: FirebaseFirestore.Transaction,
  uid: string,
  accountId: string,
  mutation: {
    executionIdentity: boolean;
    financialRollup: boolean;
    token?: string;
  },
): void {
  const token = mutation.token ?? randomUUID();
  const fields: Record<string, string> = {};
  if (mutation.executionIdentity) fields.tradeMutationToken = token;
  if (mutation.financialRollup) fields.tradeFinancialMutationToken = token;
  if (Object.keys(fields).length === 0) return;
  transaction.update(
    getAdminDb().collection("users").doc(uid).collection("accounts").doc(accountId),
    fields,
  );
}

export class TradeConflictError extends Error {}

/** Verified parent read for independent child transactions, preserving all financial proofs. */
export async function verifyTradeParentInTransaction(uid: string, tradeId: string, transaction: FirebaseFirestore.Transaction): Promise<Trade | null> {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(tradeId)) return null;
  const doc = await transaction.get(tradesCollection(uid).doc(tradeId));
  if (!doc.exists) return null;
  const trade = decodeStoredTrade(doc.id, doc.data() ?? {});
  await validateAgainstOwnedAccount(uid, trade, undefined, transaction);
  await verifyEnrichedTrades(uid, [trade], transaction);
  return trade;
}

export async function getTrade(uid: string, tradeId: string): Promise<Trade | null> {
  const doc = await tradesCollection(uid).doc(tradeId).get();
  if (!doc.exists) return null;

  try {
    const trade = decodeStoredTrade(doc.id, doc.data() ?? {});
    await validateAgainstOwnedAccount(uid, trade);
    await verifyEnrichedTrades(uid,[trade]);
    return trade;
  } catch (error) {
    if (!(error instanceof MalformedTradeError)) throw error;
    // Document id and field name only — never a value, never the uid.
    console.error(`[trades] malformed document ${doc.id}: ${error.message}`);
    throw error;
  }
}

/**
 * Resolves stored Trade references for display without turning a missing or unreadable
 * target into a page failure.
 *
 * Calendar Notes keep ids rather than copied symbols or money. A Trade can later move to
 * another month or be deleted, so the month query is not enough to render those links.
 * Firestore getAll batches the direct document reads; each surviving document is still
 * parsed as a canonical Trade and checked against an Account beneath this uid. Missing,
 * orphaned and malformed records remain unresolved for the caller to label unavailable.
 */
export async function resolveTradeReferences(
  uid: string,
  tradeIds: readonly string[],
  accountId: string,
): Promise<Trade[]> {
  if (!CURSOR_ID.test(accountId)) {
    throw new MalformedTradeError("invalid account reference");
  }
  const ids = [...new Set(tradeIds)];
  if (ids.some((id) => !CURSOR_ID.test(id))) {
    throw new MalformedTradeError("invalid trade reference");
  }
  if (ids.length === 0) return [];

  const db = getAdminDb();
  const docs: FirebaseFirestore.DocumentSnapshot[] = [];
  const BATCH_SIZE = 100;
  for (let offset = 0; offset < ids.length; offset += BATCH_SIZE) {
    const refs = ids
      .slice(offset, offset + BATCH_SIZE)
      .map((id) => tradesCollection(uid).doc(id));
    docs.push(...(await db.getAll(...refs)));
  }

  const trades: Trade[] = [];
  const accounts = new Map<string, ReturnType<typeof getAccount>>();
  for (const doc of docs) {
    if (!doc.exists) continue;
    try {
      const trade = decodeStoredTrade(doc.id, doc.data() ?? {});
      await validateAgainstOwnedAccount(uid, trade, accounts);
      /*
       * A Calendar Note belongs to one account. New writes already enforce this, but a
       * malformed historical document must not make an owned Trade from another account
       * appear in the selected account merely because its id still resolves.
       */
      if (trade.accountId !== accountId) continue;
      trades.push(trade);
    } catch (error) {
      if (!(error instanceof MalformedTradeError)) throw error;
      console.error(`[trades] unresolved referenced document ${doc.id}: ${error.message}`);
    }
  }
  await verifyEnrichedTrades(uid,trades);
  return trades;
}

export interface TradeQuery {
  accountId?: string;
  capitalKind?: CapitalKind;
  market?: Market;
  status?: TradeStatus;
  /**
   * Any of these exact symbols (at most 10): the spellings of one instrument a reader is looking
   * for, as symbols are stored as typed. Read-only filters; nothing here changes what a trade is.
   */
  symbols?: readonly string[];
  /** Trades linked to this playbook setup. */
  setupId?: string;
  /** Inclusive "YYYY-MM-DD" bounds on tradingDay. */
  fromTradingDay?: string;
  toTradingDay?: string;
  limit?: number;
  /** Trade id to resume after. See listTradePage(); listTrades() ignores it. */
  cursor?: string | null;
}

/**
 * Lists trades, newest trading day first.
 *
 * Always rooted at one uid, so the widest possible query is still one trader's own
 * history.
 *
 * ─── Two limits the Trades UI must respect ─────────────────────────────────────────
 *
 * 1. THIS IS NOT A FULL HISTORY. The cap is a safety valve for the engine phase, not
 *    pagination. A trader with more than `limit` trades silently gets a prefix, so no
 *    caller may treat the result as complete — not for a total, not for a count, not
 *    for "do I have any trades in X". Anything that lists real history uses
 *    listTradePage() below, which pages with a cursor; aggregates must come from
 *    count()/rollups rather than from counting this array.
 *
 * 2. Seven equality combinations have no dedicated composite definition. Firestore
 *    can merge equality indexes with an orderBy, so absence of a dedicated definition
 *    does not prove failure. Verify deployed indexes and queries, including date-range
 *    variants, before exposing filters in the UI.
 */
export async function listTrades(uid: string, query: TradeQuery = {}): Promise<Trade[]> {
  const snapshot = await filteredQuery(uid, query)
    .orderBy("tradingDay", "desc")
    .limit(query.limit ?? 200)
    .get();

  return hydrate(uid, snapshot.docs);
}

/** The filters, without an ordering or a bound. Shared by both list functions. */
export function filteredQuery(uid: string, query: TradeQuery): FirebaseFirestore.Query {
  let ref: FirebaseFirestore.Query = tradesCollection(uid);

  if (query.accountId) ref = ref.where("accountId", "==", query.accountId);
  if (query.capitalKind) ref = ref.where("capitalKind", "==", query.capitalKind);
  if (query.market) ref = ref.where("market", "==", query.market);
  if (query.status) ref = ref.where("status", "==", query.status);
  if (query.symbols?.length) ref = ref.where("symbol", "in", query.symbols.slice(0, 10));
  if (query.setupId) ref = ref.where("setup.setupId", "==", query.setupId);
  if (query.fromTradingDay) ref = ref.where("tradingDay", ">=", query.fromTradingDay);
  if (query.toTradingDay) ref = ref.where("tradingDay", "<=", query.toTradingDay);

  return ref;
}

/** A cursor is valid only for the result set it is resuming. */
function matchesQuery(trade: Trade, query: TradeQuery): boolean {
  if (query.accountId !== undefined && trade.accountId !== query.accountId) return false;
  if (query.capitalKind !== undefined && trade.capitalKind !== query.capitalKind) return false;
  if (query.market !== undefined && trade.market !== query.market) return false;
  if (query.status !== undefined && trade.status !== query.status) return false;
  if (query.symbols?.length && !query.symbols.includes(trade.symbol)) return false;
  if (query.setupId !== undefined && trade.setup?.setupId !== query.setupId) return false;
  if (query.fromTradingDay !== undefined && trade.tradingDay < query.fromTradingDay) return false;
  if (query.toTradingDay !== undefined && trade.tradingDay > query.toTradingDay) return false;
  return true;
}

/**
 * Documents to trades, with each one checked against the account it claims.
 *
 * The account cache is what stops this being N reads: a page of fifty trades spread
 * across three accounts reads three accounts, not fifty.
 */
export async function hydrate(
  uid: string,
  docs: readonly FirebaseFirestore.DocumentSnapshot[],
): Promise<Trade[]> {
  const trades: Trade[] = [];
  const accounts = new Map<string, ReturnType<typeof getAccount>>();

  for (const doc of docs) {
    try {
      const trade = decodeStoredTrade(doc.id, doc.data() ?? {});
      await validateAgainstOwnedAccount(uid, trade, accounts);
      trades.push(trade);
    } catch (error) {
      if (!(error instanceof MalformedTradeError)) throw error;
      console.error(`[trades] malformed document ${doc.id}: ${error.message}`);
      throw error;
    }
  }

  await verifyEnrichedTrades(uid,trades);
  return trades;
}

export interface TradePage {
  trades: Trade[];
  /**
   * Hand back as `cursor` to fetch the page after this one. Null when this page is the
   * end of the history — established by reading one document more than was asked for,
   * so "Next" is never offered for a page that turns out to be empty.
   */
  nextCursor: string | null;
  /**
   * The cursor could not be used — because it is malformed, belongs to another result
   * set, or names a trade that no longer exists. This page restarts from the newest
   * trade rather than silently returning nothing.
   */
  cursorMissing: boolean;
}

export const TRADES_PAGE_SIZE = 25;

/**
 * One page of history, and a cursor to the next.
 *
 * This is what the Trades screen reads. listTrades() above still exists for callers
 * that want a bounded slice, but it has a hard cap and no way past it — treating that
 * cap as "all of a trader's history" would quietly stop showing trades at the moment a
 * trader had enough of them to care.
 *
 * The cursor is a document id rather than an encoded field tuple. That costs one extra
 * document read per page and buys correctness: the snapshot carries every field the
 * query orders by, including the implicit __name__ tiebreaker, so two trades closed on
 * the same day cannot straddle a page boundary and be shown twice or skipped. A tuple
 * of ("tradingDay", id) would need an explicit orderBy on __name__ and a matching
 * composite index for every filter combination.
 */
export async function listTradePage(
  uid: string,
  query: TradeQuery & { cursor?: string | null } = {},
): Promise<TradePage> {
  const size = Math.max(1, Math.min(query.limit ?? TRADES_PAGE_SIZE, 200));

  let cursorMissing = false;
  let after: FirebaseFirestore.DocumentSnapshot | null = null;

  if (query.cursor) {
    // Read beneath this uid, so a cursor naming somebody else's trade is simply absent.
    // Reject malformed ids before handing them to the Firestore path builder.
    if (!CURSOR_ID.test(query.cursor)) {
      cursorMissing = true;
    } else {
      const doc = await tradesCollection(uid).doc(query.cursor).get();
      if (doc.exists) {
        try {
          const trade = decodeStoredTrade(doc.id, doc.data() ?? {});
          await validateAgainstOwnedAccount(uid, trade);
          await verifyEnrichedTrades(uid,[trade]);
          if (matchesQuery(trade, query)) after = doc;
          else cursorMissing = true;
        } catch (error) {
          if (!(error instanceof MalformedTradeError)) throw error;
          console.error(`[trades] invalid pagination cursor ${doc.id}: ${error.message}`);
          cursorMissing = true;
        }
      } else cursorMissing = true;
    }
  }

  let ref = filteredQuery(uid, query).orderBy("tradingDay", "desc");
  if (after) ref = ref.startAfter(after);

  // One more than the page, to learn whether there is a page after this one.
  const snapshot = await ref.limit(size + 1).get();

  const docs = snapshot.docs.slice(0, size);
  const trades = await hydrate(uid, docs);

  return {
    trades,
    nextCursor: snapshot.docs.length > size ? docs[docs.length - 1].id : null,
    cursorMissing,
  };
}

/** expectedRevision is the revision returned when the caller read its editing basis. */
export async function updateTrade(
  uid: string,
  tradeId: string,
  input: TradeUpdateInput,
  expectedRevision: number,
): Promise<void> {
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1) {
    throw new TradeConflictError("A valid editing revision is required.");
  }
  await getAdminDb().runTransaction(async (transaction) => {
    const ref = tradesCollection(uid).doc(tradeId);
    const doc = await transaction.get(ref);
    if (!doc.exists) throw new Error("Trade not found.");
    const existing = decodeStoredTrade(doc.id, doc.data() ?? {});
    await verifyEnrichedTrades(uid,[existing],transaction);
    if (existing.revision !== expectedRevision) {
      throw new TradeConflictError("Trade changed since it was read. Reload before editing.");
    }
    if (!Number.isSafeInteger(existing.revision + 1)) throw new TradeConflictError("Trade revision exhausted.");
    const accounts = new Map<string, ReturnType<typeof getAccount>>();
    await validateAgainstOwnedAccount(uid, existing, accounts, transaction);
    let financialEdit:ReturnType<typeof rebuildFinancialTradeForEdit>|null=null;
    let rebuiltInput:Omit<Trade,"id"|"setup">;
    if(existing.financial){const destination=await getAccount(uid,input.accountId,transaction);if(!destination||destination.status!=="active")throw new Error("The destination account is unavailable.");financialEdit=rebuildFinancialTradeForEdit(existing,input,destination);rebuiltInput=financialEdit.trade;}else{if("financialMode" in input)throw new Error("Legacy trades require the manual editing mode.");rebuiltInput=await buildOwnedTrade(uid,input,transaction,accounts,true);}
    const groupInvalidation=financialEdit?.invalidateGroup?await readFinancialGroupInvalidation(transaction,uid,existing,"economic-edit",rebuiltInput.updatedAt):null;
    // Source provenance is repository-owned after creation. A metadata editor or other
    // caller cannot accidentally detach a modern import from its durable identity job.
    const rebuilt = preserveFinancialBasis(existing, {
      ...rebuiltInput,
      source: existing.source,
      importId: existing.importId,
      grouping: existing.grouping,
    });
    const resolvedSetup = await readSetupForLink(
      transaction,
      uid,
      input.setupId,
      existing.setup,
      rebuilt,
    );

    /*
     * An edit can move the trade's day, its account, its result, or none of them. The
     * deltas net by day, so an edit that stayed put writes nothing, and one that moved
     * takes the trade off the day it left and puts it on the day it joined.
     */
    const deltas = mergeDayDeltas([...dayDeltas(contributionOf(existing), contributionOf(rebuilt)),...(groupInvalidation?.deltas??[])]);
    const days = await readDays(transaction, uid, deltas);

    /*
     * The last reads. An edit that moved the trade's day or its account changes which side
     * of a Development's boundary its review sits on, and the count has to follow in the
     * same commit as the trade that moved it.
     */

    transaction.set(ref, {
      ...rebuilt,
      setup: commitSetupLink(transaction, uid, resolvedSetup, rebuilt.updatedAt),
      createdAt: existing.createdAt,
      revision: existing.revision + 1,
    });
    commitDays(transaction, uid, days, deltas);
    commitFinancialGroupInvalidation(transaction,groupInvalidation);
    /* Claim coverage describes execution identity; the day rebuild describes account,
     * trading day and net result. Keep their invalidation boundaries independent. */
    const identityChanged =
      executionIdentityBasis(existing) !== executionIdentityBasis(rebuilt);
    const financialAccounts = new Set([...deltas.map((delta) => delta.accountId),...(financialEdit?.economicsChanged||financialEdit?.invalidateGroup?[existing.accountId,rebuilt.accountId]:[])]);
    for (const accountId of new Set([
      ...(identityChanged ? [existing.accountId, rebuilt.accountId] : []),
      ...financialAccounts,
    ])) {
      touchTradeAccount(transaction, uid, accountId, {
        executionIdentity:
          identityChanged &&
          (accountId === existing.accountId || accountId === rebuilt.accountId),
        financialRollup: financialAccounts.has(accountId),
      });
    }
  });
}

export async function deleteTrade(uid: string, tradeId: string): Promise<void> {
  await getAdminDb().runTransaction(async (transaction) => {
    const ref = tradesCollection(uid).doc(tradeId);
    const doc = await transaction.get(ref);
    if (!doc.exists) return;
    const existing = decodeStoredTrade(doc.id, doc.data() ?? {});
    await verifyEnrichedTrades(uid,[existing],transaction);
    const accounts = new Map<string, ReturnType<typeof getAccount>>();
    await validateAgainstOwnedAccount(uid, existing, accounts, transaction);
    const groupInvalidation=await readFinancialGroupInvalidation(transaction,uid,existing,"member-deleted",new Date().toISOString());
    const deltas = mergeDayDeltas([...dayDeltas(contributionOf(existing), null),...(groupInvalidation?.deltas??[])]);
    const days = await readDays(transaction, uid, deltas);

    /*
     * The last reads. The review goes with the trade, so whatever it contributed to a
     * running count has to leave with it — otherwise the count would keep summarising a
     * reflection that no longer exists.
     */

    transaction.delete(ref);
    // Shares the parent transaction with journal CAS saves; deleted parents cannot resurrect a journal.
    transaction.delete(ref.collection("journal").doc("content"));
    commitDays(transaction, uid, days, deltas);
    commitFinancialGroupInvalidation(transaction,groupInvalidation);
    /*
     * The review goes with the trade, in the same commit.
     *
     * Here rather than in the action layer so every caller gets it: the detail page's
     * delete and the list's bulk delete both arrive through this function, and a review
     * whose trade is gone is an orphan no screen would ever show again.
     */
    deleteReviewInTransaction(transaction, uid, tradeId);
    touchTradeAccount(transaction, uid, existing.accountId, {
      executionIdentity: true,
      financialRollup: true,
    });
  });
}

/* ──────────────────────────────────────────────────────── playbook usage ───── */

/**
 * How many trades are filed under one setup.
 *
 * A count aggregation, for the same reason the account one is: the answer is a number,
 * and permanent deletion must not read a trader's whole history to refuse itself.
 */
export async function countTradesForSetup(uid: string, setupId: string): Promise<number> {
  if (!isSafeSetupId(setupId)) return 0;
  const snapshot = await tradesCollection(uid).where("setup.setupId", "==", setupId).count().get();
  return snapshot.data().count;
}

/**
 * The trades filed under one setup, newest trading day first.
 *
 * Capped, and honestly so: this answers "which trades did I call this setup", not "how
 * many" and not "how did they do". Anything that needs a total uses the count above, and
 * anything that needs the whole history will need a cursor, which nothing does yet.
 *
 * Needs the (setup.setupId, tradingDay desc) composite index in firestore.indexes.json.
 */
export async function listTradesForSetup(
  uid: string,
  setupId: string,
  limit = 20,
): Promise<Trade[]> {
  if (!isSafeSetupId(setupId)) return [];

  const snapshot = await tradesCollection(uid)
    .where("setup.setupId", "==", setupId)
    .orderBy("tradingDay", "desc")
    .limit(limit)
    .get();

  return hydrate(uid, snapshot.docs);
}

/* ─────────────────────────────────────────────────────── account usage ───── */

/**
 * What one account has done, counted by Firestore rather than downloaded.
 *
 * ─── Why aggregation, and not a stored total ───────────────────────────────────────
 *
 * The three obvious architectures are: add up the trades on screen, keep a running
 * total on the account document, or ask the server. The first is wrong and invisibly so
 * — a page of ten trades cannot produce an account total, and nothing about the answer
 * would look incorrect. The second is correct only while every write path maintains it,
 * which means create, edit, delete, refile, and a reconciliation job for the day one of
 * them misses; it buys speed this product does not yet need at a cost in consistency it
 * cannot yet afford.
 *
 * The third avoids that mutable counter. Firestore computes sum() and count() from the
 * canonical values on the Trade documents themselves — after a create, edit, delete or
 * reassignment — with no second write that can fall behind.
 *
 * ─── What it costs ────────────────────────────────────────────────────────────────
 *
 * This method issues one combined count/sum aggregation and, for a nonempty account,
 * two outcome counts in parallel. Each query is billed independently from the index
 * entries it scans, at a minimum of one read. The cost therefore grows with the
 * account's indexed history but remains far below downloading every Trade document,
 * and the browser receives totals instead of a history.
 *
 * ─── Scope ────────────────────────────────────────────────────────────────────────
 *
 * Rooted at users/{uid}/trades, so the widest query it can run is one trader's own
 * history, and filtered to one accountId within it. There is no ownership field to check
 * because ownership is the path — the same property every other query here relies on.
 */
export async function accountPerformanceTotals(
  uid: string,
  accountId: string,
  options: { outcomes?: boolean } = {},
): Promise<AccountTotalsResult> {
  if (!accountId) return NO_TRADES;
  const { outcomes: wantOutcomes = true } = options;

  const scoped = tradesCollection(uid).where("accountId", "==", accountId);
  const accountRef=getAdminDb().collection("users").doc(uid).collection("accounts").doc(accountId);
  const groupQuery=getAdminDb().collection("users").doc(uid).collection("importFinancialGroups").where("accountId","==",accountId).where("state","==","complete");
  const token=(snapshot:FirebaseFirestore.DocumentSnapshot):string|null => {
    if(!snapshot.exists)throw new Error("Financial account context unavailable");
    const value=snapshot.data()?.tradeFinancialMutationToken;
    if(value===undefined)return null;
    if(typeof value!=="string" || !/^[A-Za-z0-9_-]{1,128}$/.test(value))throw new Error("Invalid financial token");
    return value;
  };
  try {
    for(let attempt=0;attempt<2;attempt++) {
      const account=await accountRef.get(),before=token(account);
      const currency=account.data()?.currency;
      if(!isCurrency(currency))return UNAVAILABLE_TOTALS;
      const all=await scoped.aggregate({trades:AggregateField.count(),net:AggregateField.sum("netPnlMinor")}).get();
      const count=all.data().trades;
      if(!Number.isSafeInteger(count) || count<0 || !Number.isSafeInteger(all.data().net))return UNAVAILABLE_TOTALS;
      if(count===0) {
        if(token(await accountRef.get())!==before)continue;
        return NO_TRADES;
      }
      const [individual,combined]=await Promise.all([
        scoped.where("netPnlMinor","!=",null).aggregate({trades:AggregateField.count(),net:AggregateField.sum("netPnlMinor")}).get(),
        groupQuery.aggregate({groups:AggregateField.count(),net:AggregateField.sum("activeNetMinor"),members:AggregateField.sum("activeMemberCount")}).get(),
      ]);
      const a=individual.data(),g=combined.data();
      if(all.data().net!==a.net)return {status:"unavailable",coverage:unavailableCoverage(currency,"malformed-financial-evidence",count)};
      const coverage=coverageFromCounts({currency,totalTrades:count,knownIndividualTrades:a.trades,individualSubtotal:a.net,groupCoveredTrades:g.members,groupSubtotal:g.net,groupCount:g.groups,dataComplete:true});
      const outcomes=wantOutcomes && a.trades===count?await countOutcomes(scoped):{status:"unavailable" as const};
      if(token(await accountRef.get())!==before)continue;
      if(coverage.status!=="complete")return {status:"unavailable",coverage,trades:count};
      const validOutcomes=outcomes.status==="available" && outcomes.winning+outcomes.losing>count?{status:"unavailable" as const}:outcomes;
      return {status:"available",trades:count,netPnlMinor:coverage.totalMinor!,outcomes:validOutcomes,...(g.groups?{coverage}: {})};
    }
    return UNAVAILABLE_TOTALS;
  } catch(error) {
    console.error(`[trades] account performance totals unavailable: ${error instanceof Error?error.message:"unknown error"}`);
    return UNAVAILABLE_TOTALS;
  }
}

/**
 * The same totals for several accounts at once, without the outcome counts.
 *
 * For the accounts list, which shows a balance and a trade count per account and leaves
 * the win rate to the account's own page. One aggregation query per account rather than
 * three, each a handful of index entries — so a trader with six accounts adds six cheap
 * queries to a page that previously made none.
 *
 * Issued together rather than in sequence: they are independent, and a list should not
 * cost six round trips end to end to draw one screen.
 */
export async function accountTotalsFor(
  uid: string,
  accountIds: readonly string[],
): Promise<Map<string, AccountTotalsResult>> {
  const totals = await Promise.all(
    accountIds.map(
      async (accountId) =>
        [accountId, await accountPerformanceTotals(uid, accountId, { outcomes: false })] as const,
    ),
  );

  return new Map(totals);
}

/**
 * How many of those trades won and how many lost.
 *
 * Two counts rather than a scan: breakeven is the remainder, so a third query would be
 * asking Firestore something arithmetic already knows.
 *
 * These use the accountId/netPnlMinor composite index. If the core aggregate succeeded
 * but either outcome count does not, the balance, P&L and Trade count remain available
 * while Win Rate is explicitly unavailable. If the core aggregate itself cannot run,
 * accountPerformanceTotals returns an unavailable result for every dependent metric.
 */
async function countOutcomes(
  scoped: FirebaseFirestore.Query,
): Promise<
  | { status: "available"; winning: number; losing: number }
  | { status: "unavailable" }
> {
  try {
    const [winning, losing] = await Promise.all([
      scoped.where("netPnlMinor", ">", 0).count().get(),
      scoped.where("netPnlMinor", "<", 0).count().get(),
    ]);
    if (
      !Number.isSafeInteger(winning.data().count) ||
      winning.data().count < 0 ||
      !Number.isSafeInteger(losing.data().count) ||
      losing.data().count < 0
    ) {
      return { status: "unavailable" };
    }
    return {
      status: "available",
      winning: winning.data().count,
      losing: losing.data().count,
    };
  } catch (error) {
    // Field name only, never a uid and never a value.
    console.error(
      `[trades] account outcome counts unavailable: ${
        error instanceof Error ? error.message : "unknown error"
      }`,
    );
    return { status: "unavailable" };
  }
}

/**
 * How many trades an account owns.
 *
 * A count aggregation rather than a fetch: the answer is a number, and reading ten
 * thousand documents to produce it would make every account edit expensive.
 */
export async function countTradesForAccount(
  uid: string,
  accountId: string,
  transaction?: FirebaseFirestore.Transaction,
): Promise<number> {
  const query = tradesCollection(uid).where("accountId", "==", accountId).count();
  const snapshot = transaction ? await transaction.get(query) : await query.get();

  return snapshot.data().count;
}

/**
 * The first and last trading day an account has any trade on.
 *
 * ─── Why two one-document reads ────────────────────────────────────────────────────
 *
 * Firestore has no MIN/MAX, but it does have ordering, and the ends of an ordered range
 * are the first row read from each direction. Firestore needs one
 * [accountId ASC, tradingDay ASC] composite and one
 * [accountId ASC, tradingDay DESC] composite for those two directions. Both are checked
 * into firestore.indexes.json, and each probe returns a single document, so this costs
 * two document reads regardless of how much history the account has.
 *
 * Read-only, and additive: nothing about how trades are written, derived or priced is
 * touched here. The calendar needs it to know which empty days fall inside an account's
 * own trading life and which are simply before it began or after it stopped.
 */
export async function accountTradedSpan(
  uid: string,
  accountId: string,
): Promise<{ first: string; last: string } | null> {
  const ends = tradesCollection(uid).where("accountId", "==", accountId);

  const [earliest, latest] = await Promise.all([
    ends.orderBy("tradingDay", "asc").limit(1).get(),
    ends.orderBy("tradingDay", "desc").limit(1).get(),
  ]);

  const first = earliest.docs[0]?.data()?.tradingDay;
  const last = latest.docs[0]?.data()?.tradingDay;

  /* An account with no trades has no span at all — not an empty one. */
  if (!isTradingDay(first) || !isTradingDay(last)) return null;

  return { first, last };
}

/**
 * Which markets an account has actually traded.
 *
 * Firestore has no DISTINCT, and scanning every trade to find six possible values would
 * be absurd. Six bounded count queries answer it instead — each one is an index probe,
 * and they run in parallel.
 */
export async function marketsUsedByAccount(
  uid: string,
  accountId: string,
  transaction?: FirebaseFirestore.Transaction,
): Promise<Market[]> {
  const counts = await Promise.all(
    MARKETS.map(async (market) => {
      const query = tradesCollection(uid)
        .where("accountId", "==", accountId)
        .where("market", "==", market)
        .count();
      const snapshot = transaction ? await transaction.get(query) : await query.get();
      return [market, snapshot.data().count] as const;
    }),
  );

  return counts.filter(([, count]) => count > 0).map(([market]) => market);
}

/** Legacy/v2 reads do not load the receipt graph. Every v3 value still awaits the
 * real bounded proof reader before it can escape this repository. */
async function verifyEnrichedTrades(uid:string,trades:readonly import("@/lib/trading/trades").Trade[],transaction?:FirebaseFirestore.Transaction):Promise<void>{
 if(!trades.some(trade=>trade.financial?.version===3))return;
 const reader=await import("@/lib/firestore/import-enrichment-readers");
 await reader.verifyEnrichedTrades(uid,trades,transaction);
}
