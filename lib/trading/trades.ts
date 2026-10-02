import type { CapitalKind, TradingAccount } from "./accounts.ts";
import { deriveTrade, type DerivationFailure, type Direction, type PnlMethod, type TradeStatus } from "./trade-derivation.ts";
import { executionFingerprints, type Execution } from "./executions.ts";
import { isSourcePrecision, reconcilePnl, type SourcePrecision } from "./pnl-reconciliation.ts";
import { isInstrument, validateInstrument, type Instrument } from "./instruments.ts";
import { MARKET_SPECS, isMarket, type Market } from "./markets.ts";
import { computeTradingDay } from "./trading-day.ts";
import { isCurrency } from "./money.ts";
import { decimalToString, normalizeDecimal, parseDecimal } from "./decimal.ts";

/**
 * A trade.
 *
 * Stored flat at users/{uid}/trades/{tradeId} and pointed at its account, rather than
 * nested beneath it. Reassigning a misfiled trade is then a field update instead of a
 * document move, and every cross-account view — the trades list, the calendar, the
 * coach — is one query instead of a fan-out.
 *
 * Financial classification is copied from the account at creation and verified on
 * reads. capitalKind and currency are what this trade *was*,
 * and an account that changes afterwards must not retroactively reinterpret it. That is
 * also why an account with trades freezes those fields.
 *
 * Every derived figure — direction, status, quantity, averages, P&L — comes from the
 * executions. None of them can be asserted by a caller or by a stored document.
 */
export type TradeSource = "manual" | "import";
export type PnlSource = "derived" | "reported";

export interface TradeJournal {
  setupId: string | null;
  plannedEntry: string | null;
  plannedStop: string | null;
  plannedTarget: string | null;
  executionGrade: string | null;
  rulesFollowed: string[];
  rulesBroken: string[];
  reflection: string | null;
  notes: string | null;
  tags: string[];
  /** Storage paths, filled in from Phase 4. Never a public URL. */
  screenshots: string[];
}

export const EMPTY_JOURNAL: TradeJournal = {
  setupId: null,
  plannedEntry: null,
  plannedStop: null,
  plannedTarget: null,
  executionGrade: null,
  rulesFollowed: [],
  rulesBroken: [],
  reflection: null,
  notes: null,
  tags: [],
  screenshots: [],
};

export interface TradeGrouping {
  /** How these fills came to be one trade. "manual" when a person said so. */
  strategy: "manual" | "flat-to-flat";
  /** Bumped when an inference strategy changes, so old trades stay explainable. */
  version: number;
}

export interface Trade {
  id: string;
  /** Optimistic concurrency token; incremented by each repository update. */
  revision: number;

  /* Ownership and classification, copied from the account at creation. */
  accountId: string;
  capitalKind: CapitalKind;
  currency: string;

  /* What was traded. */
  market: Market;
  symbol: string;
  instrument: Instrument;

  /* Derived from the executions, never asserted. */
  direction: Direction;
  status: TradeStatus;
  quantity: string;
  quantityUnit: string;
  remainingQuantity: string;
  avgEntry: string;
  avgExit: string | null;
  openedAt: string;
  closedAt: string | null;

  /* Derived in the account's own timezone and boundary. */
  tradingDay: string;
  openTradingDay: string;

  /* Money, in the account currency's minor units. */
  grossPnlMinor: number;
  commissionMinor: number;
  otherFeesMinor: number;
  feesTotalMinor: number;
  netPnlMinor: number;
  /** A broker's own figure, kept for comparison. Never overwrites the derived one. */
  reportedNetPnlMinor: number | null;
  /**
   * Which figure `netPnlMinor` was taken from.
   *
   * "derived" for every manual trade and for every import whose own prices reproduce the
   * source's result. "reported" only where the source published a realised figure, its
   * prices were too coarse to reproduce it, and the whole difference was inside what that
   * coarseness could account for.
   */
  pnlSource: PnlSource;
  /**
   * The named difference between what the executions support and what was realised.
   *
   * ─── Why an adjustment and not a corrected gross ─────────────────────────────────
   *
   * The alternative was to bend `grossPnlMinor` until the identity came out right, which
   * would mean storing a gross the fills do not produce — inventing a figure to hide that
   * another one was adopted. This keeps every derived number exactly what the executions
   * say, and puts the difference where it can be seen, signed, bounded and explained.
   *
   * Zero for every manual trade, and for every import that needed no reconciliation.
   */
  pnlAdjustmentMinor: number;
  /**
   * The furthest the source's own price precision could have moved a correct result.
   *
   * Kept so the decision stays checkable long after the file is gone: an adjustment is
   * only legitimate while it sits inside the bound that admitted it, and a reader can
   * verify that without the adapter, the export, or any knowledge of which broker it was.
   */
  pnlBoundMinor: number | null;
  pnlMethod: PnlMethod;

  executions: Execution[];
  journal: TradeJournal;

  source: TradeSource;
  importId: string | null;
  grouping: TradeGrouping;

  /**
   * Which playbook setup this trade was, and which definition of it.
   *
   * Resolved by the repository inside the write transaction and never by the builder:
   * the revision is read from the trader's own setup document, so it cannot be asserted
   * by a caller and cannot name a setup they do not own. Null is a real answer — not
   * every trade has a playbook entry, and the historical ones mostly will not.
   */
  setup: TradeSetupLink | null;

  createdAt: string;
  updatedAt: string;
}

/**
 * A trade's link to the playbook.
 *
 * Three fields and no copied prose. The name is not here on purpose: it is a label the
 * trader will reword, and a stale copy of it in ten thousand trade documents is worse
 * than a join against the handful of setups they own. What is here is the pair that
 * cannot be recovered later — which setup, and which of its revisions was in force —
 * plus when that was decided. The revision's actual content lives in the frozen
 * SetupRevision beneath the setup.
 */
export interface TradeSetupLink {
  setupId: string;
  /** The setup's revision at the moment this association was made. */
  revision: number;
  associatedAt: string;
}

/* ──────────────────────────────────────────────────────────── creation ───── */

/**
 * What a caller may supply.
 *
 * Conspicuously absent: capitalKind, currency, direction, status, quantity, averages
 * and P&L. Those are resolved or derived server-side. A client that cannot name them
 * cannot get them wrong, and cannot get them wrong deliberately.
 */
export interface TradeInput {
  accountId: string;
  /**
   * A setup of the trader's own, or null/undefined for none. Only the id: the revision
   * is resolved server-side, because a client that could name one could backdate a
   * trade to a definition that never applied to it.
   */
  setupId?: string | null;
  market: Market;
  symbol: string;
  instrument: Instrument;
  executions: Execution[];
  otherFeesMinor?: number;
  reportedNetPnlMinor?: number | null;
  journal?: Partial<TradeJournal>;
  /**
   * What the source could and could not represent — facts about a file, never a figure.
   *
   * Set only by an importer, from its adapter's declared capabilities. Manual entry omits
   * it, which is read as "these prices are exact" and leaves the net P&L derived. It is
   * deliberately not a P&L: a caller cannot assert what a trade made, only how precisely
   * the numbers it came from were written down.
   */
  sourcePrecision?: SourcePrecision;
  source?: TradeSource;
  importId?: string | null;
  grouping?: TradeGrouping;
  pnlMethod?: PnlMethod;
}

export type TradeBuildFailure =
  | { reason: "invalid-account-currency" }
  | { reason: "market-not-on-account"; market: Market; accountMarkets: Market[] }
  | { reason: "instrument-market-mismatch"; instrument: Market; trade: Market }
  | { reason: "invalid-instrument"; issues: { field: string; message: string }[] }
  | { reason: "invalid-symbol" }
  | { reason: "invalid-market" }
  | { reason: "invalid-fees" }
  | { reason: "invalid-money" }
  | { reason: "invalid-metadata" }
  /** Nested rather than flattened: DerivationFailure carries its own `reason`. */
  | { reason: "derivation"; failure: DerivationFailure };

export type TradeBuildResult =
  /*
   * Without the setup link, which is not this function's to decide: resolving it means
   * reading the trader's setup document, and everything here is pure arithmetic over
   * what it was handed. Leaving the field out rather than defaulting it to null is what
   * makes the repository's omission a compile error instead of a silently unfiled trade.
   */
  | { ok: true; trade: Omit<Trade, "id" | "setup"> }
  | ({ ok: false } & TradeBuildFailure);

const SYMBOL = /^[A-Za-z0-9._/-]{1,32}$/;

/** Keep the validated historical financial basis through non-economic edits.
 * This does not recalculate old imports or infer their missing source precision.
 * Changed economic inputs must use the newly derived result instead.
 */
export function preserveFinancialBasis<T extends Omit<Trade, "id" | "setup">>(existing: Trade, rebuilt: T): T {
  const decimal = (value: string) => decimalToString(normalizeDecimal(parseDecimal(value)!));
  const economics = (trade: Omit<Trade, "id" | "setup">) => ({
    currency: trade.currency, market: trade.market, symbol: trade.symbol,
    instrument: Object.entries(trade.instrument).sort(([a], [b]) => a.localeCompare(b)),
    pnlMethod: trade.pnlMethod, otherFeesMinor: trade.otherFeesMinor,
    reportedNetPnlMinor: trade.reportedNetPnlMinor,
    executions: [...trade.executions].sort((a, b) => a.sequence - b.sequence).map((e) => ({
      sequence: e.sequence, side: e.side, quantity: decimal(e.quantity), price: decimal(e.price),
      at: new Date(e.at).toISOString(), feeMinor: e.feeMinor,
    })),
  });
  if (JSON.stringify(economics(existing)) !== JSON.stringify(economics(rebuilt))) return rebuilt;
  return {
    ...rebuilt,
    netPnlMinor: existing.netPnlMinor,
    pnlSource: existing.pnlSource,
    pnlAdjustmentMinor: existing.pnlAdjustmentMinor,
    pnlBoundMinor: existing.pnlBoundMinor,
  };
}

/** Builds a trade using the owned account's currency, market, and trading-day rules. */
export function buildTrade(
  input: TradeInput,
  account: TradingAccount,
  now: Date = new Date(),
): TradeBuildResult {
  if (!isCurrency(account.currency) || account.currency !== account.currency.toUpperCase()) {
    return { ok: false, reason: "invalid-account-currency" };
  }
  if (!isMarket(input.market)) return { ok: false, reason: "invalid-market" };

  if (!SYMBOL.test(input.symbol)) return { ok: false, reason: "invalid-symbol" };

  if (!account.markets.includes(input.market)) {
    return {
      ok: false,
      reason: "market-not-on-account",
      market: input.market,
      accountMarkets: [...account.markets],
    };
  }

  if (!isInstrument(input.instrument) || input.instrument.market !== input.market) {
    return {
      ok: false,
      reason: "instrument-market-mismatch",
      instrument: (input.instrument as Instrument)?.market,
      trade: input.market,
    };
  }

  const instrumentIssues = validateInstrument(input.instrument);
  if (instrumentIssues.length > 0) {
    return { ok: false, reason: "invalid-instrument", issues: instrumentIssues };
  }

  const otherFeesMinor = input.otherFeesMinor ?? 0;
  if (!Number.isSafeInteger(otherFeesMinor)) return { ok: false, reason: "invalid-fees" };
  if (
    input.reportedNetPnlMinor !== undefined &&
    input.reportedNetPnlMinor !== null &&
    !Number.isSafeInteger(input.reportedNetPnlMinor)
  ) {
    return { ok: false, reason: "invalid-money" };
  }
  if (input.source !== undefined && input.source !== "manual" && input.source !== "import") {
    return { ok: false, reason: "invalid-metadata" };
  }
  if (
    input.grouping !== undefined &&
    (input.grouping === null ||
      (input.grouping.strategy !== "manual" && input.grouping.strategy !== "flat-to-flat") ||
      !Number.isSafeInteger(input.grouping.version) ||
      input.grouping.version < 1)
  ) {
    return { ok: false, reason: "invalid-metadata" };
  }

  const derived = deriveTrade(input.executions, {
    market: input.market,
    instrument: input.instrument,
    currency: account.currency,
    pnlMethod: input.pnlMethod,
  });

  if (!derived.ok) {
    return { ok: false, reason: "derivation", failure: derived as DerivationFailure };
  }

  if (input.sourcePrecision !== undefined && !isSourcePrecision(input.sourcePrecision)) {
    return { ok: false, reason: "invalid-metadata" };
  }

  const trade = derived.trade;
  const feesTotalMinor = trade.commissionMinor + otherFeesMinor;
  const derivedNetMinor = trade.grossPnlMinor - feesTotalMinor;
  if (!Number.isSafeInteger(feesTotalMinor) || !Number.isSafeInteger(derivedNetMinor)) {
    return { ok: false, reason: "invalid-money" };
  }

  /*
   * What the executions support, against what the source says was realised.
   *
   * Decided here rather than by any caller, from the source's declared precision and
   * nothing else. A trade with no reported figure, an open position, or a source whose
   * prices are exact all come back derived with a zero adjustment, which is every manual
   * trade and most imported ones.
   */
  const reconciliation = reconcilePnl({
    derivedNetMinor,
    reportedNetMinor: input.reportedNetPnlMinor ?? null,
    closed: trade.status === "closed",
    quantity: trade.quantity,
    instrument: input.instrument,
    currency: account.currency,
    precision: input.sourcePrecision,
  });

  const netPnlMinor = derivedNetMinor + reconciliation.adjustmentMinor;
  if (!Number.isSafeInteger(netPnlMinor)) return { ok: false, reason: "invalid-money" };

  const symbol = input.symbol.toUpperCase();
  const timestamp = now.toISOString();

  // Both days are recorded: a position opened on Thursday and closed on Friday belongs
  // to Friday for realised P&L and to Thursday for "when did I take this".
  const openTradingDay = computeTradingDay(
    trade.openedAt,
    account.timezone,
    account.dayBoundaryMinutes,
  );
  const tradingDay =
    trade.status === "closed" && trade.closedAt
      ? computeTradingDay(trade.closedAt, account.timezone, account.dayBoundaryMinutes)
      : openTradingDay;

  return {
    ok: true,
    trade: {
      revision: 1,
      accountId: account.id,
      // Copied, never accepted. This is what the money was at the time.
      capitalKind: account.capitalKind,
      currency: account.currency,

      market: input.market,
      symbol,
      instrument: input.instrument,

      direction: trade.direction,
      status: trade.status,
      quantity: trade.quantity,
      quantityUnit: MARKET_SPECS[input.market].quantityUnit,
      remainingQuantity: trade.remainingQuantity,
      avgEntry: trade.avgEntry,
      avgExit: trade.avgExit,
      openedAt: trade.openedAt,
      closedAt: trade.closedAt,

      tradingDay,
      openTradingDay,

      grossPnlMinor: trade.grossPnlMinor,
      commissionMinor: trade.commissionMinor,
      otherFeesMinor,
      feesTotalMinor,
      netPnlMinor,
      reportedNetPnlMinor: input.reportedNetPnlMinor ?? null,
      pnlSource: reconciliation.source,
      pnlAdjustmentMinor: reconciliation.adjustmentMinor,
      pnlBoundMinor: reconciliation.boundMinor,
      pnlMethod: trade.pnlMethod,

      /*
       * Fingerprinted as a set rather than one at a time, so two fills that are
       * identical in every published field are still told apart. A unique fill's
       * fingerprint is unchanged by this.
       */
      executions: (() => {
        const prints = executionFingerprints(account.id, symbol, input.executions);
        return input.executions.map((execution, index) => ({
          ...execution,
          fingerprint: prints[index]!,
        }));
      })(),
      journal: { ...EMPTY_JOURNAL, ...input.journal },

      source: input.source ?? "manual",
      importId: input.importId ?? null,
      grouping: input.grouping ?? { strategy: "manual", version: 1 },

      createdAt: timestamp,
      updatedAt: timestamp,
    },
  };
}

export function describeTradeFailure(failure: TradeBuildFailure): string {
  switch (failure.reason) {
    case "invalid-account-currency":
      return "The account has no valid currency. Correct the account before recording a trade.";
    case "market-not-on-account":
      return `${MARKET_SPECS[failure.market].label} is not enabled on this account. Add it to the account first.`;
    case "instrument-market-mismatch":
      return "The instrument details do not match the trade's market.";
    case "invalid-instrument":
      return failure.issues.map((issue) => issue.message).join(" ");
    case "invalid-symbol":
      return "That symbol is not valid.";
    case "invalid-market":
      return "That market is not supported.";
    case "invalid-fees":
      return "Fees must be a safely representable whole number of minor units.";
    case "invalid-money":
      return "A money value is outside the range that can be stored exactly.";
    case "invalid-metadata":
      return "The trade metadata is invalid.";
    case "derivation":
      switch (failure.failure.reason) {
        case "position-flip":
          return `These fills cross through zero at fill ${failure.failure.atIndex + 1}. That is two trades, not one — split them before saving.`;
        case "invalid-executions":
          return failure.failure.issues.map((issue) => issue.message).join(" ");
        case "no-executions":
          return "A trade needs at least one fill.";
        case "unsupported-pnl-method":
          return "Only weighted-average P&L is supported in this phase.";
        case "invalid-currency":
          return "The account currency is invalid.";
        case "pnl-currency-mismatch":
          return `This instrument calculates P&L in ${failure.failure.calculated}, but the account is denominated in ${failure.failure.account}. Currency conversion is not supported yet.`;
        case "invalid-instrument":
          return failure.failure.issues.map((issue) => issue.message).join(" ");
        case "unsafe-money":
          return "The derived money value is outside the range that can be stored exactly.";
      }
  }
}
