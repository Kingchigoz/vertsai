import type { TradingAccount } from "../accounts.ts";
import { buildTrade, describeTradeFailure, type TradeInput } from "../trades.ts";
import type { Instrument } from "../instruments.ts";
import type { ReconstructedTrade } from "./reconstruct.ts";
import type { SourceWarning, SourceRowError } from "./source.ts";
import {
  reconcilePnl,
  type ReconciliationReason,
  type SourcePrecision,
} from "../pnl-reconciliation.ts";

/**
 * What the trader is shown before anything is written.
 *
 * ─── Why the preview runs the real builder ─────────────────────────────────────────
 *
 * Every figure below comes from buildTrade — the same function the repository calls on
 * commit, against the same account. Nothing here re-implements a direction, an average
 * or a P&L for display. If the preview can show it, the import can store it, and the
 * two cannot drift apart because there is only one of them.
 *
 * It also means a trade that would be refused on commit is refused in the preview
 * instead, where the trader can see why.
 *
 * ─── Derived against reported ──────────────────────────────────────────────────────
 *
 * Where a source publishes its own P&L, it is kept beside ours and compared. This is
 * the strongest trust signal an import has: two independent calculations of the same
 * afternoon agreeing to the cent. When they disagree it is worth saying so plainly —
 * the first real export disagreed on two trades out of nine, both sub-dollar stocks,
 * because the file rounds its prices to two places and a half-cent on fifteen hundred
 * shares is real money.
 *
 * Vertsai never adopts the broker's figure. It reports its own, keeps theirs, and says
 * when they differ.
 */

/** At or below this, the two figures are the same number written twice. */
export const IMPORT_TOLERANCE_MINOR = 1;

export type TradeClassification =
  /** Nothing in this trade has been imported before. */
  | { kind: "new" }
  /** Every fill is already in Vertsai. */
  | { kind: "already-imported"; tradeIds: string[] }
  /**
   * Some fills are known and some are not — a position that was open at the last export
   * and has since been closed. Importing it would duplicate the known half, so it is
   * excluded and explained rather than written as a partial trade.
   */
  | { kind: "overlapping"; knownFills: number; newFills: number };

export interface PreviewTrade {
  tradeId: string;
  sourceIdentities: ReconstructedTrade["sourceIdentities"];
  /** Stable within one preview, so exclusion survives a re-render. */
  key: string;
  symbol: string;
  classification: TradeClassification;
  /** False where buildTrade refused it; `problem` then says why. */
  ok: boolean;
  problem: string | null;

  direction: "long" | "short" | null;
  status: "open" | "closed" | null;
  quantity: string | null;
  avgEntry: string | null;
  avgExit: string | null;
  openedAt: string | null;
  closedAt: string | null;
  tradingDay: string | null;

  fills: number;
  feesTotalMinor: number | null;
  netPnlMinor: number | null;
  reportedNetPnlMinor: number | null;
  /** What the exported prices alone come to, before any reconciliation. */
  derivedNetPnlMinor: number | null;
  /** derived − reported, in minor units. Null when there is nothing to compare. */
  discrepancyMinor: number | null;
  /** Which figure `netPnlMinor` was taken from, and why. */
  pnlSource: "derived" | "reported";
  pnlAdjustmentMinor: number;
  pnlBoundMinor: number | null;
  reconciliation: ReconciliationReason | null;
  /**
   * The difference was explained by the source's own price precision, and the source's
   * figure will be stored.
   */
  reconciled: boolean;
  /**
   * The two figures disagree by more than rounding can account for. Nothing is adopted,
   * and this must be impossible to miss.
   */
  unexplained: boolean;

  lines: number[];
  /** Carried to the commit unchanged. Never rebuilt from the preview's own figures. */
  input: TradeInput;
}

export interface ImportPreview {
  resources?: { bytes: number; records: number; cells: number; maxColumns: number; maxCellChars: number; scannedChars: number };
  provider: string;
  providerLabel: string;
  parserVersion: number;
  timezone: string;
  accountId: string;
  accountName: string;
  file: { name: string; bytes: number; sha256: string };

  fills: number;
  fromTradingDay: string | null;
  toTradingDay: string | null;

  trades: PreviewTrade[];
  warnings: SourceWarning[];
  rowErrors: SourceRowError[];

  counts: {
    total: number;
    importable: number;
    alreadyImported: number;
    overlapping: number;
    refused: number;
    /** Adopted the source's realised figure, within the precision bound. */
    reconciled: number;
    /** Disagree by more than precision can account for. Nothing was adopted. */
    unexplained: number;
  };
}

export interface PreviewContext {
  account: TradingAccount;
  provider: string;
  providerLabel: string;
  parserVersion: number;
  timezone: string;
  file: { name: string; bytes: number; sha256: string };
  instrument: Instrument;
  /** What the source could represent. Passed to the builder, never interpreted here. */
  precision: SourcePrecision;
  /** Fingerprints already in this account, mapped to the trade holding them. */
  known: Map<string, string>;
  warnings: SourceWarning[];
  rowErrors: SourceRowError[];
  fills: number;
  now?: Date;
}

export function buildPreview(
  reconstructed: readonly ReconstructedTrade[],
  context: PreviewContext,
): ImportPreview {
  const trades = reconstructed.map((trade, index) => previewOne(trade, index, context));

  const days = trades
    .map((trade) => trade.tradingDay)
    .filter((day): day is string => day !== null)
    .sort();

  return {
    provider: context.provider,
    providerLabel: context.providerLabel,
    parserVersion: context.parserVersion,
    timezone: context.timezone,
    accountId: context.account.id,
    accountName: context.account.name,
    file: context.file,
    fills: context.fills,
    fromTradingDay: days[0] ?? null,
    toTradingDay: days[days.length - 1] ?? null,
    trades,
    warnings: [
      ...context.warnings,
      ...reconstructed.flatMap((trade) => trade.reportedUnavailable ? [{
        line: trade.lines[0] ?? 0,
        code: trade.reportedUnavailable,
        message: trade.reportedUnavailable === "incomplete-report"
          ? `${trade.symbol}: reported P&L is incomplete and was not used. Net P&L is derived from the complete executions and fees.`
          : `${trade.symbol}: the source's reported P&L cannot be allocated across this reversal and was not used. Net P&L is derived from the complete executions and fees.`,
      }] : []),
    ],
    rowErrors: context.rowErrors,
    counts: {
      total: trades.length,
      importable: trades.filter(isImportable).length,
      alreadyImported: trades.filter((t) => t.classification.kind === "already-imported").length,
      overlapping: trades.filter((t) => t.classification.kind === "overlapping").length,
      refused: trades.filter((t) => !t.ok).length,
      reconciled: trades.filter((t) => t.reconciled).length,
      unexplained: trades.filter((t) => t.unexplained).length,
    },
  };
}

/** Only a readable, wholly new trade may be written. */
export function isImportable(trade: PreviewTrade): boolean {
  return trade.ok && trade.classification.kind === "new";
}

function previewOne(
  trade: ReconstructedTrade,
  index: number,
  context: PreviewContext,
): PreviewTrade {
  const { account } = context;

  const input: TradeInput = {
    accountId: account.id,
    market: context.instrument.market,
    symbol: trade.symbol,
    instrument: context.instrument,
    executions: trade.executions,
    reportedNetPnlMinor: trade.reportedNetPnlMinor,
    sourcePrecision: context.precision,
    source: "import",
    grouping: { strategy: "flat-to-flat", version: 1 },
  };

  const built = buildTrade(input, account, context.now ?? new Date());

  const classification = classify(trade, context.known);
  const base = {
    tradeId: trade.tradeId,
    sourceIdentities: trade.sourceIdentities,
    key: `${trade.symbol}-${index}`,
    symbol: trade.symbol,
    classification,
    fills: trade.executions.length,
    lines: trade.lines,
    reportedNetPnlMinor: trade.reportedNetPnlMinor,
    input,
  };

  if (!built.ok) {
    return {
      ...base,
      ok: false,
      problem: describeTradeFailure(built),
      direction: null, status: null, quantity: null, avgEntry: null, avgExit: null,
      openedAt: null, closedAt: null, tradingDay: null,
      feesTotalMinor: null, netPnlMinor: null, derivedNetPnlMinor: null,
      discrepancyMinor: null,
      pnlSource: "derived", pnlAdjustmentMinor: 0, pnlBoundMinor: null,
      reconciliation: null, reconciled: false, unexplained: false,
    };
  }

  const built_ = built.trade;
  const derived = built_;
  /*
   * What the exported prices alone support, recovered from the stored figures: the
   * adjustment is exactly the distance between the two, so removing it gives the other.
   */
  const derivedNetPnlMinor = derived.netPnlMinor - derived.pnlAdjustmentMinor;
  const discrepancy =
    trade.reportedNetPnlMinor === null ? null : derivedNetPnlMinor - trade.reportedNetPnlMinor;

  const reconciliation = reconcilePnl({
    derivedNetMinor: derivedNetPnlMinor,
    reportedNetMinor: trade.reportedNetPnlMinor,
    closed: derived.status === "closed",
    quantity: derived.quantity,
    instrument: context.instrument,
    currency: account.currency,
    precision: context.precision,
  });

  return {
    ...base,
    ok: true,
    problem: null,
    derivedNetPnlMinor,
    pnlSource: derived.pnlSource,
    pnlAdjustmentMinor: derived.pnlAdjustmentMinor,
    pnlBoundMinor: derived.pnlBoundMinor,
    reconciliation: reconciliation.reason,
    reconciled: derived.pnlSource === "reported",
    unexplained: reconciliation.reason === "beyond-precision-bound",
    direction: derived.direction,
    status: derived.status,
    quantity: derived.quantity,
    avgEntry: derived.avgEntry,
    avgExit: derived.avgExit,
    openedAt: derived.openedAt,
    closedAt: derived.closedAt,
    tradingDay: derived.tradingDay,
    feesTotalMinor: derived.feesTotalMinor,
    netPnlMinor: derived.netPnlMinor,
    discrepancyMinor: discrepancy,
  };
}

function classify(trade: ReconstructedTrade, known: Map<string, string>): TradeClassification {
  const claimed = known.get(`trade:${trade.tradeId}`);
  if (claimed) return { kind: "already-imported", tradeIds: [claimed] };
  const hits = trade.fingerprints.filter((print) => known.has(print));

  if (hits.length === 0) return { kind: "new" };

  if (hits.length === trade.fingerprints.length) {
    return { kind: "already-imported", tradeIds: [...new Set(hits.map((p) => known.get(p)!))] };
  }

  return {
    kind: "overlapping",
    knownFills: hits.length,
    newFills: trade.fingerprints.length - hits.length,
  };
}

/* ──────────────────────────────────────────────────────── the screen's state ───── */

/**
 * What the import screen is currently showing.
 *
 * Here rather than beside the Server Actions that produce it, for the same reason every
 * other form state in this product is: a "use server" module may export nothing but
 * async functions, because everything it exports becomes a callable endpoint. A plain
 * object among them is a build error, and the fix is not to hide the object but to put
 * it where it belonged — in the pure module that already owns these shapes.
 */
export interface ImportState {
  stage: "start" | "preview" | "done";
  message: string | null;
  diagnostics?: { code: string; message: string; line?: number; field?: string }[];
  preview: ImportPreview | null;
  /** Echoed so the confirm step reads the file under the same clock. */
  timezone: string | null;
  accountId: string | null;
  created?: number;
  skipped?: number;
  importId?: string;
}

export const EMPTY_IMPORT_STATE: ImportState = {
  stage: "start",
  message: null,
  preview: null,
  timezone: null,
  accountId: null,
};
