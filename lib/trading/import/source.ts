import type { Market } from "../markets.ts";

/**
 * What every import source looks like once Vertsai has finished reading it.
 *
 * ─── The point of this file ────────────────────────────────────────────────────────
 *
 * Trade The Pool is the first source, not the shape of the system. Its export happens
 * to be semicolon-separated, newest-first, without ids, with prices rounded to two
 * places and times in the trader's own wall clock — and not one of those facts appears
 * below. They live in its adapter, which is the only place allowed to know them.
 *
 * Everything downstream of this file — grouping, reconstruction, preview, duplicate
 * detection, persistence — is written against these types and has never heard of a
 * broker. That is what makes the second adapter a file rather than a refactor.
 *
 * ─── Why this is not the Trade domain either ───────────────────────────────────────
 *
 * A SourceExecution is a claim about something a file said. An Execution is a fact
 * Vertsai has accepted. Keeping them apart is what lets a preview be edited, a row be
 * rejected, and a raw value be quoted back in an error message — none of which the
 * canonical model should have to carry.
 */

/** One position-changing event, in Vertsai's own terms. */
export interface SourceExecution {
  /**
   * Total order within the source, ascending in true chronological order.
   *
   * Load bearing, not bookkeeping. The first real export met carried two fills in the
   * same second on opposite sides, and the file's own row order was the only thing that
   * said which came first. Ordering them the other way produced a position flip the
   * Trade domain refuses and left five hundred shares stranded open. Adapters are
   * responsible for getting this right; everything after them trusts it.
   */
  sequence: number;
  symbol: string;
  side: "buy" | "sell";
  /** Canonical decimal string, always positive. Direction lives in `side`. */
  quantity: string;
  price: string;
  /** The exact instant, ISO 8601 with an offset. Never a local wall-clock string. */
  at: string;
  /** This fill's own fee, in the account currency's minor units. Never invented. */
  feeMinor: number;
  /** The source's own execution id, where it has one. */
  externalId: string | null;
  /** The source's own order id. Provenance only — grouping never depends on it. */
  orderId: string | null;
  /** Source-reported realised net; adoption requires complete allocation and bounded reconciliation. */
  reportedPnlMinor: number | null;
  /** A broker account identifier from the file. Advisory; never routes a write. */
  sourceAccountRef: string | null;
  /** Line in the file, so an error can name it. */
  line: number;
  /** The untouched row. Retained only for rows that warn or fail. */
  raw: Record<string, string>;
}

/**
 * What a source can and cannot tell us.
 *
 * Declared rather than inferred, so the engine can warn intelligently without knowing
 * which broker it is talking about. A source with no execution ids needs a content
 * fingerprint; a source that publishes prices to two places will disagree with its own
 * P&L on cheap stock; a source with no offset in its timestamps cannot be read at all
 * until somebody says which clock it was written in.
 */
export interface SourceCapabilities {
  /** Whether a row is one fill, one order's aggregate, or a whole trade. */
  granularity: "execution" | "order" | "trade";
  executionIds: boolean;
  orderIds: boolean;
  accountRefs: boolean;
  /** Whether timestamps carry their own zone, or a zone has to be supplied. */
  time: "explicit-offset" | "requires-timezone";
  /** Decimal places the source publishes prices at; null when full precision. */
  priceScale: number | null;
  /**
   * Whether those published prices are the actual fill prices.
   *
   * False says the file rounds, which is what permits the engine to compare its own
   * arithmetic against a reported result and, within a bound it can prove, adopt the
   * source's. It permits nothing on its own: a source that publishes no realised figure,
   * or whose figures agree with ours, never reaches that comparison.
   */
  pricesAreExact: boolean;
  reportedPnl: "per-execution" | "per-trade" | "none";
  /**
   * How one row's reported figure divides when reconstruction splits that row across a
   * flip — one piece closing the old position, one opening the new.
   *
   * Declared per source because it is a claim about what that source's number means, and
   * only a source's own files can establish it. Never inferred, and never shared between
   * sources on the strength of a similar-looking column.
   *
   * "realised-net-of-row-fee": the figure is what the row realised on the quantity it
   * closed, less the row's own fee. The opening piece realised nothing, so its share is
   * minus the fee it was apportioned, and the closing piece takes the rest.
   *
   * Absent: no division is known, so none is guessed. Any trade a split row touched then
   * carries no reported figure at all — never a partial sum, which would read as a
   * disagreement with Vertsai's own arithmetic, or as grounds to adopt one.
   */
  reportedPnlSplit?: "realised-net-of-row-fee";
}

export interface SourceFile {
  name: string;
  text: string;
  bytes: number;
  /** Identifies which file this was without storing it. */
  sha256: string;
}

export interface ParseContext {
  /** Required when capabilities.time is "requires-timezone". */
  timezone: string;
  /** The currency fees and P&L are expressed in — the destination account's. */
  currency: string;
  /** Explicit user confirmation for amounts whose export omits the currency label. */
  confirmedCurrency?: string;
}

/** Something a trader should see but that did not stop the row being read. */
export interface SourceWarning {
  line: number;
  code:
    | "unknown-column"
    | "missing-fee"
    | "clock-shifted"
    | "clock-ambiguous"
    | "rounded-price"
    | "foreign-account-ref"
    | "incomplete-report"
    | "unsupported-allocation"
    | "currency-confirmed";
  message: string;
  raw?: Record<string, string>;
}

/** A row that could not be read. It is excluded and named, never guessed at. */
export interface SourceRowError {
  line: number;
  field: string;
  message: string;
  code?: "invalid-row" | "missing-fee" | "malformed-money" | "currency-mismatch";
  raw: Record<string, string>;
}

export type ParseFailure =
  | { reason: "unreadable"; message: string; code?: string; genericRouting?: {version:1; mode:"generic";provider:"trade-the-pool";variant:"desktop-without-fees"} }
  | { reason: "no-usable-rows"; errors: SourceRowError[] };

export type ParseResult =
  | {
      ok: true;
      executions: SourceExecution[];
      warnings: SourceWarning[];
      /** Rows excluded because they could not be read. The import continues without them. */
      errors: SourceRowError[];
    }
  | ({ ok: false } & ParseFailure);

export interface Detection {
  matches: boolean;
  confidence: "strong" | "weak";
  reason: string;
}

/**
 * One source Vertsai can read.
 *
 * Adapters do exactly one job: bytes to normalized executions. They never see an
 * account, never reconstruct a trade, never compute P&L and never write anything. That
 * restriction is the whole architecture — it is what keeps financial truth in one
 * deterministic place, and it is what will let an AI-suggested column mapping become
 * just another adapter without being trusted with any arithmetic.
 */
export interface ImportAdapter {
  readonly provider: string;
  readonly label: string;
  readonly parserVersion: number;
  readonly market: Market;
  readonly capabilities: SourceCapabilities;
  /** Cheap, side-effect free, and never throws. */
  detect(source: SourceFile): Detection;
  parse(source: SourceFile, context: ParseContext): ParseResult;
}
