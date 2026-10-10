import { isTradeFinancialKnowledge, financialNumber, FINANCIAL_METRICS, digest, knownFinancial, unavailableFinancial, tradeFinancialSignature, type TradeFinancialKnowledge, type SourceTradeFinancialKnowledge, type FinancialGroupDescriptor } from "./financial-knowledge.ts";
import type { CapitalKind, TradingAccount } from "./accounts.ts";
import { isTradeDisplaySymbol } from "./trade-symbols.ts";
export { isTradeDisplaySymbol } from "./trade-symbols.ts";
import { deriveFinancialTrade, deriveTrade, type DerivationFailure, type Direction, type PnlMethod, type TradeStatus } from "./trade-derivation.ts";
import { executionFingerprints, type FinancialExecution, type Execution } from "./executions.ts";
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

export interface LegacyTrade {
  financial?: never;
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

export type FinancialTrade = Omit<LegacyTrade,"financial"|"commissionMinor"|"otherFeesMinor"|"feesTotalMinor"|"netPnlMinor"|"reportedNetPnlMinor"|"pnlSource"|"pnlAdjustmentMinor"|"executions"> & {
  financial: TradeFinancialKnowledge; commissionMinor:number|null; otherFeesMinor:number|null;
  feesTotalMinor:number|null; netPnlMinor:number|null; reportedNetPnlMinor:number|null;
  pnlSource:PnlSource|"reported-independent"|"unavailable"; pnlAdjustmentMinor:number|null;
  executions:FinancialExecution[];
};
export type Trade = LegacyTrade | FinancialTrade;
export type FinancialTradeInput = Omit<TradeInput,"executions"|"otherFeesMinor"> & {
  financial:SourceTradeFinancialKnowledge; executions:FinancialExecution[]; otherFeesMinor:number|null;
};
export type FinancialTradeEditInput = Omit<TradeInput,"executions"|"otherFeesMinor"> & {financialMode:"preserve-unavailable";financialEditAcknowledgment?:true;executions:FinancialExecution[];otherFeesMinor:number|null};
export type TradeUpdateInput=TradeInput|FinancialTradeEditInput;
export type ImportTradeInput = TradeInput | FinancialTradeInput;
export function isFinancialTradeInput(input:ImportTradeInput):input is FinancialTradeInput { return "financial" in input; }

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
  | { ok: true; trade: Omit<LegacyTrade, "id" | "setup"> }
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
  return buildTradeCore(input, account, now, input.source === "import" ? symbol => SYMBOL.test(symbol) : isTradeDisplaySymbol);
}

/** An owned existing trade may receive a manual display-label edit without changing its provenance. */
export function buildTradeForEdit(input: TradeInput, account: TradingAccount, now: Date = new Date()): TradeBuildResult {
  return buildTradeCore(input, account, now, isTradeDisplaySymbol);
}

function buildTradeCore(input: TradeInput, account: TradingAccount, now: Date, validSymbol: (symbol: string) => boolean): TradeBuildResult {
  if (!isCurrency(account.currency) || account.currency !== account.currency.toUpperCase()) {
    return { ok: false, reason: "invalid-account-currency" };
  }
  if (!isMarket(input.market)) return { ok: false, reason: "invalid-market" };

  if (!validSymbol(input.symbol)) return { ok: false, reason: "invalid-symbol" };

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

/** Internal importer constructor. Public manual requests never accept its authority snapshot. */
export function buildFinancialTrade(input: Omit<FinancialTradeInput,"financial"> & {financial:TradeFinancialKnowledge}, account: TradingAccount, now = new Date(), group?:FinancialGroupDescriptor): {ok:true;trade:Omit<FinancialTrade,"id"|"setup">}|({ok:false}&TradeBuildFailure) {
  return buildFinancialTradeCore(input, account, now, group, symbol => SYMBOL.test(symbol));
}

function buildFinancialTradeCore(input: Omit<FinancialTradeInput,"financial"> & {financial:TradeFinancialKnowledge}, account: TradingAccount, now: Date, group: FinancialGroupDescriptor | undefined, validSymbol: (symbol: string) => boolean): {ok:true;trade:Omit<FinancialTrade,"id"|"setup">}|({ok:false}&TradeBuildFailure) {
  if (!isTradeFinancialKnowledge(input.financial,group) || input.financial.currency!==account.currency || input.otherFeesMinor!==financialNumber(input.financial.otherFees)) return {ok:false,reason:"invalid-money"};
  if (!isCurrency(account.currency) || account.currency!==account.currency.toUpperCase()) return {ok:false,reason:"invalid-account-currency"};
  if (!isMarket(input.market)) return {ok:false,reason:"invalid-market"};
  if (!validSymbol(input.symbol)) return {ok:false,reason:"invalid-symbol"};
  if (!account.markets.includes(input.market)) return {ok:false,reason:"market-not-on-account",market:input.market,accountMarkets:[...account.markets]};
  if (!isInstrument(input.instrument) || input.instrument.market!==input.market) return {ok:false,reason:"invalid-instrument",issues:[{field:"instrument",message:"Invalid instrument."}]};
  const issues=validateInstrument(input.instrument);if(issues.length) return {ok:false,reason:"invalid-instrument",issues};
  const derived=deriveFinancialTrade(input.executions,{market:input.market,instrument:input.instrument,currency:account.currency,pnlMethod:input.pnlMethod});
  if (!derived.ok) return {ok:false,reason:"derivation",failure:derived};
  const f=input.financial,t=derived.trade;
  if (financialNumber(f.computedGross)!==t.grossPnlMinor) return {ok:false,reason:"invalid-money"};
  const total=financialNumber(f.totalCost), net=financialNumber(f.effectiveNet), reported=financialNumber(f.reportedNet);
  let source:FinancialTrade["pnlSource"]="unavailable",adjustment:number|null=null,bound:number|null=null;
  if (total!==null && !(net===null&&f.basisState==="invalidated")) {
    const calculated=t.grossPnlMinor-total;
    if(!Number.isSafeInteger(calculated))return {ok:false,reason:"invalid-money"};
    const reconciliation=reconcilePnl({derivedNetMinor:calculated,reportedNetMinor:reported,closed:t.status==="closed",quantity:t.quantity,instrument:input.instrument,currency:account.currency,precision:f.pricePrecision});
    if(net!==calculated+reconciliation.adjustmentMinor)return {ok:false,reason:"invalid-money"};
    source=reconciliation.source;adjustment=reconciliation.adjustmentMinor;bound=reconciliation.boundMinor;
  } else if(net!==null) {
    if(f.effectiveNet.state!=="known" || f.effectiveNet.basis!=="source-reported" || reported!==net || f.groupRef!==null)return {ok:false,reason:"invalid-money"};
    source="reported-independent";
  }
  const timestamp=now.toISOString(), symbol=input.symbol.toUpperCase();
  const openTradingDay=computeTradingDay(t.openedAt,account.timezone,account.dayBoundaryMinutes);
  const tradingDay=t.status==="closed"&&t.closedAt?computeTradingDay(t.closedAt,account.timezone,account.dayBoundaryMinutes):openTradingDay;
  const prints=executionFingerprints(account.id,symbol,input.executions);
  return {ok:true,trade:{revision:1,accountId:account.id,capitalKind:account.capitalKind,currency:account.currency,market:input.market,symbol,instrument:input.instrument,direction:t.direction,status:t.status,quantity:t.quantity,quantityUnit:MARKET_SPECS[input.market].quantityUnit,remainingQuantity:t.remainingQuantity,avgEntry:t.avgEntry,avgExit:t.avgExit,openedAt:t.openedAt,closedAt:t.closedAt,tradingDay,openTradingDay,grossPnlMinor:t.grossPnlMinor,commissionMinor:financialNumber(f.commission),otherFeesMinor:input.otherFeesMinor,feesTotalMinor:total,netPnlMinor:net,reportedNetPnlMinor:reported,pnlSource:source,pnlAdjustmentMinor:adjustment,pnlBoundMinor:bound,pnlMethod:t.pnlMethod,executions:input.executions.map((e,i)=>({...e,fingerprint:prints[i]})),journal:{...EMPTY_JOURNAL,...input.journal},source:input.source??"import",importId:input.importId??null,grouping:input.grouping??{strategy:"flat-to-flat",version:1},financial:structuredClone(f),createdAt:timestamp,updatedAt:timestamp}};
}

/** Account/day classification is separate from the financial execution basis. */
export function financialEditChangesEconomics(existing:FinancialTrade,input:TradeUpdateInput):boolean {
 const decimal=(v:string)=>{const parsed=parseDecimal(v);return parsed?decimalToString(normalizeDecimal(parsed)):v;};
 // Source sequence labels survive metadata saves, but the form numbers its chronological rows.
 // Array order still distinguishes same-instant executions; a label alone is not an economic change.
 const executions=(values:readonly FinancialExecution[])=>values.map(e=>({side:e.side,quantity:decimal(e.quantity),price:decimal(e.price),at:new Date(e.at).toISOString(),feeMinor:e.feeMinor}));
 return digest([existing.market,existing.symbol.toUpperCase(),existing.instrument,existing.pnlMethod,existing.otherFeesMinor,executions(existing.executions)])!==digest([input.market,input.symbol.toUpperCase(),input.instrument,input.pnlMethod??"weighted-average",input.otherFeesMinor,executions(input.executions)]) || input.reportedNetPnlMinor!=null&&input.reportedNetPnlMinor!==existing.reportedNetPnlMinor;
}
/** Only an existing owned v2 trade supplies historical authority to this transition. */
export function rebuildFinancialTradeForEdit(existing:FinancialTrade,input:TradeUpdateInput,account:TradingAccount,now=new Date()):{trade:Omit<FinancialTrade,"id"|"setup">;invalidateGroup:boolean;economicsChanged:boolean} {
 if(!("financialMode" in input)||input.financialMode!=="preserve-unavailable"||"financial" in input)throw new Error("An explicit financial editing mode is required.");
 if(account.currency!==existing.currency)throw new Error("Financial trades cannot move across currencies.");
 const economicsChanged=financialEditChangesEconomics(existing,input),invalidateGroup=existing.financial.groupRef!==null&&(economicsChanged||account.id!==existing.accountId);
 if(economicsChanged&&input.financialEditAcknowledgment!==true)throw new Error("Acknowledge the financial basis change before saving.");
 let f=structuredClone(existing.financial);
 if(economicsChanged||invalidateGroup||existing.financial.version===3&&account.id!==existing.accountId){
  const derived=deriveFinancialTrade(input.executions,{market:input.market,instrument:input.instrument,currency:account.currency,pnlMethod:input.pnlMethod});if(!derived.ok)throw new Error("Invalid financial execution edit.");
  let fillFees:number|null=0;for(const e of input.executions){if(e.feeMinor===null){fillFees=null;break;}fillFees+=e.feeMinor;if(!Number.isSafeInteger(fillFees)||e.feeMinor<0)throw new Error("Invalid execution fee.");}
  if(input.otherFeesMinor!==null&&(!Number.isSafeInteger(input.otherFeesMinor)||input.otherFeesMinor<0))throw new Error("Invalid other fee.");
  const total=fillFees===null||input.otherFeesMinor===null?null:fillFees+input.otherFeesMinor;
  if(total!==null&&!Number.isSafeInteger(total))throw new Error("Unsafe total cost.");
  const historical=f.originalSourceEvidence??f.sourceEvidence;if(f.version===2&&!historical)throw new Error("Missing original financial evidence.");
  const unavailable=()=>unavailableFinancial("invalidated");
  const changed:Omit<SourceTradeFinancialKnowledge,"version"|"signature"|"sourceEvidence"|"originalSourceEvidence"|"currency"|"rowGranularity"|"calculationMethod">={computedGross:knownFinancial(derived.trade.grossPnlMinor,"calculated"),reportedGross:unavailable(),commission:fillFees===null?unavailableFinancial("not-provided"):knownFinancial(fillFees,"user-confirmed"),executionFees:unavailableFinancial("not-provided"),otherFees:input.otherFeesMinor===null?unavailableFinancial("not-provided"):knownFinancial(input.otherFeesMinor,"user-confirmed"),totalCost:total===null?unavailable():knownFinancial(total,"user-confirmed"),reportedNet:unavailable(),effectiveNet:economicsChanged&&total!==null?knownFinancial(derived.trade.grossPnlMinor-total,"calculated"):unavailable(),basisState:economicsChanged&&total!==null?"manually-replaced":"invalidated",pricePrecision:{pricesAreExact:true,priceScale:Math.max(...input.executions.map(e=>parseDecimal(e.price)?.scale??0))},groupRef:null,groupSignature:null,originalGroupRef:f.originalGroupRef??f.groupRef,originalGroupSignature:f.originalGroupSignature??f.groupSignature};
  f=f.version===3?{...f,...changed,sourceEvidence:null,originalSourceEvidence:null}:{...f,...changed,sourceEvidence:null,originalSourceEvidence:historical};
  f.signature=tradeFinancialSignature(f);
 }
 const built=buildFinancialTradeCore({...input,executions:economicsChanged?input.executions:structuredClone(existing.executions),financial:f,otherFeesMinor:financialNumber(f.otherFees),reportedNetPnlMinor:financialNumber(f.reportedNet),source:existing.source,importId:existing.importId,grouping:existing.grouping},account,now,undefined,isTradeDisplaySymbol);if(!built.ok)throw new Error(describeTradeFailure(built));
 // Reclassification and metadata saves preserve the exact economic/source payload.
 if(!economicsChanged&&!invalidateGroup&&account.id===existing.accountId)built.trade.executions=structuredClone(existing.executions);
 return {trade:built.trade,invalidateGroup,economicsChanged};
}

/** v3 explicit edits must carry exactly the accepted current edit arithmetic, never source authority. */
export function validateEditedEnrichedTrade(trade:Trade):boolean {
 const f=trade.financial;if(!f||f.version!==3||f.basisState==="source-valid")return false;
 const derived=deriveFinancialTrade(trade.executions,{market:trade.market,instrument:trade.instrument,currency:trade.currency,pnlMethod:trade.pnlMethod});if(!derived.ok)return false;
 let fillFees:number|null=0;for(const execution of trade.executions){if(execution.feeMinor!==null&&(!Number.isSafeInteger(execution.feeMinor)||execution.feeMinor<0))return false;if(fillFees!==null){if(execution.feeMinor===null)fillFees=null;else{fillFees+=execution.feeMinor;if(!Number.isSafeInteger(fillFees))return false;}}}
 const other=trade.otherFeesMinor;if(other!==null&&(!Number.isSafeInteger(other)||other<0))return false;
 const total=fillFees===null||other===null?null:fillFees+other;if(total!==null&&!Number.isSafeInteger(total))return false;
 const manual=f.basisState==="manually-replaced",net=manual&&total!==null?derived.trade.grossPnlMinor-total:null;if(net!==null&&!Number.isSafeInteger(net)||manual&&total===null)return false;
 const unavailable=()=>unavailableFinancial("invalidated"),expected={computedGross:knownFinancial(derived.trade.grossPnlMinor,"calculated"),reportedGross:unavailable(),commission:fillFees===null?unavailableFinancial("not-provided"):knownFinancial(fillFees,"user-confirmed"),executionFees:unavailableFinancial("not-provided"),otherFees:other===null?unavailableFinancial("not-provided"):knownFinancial(other,"user-confirmed"),totalCost:total===null?unavailable():knownFinancial(total,"user-confirmed"),reportedNet:unavailable(),effectiveNet:net===null?unavailable():knownFinancial(net,"calculated")};
 if(FINANCIAL_METRICS.some(key=>digest(f[key])!==digest(expected[key])))return false;
 if(f.groupRef!==null||f.groupSignature!==null||!f.pricePrecision.pricesAreExact||f.pricePrecision.priceScale!==Math.max(...trade.executions.map(e=>parseDecimal(e.price)?.scale??0)))return false;
 return trade.grossPnlMinor===derived.trade.grossPnlMinor&&trade.commissionMinor===fillFees&&trade.feesTotalMinor===total&&trade.netPnlMinor===net&&trade.reportedNetPnlMinor===null&&trade.pnlSource===(manual?"derived":"unavailable")&&trade.pnlAdjustmentMinor===(manual?0:null)&&trade.pnlBoundMinor===null;
}
