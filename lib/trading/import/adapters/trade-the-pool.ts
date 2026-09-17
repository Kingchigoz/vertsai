import { readCsv, type CsvRow } from "../csv.ts";
import { resolveLocalInstant } from "../../local-time.ts";
import { parseUserDecimal, decimalToString } from "../../decimal.ts";
import { parseAmountToMinor } from "../../money.ts";
import type {
  Detection,
  ImportAdapter,
  ParseContext,
  ParseResult,
  SourceExecution,
  SourceRowError,
  SourceWarning,
} from "../source.ts";

/**
 * Trade The Pool — "Filled orders" export.
 *
 * ─── Everything peculiar to this broker lives here and nowhere else ────────────────
 *
 * Semicolons rather than commas. Rows newest-first. Dates as DD.MM.YYYY with two spaces
 * before the time. Money written as "-2.50 USD". A trailing delimiter producing an
 * eighth, unnamed, always-empty column. No execution id, no order id, no account
 * number. Prices rounded to two decimal places. Wall-clock times carrying no zone at
 * all.
 *
 * Not one of those facts is visible to the reconstruction engine, the preview, the
 * duplicate check or the Trade domain. They are the price of reading this one file, and
 * they are paid in this one file.
 *
 * ─── The ordering problem, which is the interesting one ────────────────────────────
 *
 * The export is newest-first, so chronological order is the file read upwards. That
 * matters more than it sounds: the sample export carried two fills of one symbol in the
 * same second on opposite sides, and the row order was the only evidence of which happened first.
 * Sorting on the timestamp alone merged two positions into one, produced a flip the
 * Trade domain refuses outright, and left five hundred shares stranded open.
 *
 * So `sequence` is assigned by walking the rows in reverse, and Execution.sequence —
 * which the derivation engine already uses to break exactly this tie — carries it the
 * rest of the way.
 *
 * ─── Why the timezone has to be given ──────────────────────────────────────────────
 *
 * "16.09.2026  08:28:50" is a wall clock with no zone attached. There is no honest way
 * to infer one from the file, and guessing moves trades onto the wrong trading day
 * without anything looking wrong. The caller supplies it, the trader confirms it, and
 * the preview keeps showing it.
 */
export const TTP_HEADER = [
  "Date/Time",
  "Symbol",
  "Side",
  "Quantity",
  "Price",
  "Execution fee",
  "Net P/L",
] as const;

/** "16.09.2026  08:28:50" — day first, and the gap between the two halves may vary. */
const TTP_DATE_TIME = /^(\d{2})\.(\d{2})\.(\d{4})\s+(\d{2}):(\d{2})(?::(\d{2}))?$/;

/** "-2.50 USD", "22.50 USD". The currency is stated and has to agree with the account. */
const TTP_MONEY = /^(-?[\d.,]+)\s*([A-Z]{3})$/;

export const tradeThePool: ImportAdapter = {
  provider: "trade-the-pool",
  label: "Trade The Pool",
  parserVersion: 1,
  market: "stocks",

  capabilities: {
    granularity: "order",
    executionIds: false,
    orderIds: false,
    accountRefs: false,
    time: "requires-timezone",
    /* Two places. On a sub-dollar stock that is a fifth of a percent, which is why the
     * preview compares our figure against theirs rather than assuming they agree. */
    priceScale: 2,
    /*
     * Not exact, and the export proves it rather than the documentation saying so. Seven
     * of the nine trades in the sample reconciled to the cent; the two that did not were
     * the only ones in a sub-dollar symbol, where a US stock may fill in hundredths of a
     * cent and two decimal places cannot record it. In one of the two the broker's figure
     * was better than ours, which no undisclosed fee could produce.
     */
    pricesAreExact: false,
    reportedPnl: "per-execution",
  },

  detect(source): Detection {
    const table = readCsv(source.text);
    if (!table.ok) return { matches: false, confidence: "weak", reason: "Not a delimited file." };

    const present = new Set(table.table.header);
    const missing = TTP_HEADER.filter((name) => !present.has(name));

    if (missing.length > 0) {
      return {
        matches: false,
        confidence: "weak",
        reason: `Missing ${missing.join(", ")}.`,
      };
    }

    /*
     * The file names neither the firm nor a version, so the header is the whole of the
     * evidence. Semicolons alongside it is the strongest signal available, and it is
     * still only a strong guess — which is what `confidence` is for.
     */
    return {
      matches: true,
      confidence: table.table.delimiter === ";" ? "strong" : "weak",
      reason: "Filled orders header.",
    };
  },

  parse(source, context): ParseResult {
    const table = readCsv(source.text);
    if (!table.ok) {
      return { ok: false, reason: "unreadable", message: describeCsvFailure(table.reason) };
    }

    const missing = TTP_HEADER.filter((name) => !table.table.header.includes(name));
    if (missing.length > 0) {
      return {
        ok: false,
        reason: "unreadable",
        message: `This file is missing the ${missing.join(", ")} column${missing.length > 1 ? "s" : ""}.`,
      };
    }

    const executions: SourceExecution[] = [];
    const warnings: SourceWarning[] = [];
    const errors: SourceRowError[] = [];

    /* Reverse: the export is newest-first, so this walks it into chronological order. */
    const chronological = [...table.table.rows].reverse();

    chronological.forEach((row, index) => {
      const parsed = readRow(row, index, context, warnings);
      if ("error" in parsed) errors.push(parsed.error);
      else executions.push(parsed.execution);
    });

    if (executions.length === 0) return { ok: false, reason: "no-usable-rows", errors };

    return { ok: true, executions, warnings, errors };
  },
};

function describeCsvFailure(reason: string): string {
  if (reason === "empty") return "That file is empty.";
  if (reason === "no-data-rows") return "That file has a header and no rows.";
  return "Vertsai could not work out how that file separates its columns.";
}

function readRow(
  row: CsvRow,
  sequence: number,
  context: ParseContext,
  warnings: SourceWarning[],
): { execution: SourceExecution } | { error: SourceRowError } {
  const fail = (field: string, message: string) => ({
    error: { line: row.line, field, message, raw: row.fields },
  });

  const stamp = TTP_DATE_TIME.exec(row.fields["Date/Time"] ?? "");
  if (!stamp) return fail("Date/Time", "The date and time could not be read.");

  const [, day, month, year, hour, minute, second] = stamp;
  const resolved = resolveLocalInstant(`${year}-${month}-${day}`, `${hour}:${minute}`, context.timezone);
  if (resolved === null) return fail("Date/Time", "That is not a real date and time.");

  /*
   * resolveLocalInstant works to the minute; the seconds are added back here so two
   * fills in the same minute keep their order and their exact instant.
   */
  const at = withSeconds(resolved.instant, Number(second ?? "0"));
  if (at === null) return fail("Date/Time", "That timestamp could not be resolved.");

  if (resolved.shifted) {
    warnings.push({
      line: row.line,
      code: "clock-shifted",
      message: `${row.fields["Date/Time"]} does not exist in ${context.timezone} — the clocks moved forward. Vertsai used the first real moment after it.`,
      raw: row.fields,
    });
  }
  if (resolved.ambiguous) {
    warnings.push({
      line: row.line,
      code: "clock-ambiguous",
      message: `${row.fields["Date/Time"]} happened twice in ${context.timezone} — the clocks went back. Vertsai used the earlier one.`,
      raw: row.fields,
    });
  }

  const symbol = (row.fields.Symbol ?? "").trim().toUpperCase();
  if (symbol === "") return fail("Symbol", "That row has no symbol.");

  const sideText = (row.fields.Side ?? "").trim().toLowerCase();
  if (sideText !== "buy" && sideText !== "sell") {
    return fail("Side", `"${row.fields.Side}" is not Buy or Sell.`);
  }

  const quantity = parseUserDecimal(row.fields.Quantity ?? "");
  if (quantity === null || quantity.units <= 0n) {
    return fail("Quantity", "The quantity must be a positive number.");
  }

  const price = parseUserDecimal(row.fields.Price ?? "");
  if (price === null || price.units < 0n) {
    return fail("Price", "The price could not be read.");
  }

  const fee = readMoney(row.fields["Execution fee"] ?? "", context.currency);
  if (fee === "mismatch") {
    return fail("Execution fee", `That fee is not in ${context.currency}.`);
  }
  if (fee === null) return fail("Execution fee", "The execution fee could not be read.");

  const reported = readMoney(row.fields["Net P/L"] ?? "", context.currency);
  if (reported === "mismatch") {
    return fail("Net P/L", `That figure is not in ${context.currency}.`);
  }

  return {
    execution: {
      sequence,
      symbol,
      side: sideText,
      quantity: decimalToString(quantity),
      price: decimalToString(price),
      at,
      /* The file writes fees as negative; a fee is a magnitude here. */
      feeMinor: Math.abs(fee),
      externalId: null,
      orderId: null,
      reportedPnlMinor: reported,
      sourceAccountRef: null,
      line: row.line,
      raw: row.fields,
    },
  };
}

/** "-2.50 USD" → minor units, or "mismatch" when it names another currency. */
function readMoney(text: string, currency: string): number | null | "mismatch" {
  const trimmed = text.trim();
  if (trimmed === "") return null;

  const match = TTP_MONEY.exec(trimmed);
  if (!match) return null;
  if (match[2] !== currency) return "mismatch";

  return parseAmountToMinor(match[1]!.replace(/,/g, ""), currency);
}

/** Puts the seconds back onto an instant resolved to the minute. */
function withSeconds(instant: string, seconds: number): string | null {
  if (!Number.isInteger(seconds) || seconds < 0 || seconds > 59) return null;
  const at = new Date(instant);
  if (Number.isNaN(at.getTime())) return null;
  return new Date(at.getTime() + seconds * 1000).toISOString();
}
