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
 * ─── Two verified variants of the same export ──────────────────────────────────────
 *
 * The web platform's export is the one above. The desktop platform writes the same
 * activity rows with a byte-order mark, its columns in another order, quantities with a
 * thousands separator, and times as "2026-09-23 8:16:53 AM" — all of which this reads.
 * It also leaves out the Execution fee column entirely, which is the one difference that
 * is not formatting: see requireFees.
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
/**
 * The columns that say a file is this export. Every variant verified so far has all six,
 * under exactly these names, whatever order it puts them in.
 */
export const TTP_IDENTITY = [
  "Date/Time",
  "Symbol",
  "Side",
  "Quantity",
  "Price",
  "Net P/L",
] as const;

/** The column one variant omits, and without which nothing can be imported. */
export const TTP_FEE = "Execution fee";

/** Everything a file must carry to be read. */
export const TTP_HEADER = [...TTP_IDENTITY, TTP_FEE] as const;

/**
 * The desktop export's header, exactly as verified: these six, in this order, and
 * nothing else beyond the trailing delimiter's empty column.
 *
 * Recognised only in this exact form. It is recognised at all so that the trader can be
 * told the real reason it cannot be imported; it is recognised this narrowly so that
 * dropping the fee from the signature does not turn "has these six names somewhere" into
 * a way of being taken for this broker.
 */
export const TTP_DESKTOP_WITHOUT_FEES = [
  "Date/Time",
  "Symbol",
  "Side",
  "Quantity",
  "Net P/L",
  "Price",
] as const;

/** "16.09.2026  08:28:50" — web. Day first, and the gap between the halves may vary. */
const TTP_WEB_STAMP = /^(\d{2})\.(\d{2})\.(\d{4})\s+(\d{2}):(\d{2})(?::(\d{2}))?$/;

/** "2026-09-23 8:16:53 AM" — desktop. Year first, a twelve-hour clock, seconds always. */
const TTP_DESKTOP_STAMP = /^(\d{4})-(\d{2})-(\d{2}) (\d{1,2}):(\d{2}):(\d{2}) (AM|PM)$/;

/** "-2.50 USD", "22.50 USD". The currency is stated and has to agree with the account. */
const TTP_MONEY = /^(-?[\d.,]+)\s*([A-Z]{3})$/;
const BARE_MONEY = /^-?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/;

export const tradeThePool: ImportAdapter = {
  provider: "trade-the-pool",
  label: "Trade The Pool",
  /*
   * 2: the same rows read the same way, but what an import makes of them changed. A row
   * that crosses through flat used to have its reported P&L counted in both trades it
   * touched, which could store an adopted figure that was wrong and flag a false
   * disagreement; it is now divided between them (reportedPnlSplit below). The version is
   * recorded only on the import record, as provenance — it takes no part in any
   * fingerprint or trade id, so a file imported under 1 is still recognised under 2 and
   * nothing already stored is touched.
   * 3: explicitly confirmed currency-less money is supported; incomplete reported totals
   * are withheld. Identities remain independent of parser version.
   */
  parserVersion: 3,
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
    /*
     * Verified row by row against a real export: every row that opened a position
     * reported exactly minus its own fee, and every row that closed one reported what it
     * realised on the closed quantity less its own fee. So a row split across a flip
     * divides by that rule. A statement about this broker's number, not a general one —
     * another source has to verify its own before it may declare the same.
     */
    reportedPnlSplit: "realised-net-of-row-fee",
  },

  detect(source): Detection {
    const table = readCsv(source.text);
    if (!table.ok) return { matches: false, confidence: "weak", reason: "Not a delimited file." };

    const header = table.table.header;
    const present = new Set(header);
    /*
     * The file names neither the firm nor a version, so the header is the whole of the
     * evidence. Semicolons alongside it is the strongest signal available, and it is
     * still only a strong guess — which is what `confidence` is for.
     */
    const confidence = table.table.delimiter === ";" ? "strong" : "weak";

    /* The full header, in any order: the web export, and anything carrying all of it. */
    if (TTP_HEADER.every((name) => present.has(name))) {
      return { matches: true, confidence, reason: "Filled orders header." };
    }

    /*
     * The desktop export, which has no fee column — recognised only in its exact verified
     * form, so the trader is told the real reason it cannot be imported rather than that
     * the format is unknown. Recognising it is not accepting it: parse refuses it by name.
     */
    const named = header.filter((name) => name !== "");
    if (
      named.length === TTP_DESKTOP_WITHOUT_FEES.length &&
      TTP_DESKTOP_WITHOUT_FEES.every((name, index) => named[index] === name)
    ) {
      return { matches: true, confidence, reason: "Filled orders header, without execution fees." };
    }

    const missing = TTP_HEADER.filter((name) => !present.has(name));
    return { matches: false, confidence: "weak", reason: `Missing ${missing.join(", ")}.` };
  },

  parse(source, context): ParseResult {
    const table = readCsv(source.text);
    if (!table.ok) {
      return { ok: false, reason: "unreadable", message: describeCsvFailure(table.reason) };
    }

    const withoutFees = requireFees(table.table.header);
    if (withoutFees) return withoutFees;

    const missing = TTP_HEADER.filter((name) => !table.table.header.includes(name));
    if (missing.length > 0) {
      return {
        ok: false,
        reason: "unreadable",
        message: `This file is missing the ${missing.join(", ")} column${missing.length > 1 ? "s" : ""}.`,
      };
    }

    // The verified currency-less web export has the same strict header signature.
    // A destination account is not evidence of the source currency: ask explicitly.
    const bareAmounts = table.table.rows.some((row) =>
      ["Execution fee", "Net P/L"].some((field) => BARE_MONEY.test(row.fields[field] ?? "")),
    );
    if (bareAmounts && context.confirmedCurrency !== context.currency) {
      return {
        ok: false, reason: "unreadable", code: "currency-required",
        message: `This export has amounts without currency labels. Confirm that they are in ${context.currency}, or select the correct account.`,
      };
    }

    const executions: SourceExecution[] = [];
    const warnings: SourceWarning[] = bareAmounts ? [{
      line: 0, code: "currency-confirmed",
      message: `Amounts without currency labels were explicitly confirmed as ${context.currency}.`,
    }] : [];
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

/**
 * Refuses an export that carries no fees, and says so.
 *
 * ─── Why this is a refusal and not a zero ──────────────────────────────────────────
 *
 * Every fill has a fee field downstream, and it is a number: there is no way, anywhere
 * between here and the stored trade, to say "not supplied". Writing zero would therefore
 * not mean "unknown" — it would mean "free", and every trade from the file would carry a
 * net P&L better than the one the trader actually had, with nothing on it to say so. The
 * matching web export of the same afternoon proves those fills were not free.
 *
 * Nor can the fees be worked back out. The file's Net P/L is net of each row's fee, so an
 * opening row's fee is exactly minus its figure — but a closing row's is its realised
 * gross less its figure, and that gross can only be computed from prices published to two
 * places, so it is out by up to the rounding. Some fees would be exact and some would be
 * estimates, with nothing to tell them apart.
 *
 * Until the model can carry an unknown fee as unknown, the honest answer is to name what
 * is missing and where a complete export comes from.
 */
function requireFees(header: readonly string[]): ParseResult | null {
  const hasIdentity = TTP_IDENTITY.every((name) => header.includes(name));
  if (!hasIdentity || header.includes(TTP_FEE)) return null;
  const named=header.filter(name=>name!=="");
  const desktop=named.length===TTP_DESKTOP_WITHOUT_FEES.length&&TTP_DESKTOP_WITHOUT_FEES.every((name,index)=>named[index]===name);
  if(!desktop)return {ok:false,reason:"unreadable",code:"missing-fee",message:"This unverified Trade The Pool export has no Execution fee column. Use a verified web export or explicitly map an unknown CSV in generic review."};

  return {
    ok: false,
    reason: "unreadable",
    code: "generic-review-required",
    genericRouting:{version:1,mode:"generic",provider:"trade-the-pool",variant:"desktop-without-fees"},
    message:
      "This Trade The Pool export has no Execution fee column. Use Generic CSV to save the source once, review its mapping and financial meanings, and explicitly acknowledge unavailable costs. " +
      "Fees remain unavailable; they are never treated as zero.",
  };
}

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
  const fail = (field: string, message: string, code: SourceRowError["code"] = "invalid-row") => ({
    error: { line: row.line, field, message, code, raw: row.fields },
  });

  const stamp = readTtpWallClock(row.fields["Date/Time"] ?? "");
  if (!stamp) return fail("Date/Time", "The date and time could not be read.");

  const resolved = resolveLocalInstant(stamp.date, stamp.time, context.timezone);
  if (resolved === null) return fail("Date/Time", "That is not a real date and time.");

  /*
   * resolveLocalInstant works to the minute; the seconds are added back here so two
   * fills in the same minute keep their order and their exact instant.
   */
  const at = withSeconds(resolved.instant, stamp.second);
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

  const fee = readMoney(row.fields["Execution fee"] ?? "", context);
  if (fee === "mismatch") {
    return fail("Execution fee", `That fee is not in ${context.currency}.`, "currency-mismatch");
  }
  if (fee === null) return (row.fields["Execution fee"] ?? "").trim() === ""
    ? fail("Execution fee", "The execution fee is missing; unknown fees cannot be imported.", "missing-fee")
    : fail("Execution fee", "The execution fee is malformed.", "malformed-money");

  const reportedText = row.fields["Net P/L"] ?? "";
  const reported = readMoney(reportedText, context);
  if (reported === "mismatch") {
    return fail("Net P/L", `That figure is not in ${context.currency}.`, "currency-mismatch");
  }
  if (reported === null && reportedText.trim() !== "") {
    return fail("Net P/L", "The reported Net P/L is malformed.", "malformed-money");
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
function readMoney(text: string, context: ParseContext): number | null | "mismatch" {
  const { currency } = context;
  const trimmed = text.trim();
  if (trimmed === "") return null;

  const match = TTP_MONEY.exec(trimmed);
  if (!match) {
    return context.confirmedCurrency === currency && BARE_MONEY.test(trimmed)
      ? parseAmountToMinor(trimmed.replace(/,/g, ""), currency)
      : null;
  }
  if (match[2] !== currency) return "mismatch";
  if (!BARE_MONEY.test(match[1]!)) return null;

  return parseAmountToMinor(match[1]!.replace(/,/g, ""), currency);
}

/** A wall-clock reading from the file, before any timezone has been applied. */
export interface TtpWallClock {
  /** YYYY-MM-DD. Shaped, not yet checked against the calendar — resolveLocalInstant does that. */
  date: string;
  /** HH:mm on a twenty-four-hour clock. */
  time: string;
  second: number;
}

/**
 * Either verified way this export writes a moment, and nothing else.
 *
 * Two explicit shapes rather than Date.parse. A general parser would accept this file and
 * a great many that only resemble it, reading "03.04" as March or April depending on
 * where it ran, and supplying a timezone of its own when the file has none. Here the
 * shape decides the meaning, and a stamp in any other shape is an error on its row.
 *
 * The twelve-hour clock is converted with its two edges stated rather than assumed:
 * 12:xx AM is the first hour of the day and 12:xx PM is noon. An hour of 0 or above 12
 * is not a twelve-hour reading, so it is refused rather than wrapped.
 */
export function readTtpWallClock(text: string): TtpWallClock | null {
  const web = TTP_WEB_STAMP.exec(text);
  if (web) {
    const [, day, month, year, hour, minute, second] = web;
    return { date: `${year}-${month}-${day}`, time: `${hour}:${minute}`, second: Number(second ?? "0") };
  }

  const desktop = TTP_DESKTOP_STAMP.exec(text);
  if (desktop) {
    const [, year, month, day, hourText, minute, second, meridiem] = desktop;
    const hour12 = Number(hourText);
    if (hour12 < 1 || hour12 > 12) return null;
    const hour = (hour12 % 12) + (meridiem === "PM" ? 12 : 0);
    return {
      date: `${year}-${month}-${day}`,
      time: `${String(hour).padStart(2, "0")}:${minute}`,
      second: Number(second),
    };
  }

  return null;
}

/** Puts the seconds back onto an instant resolved to the minute. */
function withSeconds(instant: string, seconds: number): string | null {
  if (!Number.isInteger(seconds) || seconds < 0 || seconds > 59) return null;
  const at = new Date(instant);
  if (Number.isNaN(at.getTime())) return null;
  return new Date(at.getTime() + seconds * 1000).toISOString();
}
