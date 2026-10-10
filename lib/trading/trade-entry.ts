import type { TradingAccount } from "./accounts.ts";
import { decimalToString, parseUserDecimal } from "./decimal.ts";
import type { FinancialExecution, Execution, ExecutionSide } from "./executions.ts";
import { validatePrice, validateQuantity, type Instrument } from "./instruments.ts";
import { MARKET_SPECS, isMarket, type Market } from "./markets.ts";
import { minorToString, parseAmountToMinor } from "./money.ts";
import { isCalendarDate, isClockTime, localFieldsOf, resolveLocalInstant } from "./local-time.ts";
import { formatPrice, formatQuantity } from "./formatting.ts";
import { buildTrade, describeTradeFailure, type TradeInput, type FinancialTradeEditInput } from "./trades.ts";

/**
 * Manual entry.
 *
 * The engine takes executions. A trader takes a position and closes it. This module is
 * the whole of the distance between those two sentences, and keeping it here — pure,
 * with no Firestore and no React — is what lets the simple form, the fills editor and
 * the edit screen all produce exactly the same TradeInput.
 *
 * ─── What a trader is asked for, and what they are not ─────────────────────────────
 *
 * Simple entry asks nine things: account, market, symbol, long or short, the day, a
 * time and price in, a size, and a time and price out. Everything a trade actually is —
 * its direction, its status, its average entry, its P&L, the day it belongs to — is
 * derived from those and cannot be typed. That is not a convenience. A field a trader
 * can fill in is a field that can disagree with the fills underneath it, and Vertsai
 * would then have two answers to the same question.
 *
 * Nothing here reaches for market data. A trade that is still open has a size and an
 * entry and no P&L, because its P&L has not happened yet. Vertsai does not price open
 * positions, so it does not show a number that moves when nobody traded.
 *
 * ─── Fills ─────────────────────────────────────────────────────────────────────────
 *
 * Scaling into a position, scaling out, four partials across an afternoon: the fills
 * editor records exactly what happened and the same reducer derives the same fields
 * from it. What it will not do is accept a set of fills that sells through zero and out
 * the other side. That is two trades wearing one name, and their blended "average entry"
 * would be a number describing nothing. The refusal explains itself and leaves the rows
 * on screen for the trader to split.
 */
export type EntryMode = "simple" | "fills";

export interface FillInput {
  side: string;
  quantity: string;
  price: string;
  date: string;
  time: string;
  fee: string;
}

export interface TradeEntryInput {
  financialMode?:"preserve-unavailable";
  accountId: string;
  market: string;
  symbol: string;
  direction: string;
  mode: EntryMode;
  /**
   * A playbook setup id, or "" for none. Held as the raw submitted string like every
   * other field here: whether it names a setup this trader owns, and which revision of
   * it was in force, is resolved inside the write transaction and nowhere else.
   */
  setupId: string;

  /* Simple entry. */
  entryDate: string;
  entryTime: string;
  entryPrice: string;
  quantity: string;
  stillOpen: boolean;
  exitDate: string;
  exitTime: string;
  exitPrice: string;

  /* Fills entry. */
  fills: FillInput[];

  fees: string;
  instrument: Record<string, string>;
  notes: string;
}

export type TradeEntryErrors = Record<string, string>;

export type TradeEntryResult =
  | {
      ok: true;
      input: TradeInput;
      /** Things the trader should know but that are not mistakes — DST, mostly. */
      notices: string[];
    }
  | { ok: false; errors: TradeEntryErrors; message: string };

export const EMPTY_FILL: FillInput = {
  side: "buy",
  quantity: "",
  price: "",
  date: "",
  time: "",
  fee: "",
};

/* ──────────────────────────────────────────────── market-specific fields ───── */

/**
 * The extra fields a market needs, declared once.
 *
 * Only what the P&L actually requires. A stock needs nothing beyond its symbol, so a
 * stock trader is asked for nothing beyond its symbol — the settlement currency is the
 * account's own and is never a question. A future cannot be valued without its tick
 * size and tick value, so those are asked for and cannot be skipped.
 *
 * The form renders from this list and the parser reads from it, so a field cannot exist
 * on screen without being understood on submit.
 */
export interface InstrumentFieldSpec {
  name: string;
  label: string;
  kind: "text" | "decimal" | "date" | "month" | "select";
  required: boolean;
  hint?: string;
  placeholder?: string;
  options?: { value: string; label: string }[];
  /** "" means empty; "@currency" resolves to the account's currency. */
  initial?: string;
}

export const INSTRUMENT_FIELDS: Record<Market, InstrumentFieldSpec[]> = {
  stocks: [],
  options: [
    { name: "underlying", label: "Underlying", kind: "text", required: true, placeholder: "NVDA" },
    {
      name: "right",
      label: "Right",
      kind: "select",
      required: true,
      options: [
        { value: "call", label: "Call" },
        { value: "put", label: "Put" },
      ],
      initial: "call",
    },
    { name: "strike", label: "Strike", kind: "decimal", required: true, placeholder: "120" },
    { name: "expiry", label: "Expiry", kind: "date", required: true },
    {
      name: "multiplier",
      label: "Contract multiplier",
      kind: "decimal",
      required: true,
      initial: "100",
      hint: "Shares per contract. 100 on US equity options.",
    },
  ],
  futures: [
    { name: "root", label: "Contract root", kind: "text", required: true, placeholder: "ES" },
    { name: "contractMonth", label: "Delivery month", kind: "month", required: true },
    {
      name: "tickSize",
      label: "Tick size",
      kind: "decimal",
      required: true,
      placeholder: "0.25",
      hint: "The smallest price increment.",
    },
    {
      name: "tickValue",
      label: "Tick value",
      kind: "decimal",
      required: true,
      placeholder: "12.50",
      hint: "What one tick is worth, in the account currency.",
    },
  ],
  forex: [
    { name: "base", label: "Base currency", kind: "text", required: true, placeholder: "EUR" },
    {
      name: "quote",
      label: "Quote currency",
      kind: "text",
      required: true,
      initial: "@currency",
      hint: "P&L settles in the quote currency, so it must match the account.",
    },
    { name: "lotSize", label: "Units per lot", kind: "decimal", required: true, initial: "100000" },
    { name: "pipSize", label: "Pip size", kind: "decimal", required: true, initial: "0.0001" },
  ],
  cfds: [
    {
      name: "underlyingKind",
      label: "Underlying kind",
      kind: "text",
      required: true,
      placeholder: "Index",
      hint: "What the contract is written on: an index, a share, a commodity.",
    },
    {
      name: "underlyingSymbol",
      label: "Underlying symbol",
      kind: "text",
      required: true,
      placeholder: "US30",
    },
    {
      name: "contractSize",
      label: "Contract size",
      kind: "decimal",
      required: true,
      initial: "1",
      hint: "Value of a one-point move, per unit.",
    },
  ],
  crypto: [
    { name: "base", label: "Base asset", kind: "text", required: true, placeholder: "BTC" },
    {
      name: "quote",
      label: "Quote asset",
      kind: "text",
      required: true,
      initial: "@currency",
      hint: "P&L settles in the quote asset, so it must match the account currency.",
    },
    {
      name: "settlement",
      label: "Settlement",
      kind: "select",
      required: true,
      initial: "spot",
      options: [
        { value: "spot", label: "Spot" },
        { value: "perp", label: "Perpetual (linear)" },
      ],
    },
  ],
};

/** What a market's instrument fields start as for a given account. */
export function initialInstrumentFields(
  market: Market,
  currency: string,
): Record<string, string> {
  const values: Record<string, string> = {};
  for (const field of INSTRUMENT_FIELDS[market]) {
    values[field.name] =
      field.initial === "@currency" ? currency : (field.initial ?? "");
  }
  return values;
}

/** Assembles the union member. Validation belongs to validateInstrument, not here. */
function buildInstrument(
  market: Market,
  fields: Record<string, string>,
  currency: string,
): Instrument {
  const text = (name: string) => (fields[name] ?? "").trim();
  const upper = (name: string) => text(name).toUpperCase();
  const decimal = (name: string) => {
    const parsed = parseUserDecimal(text(name));
    return parsed === null ? text(name) : decimalToString(parsed);
  };

  switch (market) {
    case "stocks":
      return { market: "stocks", settlementCurrency: currency };
    case "options":
      return {
        market: "options",
        settlementCurrency: currency,
        underlying: upper("underlying"),
        right: text("right") === "put" ? "put" : "call",
        strike: decimal("strike"),
        expiry: text("expiry"),
        multiplier: decimal("multiplier"),
      };
    case "futures":
      return {
        market: "futures",
        settlementCurrency: currency,
        root: upper("root"),
        contractMonth: text("contractMonth"),
        tickSize: decimal("tickSize"),
        tickValue: decimal("tickValue"),
      };
    case "forex":
      return {
        market: "forex",
        base: upper("base"),
        quote: upper("quote"),
        lotSize: decimal("lotSize"),
        pipSize: decimal("pipSize"),
      };
    case "cfds":
      return {
        market: "cfds",
        settlementCurrency: currency,
        underlyingKind: text("underlyingKind"),
        underlyingSymbol: upper("underlyingSymbol"),
        contractSize: decimal("contractSize"),
      };
    case "crypto":
      return text("settlement") === "perp"
        ? {
            market: "crypto",
            base: upper("base"),
            quote: upper("quote"),
            settlement: "perp",
            pnlModel: "linear",
          }
        : {
            market: "crypto",
            base: upper("base"),
            quote: upper("quote"),
            settlement: "spot",
          };
  }
}

/* ──────────────────────────────────────────────────────────── the parser ───── */

const SYMBOL = /^[A-Za-z0-9._/-]{1,32}$/;

function canonicalQuantity(text: string, market: Market): string | null {
  const parsed = parseUserDecimal(text);
  if (parsed === null) return null;
  const canonical = decimalToString(parsed);
  return validateQuantity(canonical, market) === null ? null : canonical;
}

function canonicalPrice(text: string, market: Market): string | null {
  const parsed = parseUserDecimal(text);
  if (parsed === null) return null;
  const canonical = decimalToString(parsed);
  return validatePrice(canonical, market) === null ? null : canonical;
}

function describeDayNotice(when: ReturnType<typeof resolveLocalInstant>, label: string): string | null {
  if (!when) return null;
  if (when.shifted) {
    return `${label} does not exist on that date in this account's timezone — the clocks moved forward. It was recorded at ${when.localTime}.`;
  }
  if (when.ambiguous) {
    return `${label} occurs twice on that date — the clocks moved back. The earlier of the two was used.`;
  }
  return null;
}

export function buildTradeEntry(
  raw: TradeEntryInput,
  account: TradingAccount,
  now: Date = new Date(),
): TradeEntryResult {
  const errors: TradeEntryErrors = {};
  const notices: string[] = [];

  /*
   * The account arrives already resolved beneath the authenticated uid. What this
   * checks is whether it can hold this trade at all — an archived account and a market
   * the trader has not enabled are both refusals, never silent corrections to the
   * account. Widening an account is a deliberate edit on the account screen.
   */
  if (account.status !== "active") {
    return {
      ok: false,
      errors: { accountId: "This account is archived." },
      message:
        "This account is archived, so no new trades can be recorded against it. Restore it first.",
    };
  }

  if (!isMarket(raw.market)) {
    return {
      ok: false,
      errors: { market: "Choose a market." },
      message: "Choose a market.",
    };
  }
  const market = raw.market;
  const spec = MARKET_SPECS[market];

  if (raw.mode !== "simple" && raw.mode !== "fills") {
    errors.mode = "Choose an entry mode.";
  }

  /*
   * Simple entry needs the trader to say which side opened the position because it
   * supplies one size and two prices rather than explicit sides. Every Fill already
   * supplies those sides; validating the absent radio value there would make a valid
   * Sell → Buy short impossible to save. Direction remains absent from TradeInput and
   * is derived by buildTrade from the ordered executions below.
   */
  if (
    raw.mode === "simple" &&
    raw.direction !== "long" &&
    raw.direction !== "short"
  ) {
    errors.direction = "Choose long or short.";
  }

  if (!account.markets.includes(market)) {
    const message = `${spec.label} is not enabled on ${account.name}. Add it to the account first — Vertsai will not change an account's markets to make a trade fit.`;
    return { ok: false, errors: { market: message }, message };
  }

  const symbol = raw.symbol.trim();
  if (!SYMBOL.test(symbol)) {
    errors.symbol = "Up to 32 letters, digits, dot, dash, slash or underscore.";
  }

  for (const field of INSTRUMENT_FIELDS[market]) {
    const value = (raw.instrument[field.name] ?? "").trim();
    if (field.required && value === "") {
      errors[`instrument.${field.name}`] = `${field.label} is required.`;
    }
    if (
      field.kind === "select" &&
      value !== "" &&
      !field.options?.some((option) => option.value === value)
    ) {
      errors[`instrument.${field.name}`] = `Choose a valid ${field.label.toLowerCase()}.`;
    }
  }

  const feesMinor =
    raw.fees.trim() === "" ? 0 : parseAmountToMinor(raw.fees, account.currency);
  if (feesMinor === null) {
    errors.fees = `Enter an amount in ${account.currency}, or leave it blank.`;
  }

  const executions =
    raw.mode === "fills"
      ? readFills(raw, market, account, errors, notices)
      : readSimple(raw, market, account, errors, notices);

  if (Object.keys(errors).length > 0) {
    return { ok: false, errors, message: "Check the highlighted fields." };
  }

  const notes = raw.notes.trim();

  const input: TradeInput = {
    accountId: account.id,
    /*
     * Passed through unvalidated on purpose. The repository resolves it beneath the
     * authenticated uid, so a setup belonging to somebody else is not at that path and
     * simply does not exist — a check here would be a second, weaker copy of that.
     */
    setupId: raw.setupId.trim() === "" ? null : raw.setupId.trim(),
    market,
    symbol,
    instrument: buildInstrument(market, raw.instrument, account.currency),
    executions: executions ?? [],
    otherFeesMinor: feesMinor ?? 0,
    // Always present, so clearing the box clears the note rather than keeping the old one.
    journal: { notes: notes === "" ? null : notes },
    source: "manual",
    grouping: { strategy: "manual", version: 1 },
  };

  /*
   * Built here as well as in the repository. The repository's build is the authority —
   * it runs inside the transaction against the account it re-reads — but running it now
   * means a position flip or an impossible instrument is explained on the form the
   * trader is looking at, with their rows still in front of them, instead of arriving
   * as a thrown error after a round trip.
   */
  const built = buildTrade(input, account, now);
  if (!built.ok) {
    const message = describeTradeFailure(built);
    if (built.reason === "invalid-instrument") {
      return {
        ok: false,
        errors: Object.fromEntries(
          built.issues.map((issue) => {
            const label = INSTRUMENT_FIELDS[market].find(
              (field) => field.name === issue.field,
            )?.label;
            return [
              `instrument.${issue.field}`,
              label ? issue.message.replace(issue.field, label) : issue.message,
            ];
          }),
        ),
        message: "Check the highlighted fields.",
      };
    }
    const field =
      built.reason === "invalid-symbol"
        ? "symbol"
        : built.reason === "market-not-on-account"
          ? "market"
          : built.reason === "invalid-fees"
            ? "fees"
            : null;
    return { ok: false, errors: field ? { [field]: message } : {}, message };
  }

  return { ok: true, input, notices };
}

/** Entry, size, exit. The two fills a trade has when nothing complicated happened. */
function readSimple(
  raw: TradeEntryInput,
  market: Market,
  account: TradingAccount,
  errors: TradeEntryErrors,
  notices: string[],
): Execution[] | null {
  const long = raw.direction === "long";
  const openSide: ExecutionSide = long ? "buy" : "sell";
  const closeSide: ExecutionSide = long ? "sell" : "buy";

  const quantity = canonicalQuantity(raw.quantity, market);
  if (quantity === null) {
    errors.quantity = raw.quantity.trim() === ""
      ? "Size is required."
      : `Enter a positive size in ${MARKET_SPECS[market].quantityUnit}, to at most ${MARKET_SPECS[market].quantityScale} decimal places.`;
  }

  const entryPrice = canonicalPrice(raw.entryPrice, market);
  if (entryPrice === null) {
    errors.entryPrice = raw.entryPrice.trim() === ""
      ? "Entry price is required."
      : `Enter a price to at most ${MARKET_SPECS[market].priceScale} decimal places.`;
  }

  const missingEntryDate = raw.entryDate.trim() === "";
  const missingEntryTime = raw.entryTime.trim() === "";
  const entry = resolveLocalInstant(raw.entryDate, raw.entryTime, account.timezone);
  if (entry === null) {
    // Pointed at whichever box is actually wrong, not at the pair.
    if (!isCalendarDate(raw.entryDate)) {
      errors.entryDate = missingEntryDate ? "Entry date is required." : "Enter a valid entry date.";
    }
    if (!isClockTime(raw.entryTime)) {
      errors.entryTime = missingEntryTime ? "Entry time is required." : "Enter a valid entry time.";
    }
  }
  const entryNotice = describeDayNotice(entry, "The entry time");
  if (entryNotice) notices.push(entryNotice);

  const executions: Execution[] = [];
  if (quantity && entryPrice && entry) {
    executions.push({
      sequence: 0,
      side: openSide,
      quantity,
      price: entryPrice,
      at: entry.instant,
      feeMinor: 0,
      externalId: null,
      fingerprint: null,
    });
  }

  if (raw.stillOpen) return executions;

  const exitPrice = canonicalPrice(raw.exitPrice, market);
  if (exitPrice === null) {
    errors.exitPrice = raw.exitPrice.trim() === ""
      ? "Exit price is required."
      : `Enter a price to at most ${MARKET_SPECS[market].priceScale} decimal places.`;
  }

  // An exit on the same day is the common case, so the date is optional and inherited.
  const exitDate = raw.exitDate.trim() === "" ? raw.entryDate : raw.exitDate;
  const missingExitTime = raw.exitTime.trim() === "";
  const exit = resolveLocalInstant(exitDate, raw.exitTime, account.timezone);
  if (exit === null) {
    /* A blank exit date inherits the entry date, so it is not a second invalid field. */
    if (raw.exitDate.trim() !== "" && !isCalendarDate(raw.exitDate)) {
      errors.exitDate = "Enter a valid exit date.";
    }
    if (!isClockTime(raw.exitTime)) {
      errors.exitTime = missingExitTime ? "Exit time is required." : "Enter a valid exit time.";
    }
  }
  const exitNotice = describeDayNotice(exit, "The exit time");
  if (exitNotice) notices.push(exitNotice);

  /*
   * Fills are ordered by their instants, so an exit recorded before its entry would not
   * be an out-of-order pair — it would be a short where the trader said long. Refused
   * rather than reordered.
   */
  if (entry && exit && Date.parse(exit.instant) < Date.parse(entry.instant)) {
    errors.exitTime = "The exit is before the entry.";
  }

  if (quantity && exitPrice && exit) {
    executions.push({
      sequence: 1,
      side: closeSide,
      quantity,
      price: exitPrice,
      at: exit.instant,
      feeMinor: 0,
      externalId: null,
      fingerprint: null,
    });
  }

  return executions;
}

/** Every fill, exactly as it happened. */
function readFills(
  raw: TradeEntryInput,
  market: Market,
  account: TradingAccount,
  errors: TradeEntryErrors,
  notices: string[],
): Execution[] | null {
  /*
   * The row number a trader sees is carried the whole way through. Blank rows are
   * dropped and the rest are reordered below, so without it an error about row 4 would
   * be highlighted on row 2 — and the trader would "fix" a value that was never wrong.
   */
  const rows = raw.fills
    .map((fill, row) => ({ fill, row }))
    .filter(
      ({ fill }) =>
        fill.quantity.trim() !== "" ||
        fill.price.trim() !== "" ||
        fill.date.trim() !== "" ||
        fill.time.trim() !== "",
    );

  if (rows.length === 0) {
    if (raw.fills.length === 0) {
      errors["fills"] = "Add at least one fill.";
    } else {
      errors["fills.0.quantity"] = "Size is required.";
      errors["fills.0.price"] = "Price is required.";
      errors["fills.0.date"] = "Date is required.";
      errors["fills.0.time"] = "Time is required.";
    }
    return null;
  }

  /*
   * Each row is resolved to an instant first, then ordered by it, and only then given a
   * sequence. Ordering on the typed text instead would compare wall clocks across
   * different UTC offsets — two fills either side of a daylight-saving change would sort
   * an hour wrong — and ordering after assigning sequences would make the sequence
   * describe the order the rows were typed rather than the order they happened.
   *
   * Rows resolving to the same instant keep the order they were entered in, which is
   * exactly what `sequence` then makes permanent.
   */
  const resolved = rows.map(({ fill, row }) => ({
    fill,
    row,
    when: resolveLocalInstant(fill.date, fill.time, account.timezone),
  }));

  resolved.sort((a, b) => {
    if (!a.when || !b.when) return a.row - b.row;
    return (Date.parse(a.when.instant) - Date.parse(b.when.instant)) || (a.row - b.row);
  });

  const executions: Execution[] = [];

  resolved.forEach(({ fill, row, when }, position) => {
    const at = `fills.${row}`;

    if (fill.side !== "buy" && fill.side !== "sell") {
      errors[`${at}.side`] = "Buy or sell.";
    }

    const quantity = canonicalQuantity(fill.quantity, market);
    if (quantity === null) {
      errors[`${at}.quantity`] = fill.quantity.trim() === ""
        ? "Size is required."
        : "Enter a positive size within this market's precision.";
    }

    const price = canonicalPrice(fill.price, market);
    if (price === null) {
      errors[`${at}.price`] = fill.price.trim() === ""
        ? "Price is required."
        : "Enter a price within this market's precision.";
    }

    const missingDate = fill.date.trim() === "";
    const missingTime = fill.time.trim() === "";
    if (when === null) {
      if (!isCalendarDate(fill.date)) {
        errors[`${at}.date`] = missingDate ? "Date is required." : "Enter a valid date.";
      }
      if (!isClockTime(fill.time)) {
        errors[`${at}.time`] = missingTime ? "Time is required." : "Enter a valid time.";
      }
    }
    const notice = describeDayNotice(when, `Fill ${row + 1}'s time`);
    if (notice) notices.push(notice);

    const feeMinor =
      fill.fee.trim() === "" ? 0 : parseAmountToMinor(fill.fee, account.currency);
    if (feeMinor === null) errors[`${at}.fee`] = `An amount in ${account.currency}.`;

    if (quantity && price && when && feeMinor !== null) {
      executions.push({
        sequence: position,
        side: fill.side as ExecutionSide,
        quantity,
        price,
        at: when.instant,
        feeMinor,
        externalId: null,
        fingerprint: null,
      });
    }
  });

  return executions;
}

/* ────────────────────────────────────────────────────── back to the form ───── */

export interface TradeFormState {
  errors: TradeEntryErrors;
  message: string | null;
  /** Non-blocking things the trader should know, shown after a successful save. */
  notices?: string[];
  /**
   * The trade moved underneath this form. The only safe action is to reload, so the
   * form says that rather than offering a Save that would overwrite somebody's work.
   */
  conflict?: boolean;
}

export const EMPTY_TRADE_FORM_STATE: TradeFormState = { errors: {}, message: null };

/**
 * An existing trade, back in the shape the form renders.
 *
 * Edit reuses the entry form rather than owning a second one, so there is exactly one
 * definition of what a trade may be entered as. Anything the form cannot express — the
 * averages, the P&L, the trading day — is not here, because it is not editable: it is
 * recomputed from the fills every time they change.
 *
 * A trade opens in simple mode only when it genuinely is simple: one fill in, at most
 * one fill out, matching sizes and no per-fill commission. Everything else opens in the
 * fills editor, because rendering it as an entry and an exit would hide fills the
 * trader would then unknowingly discard on save.
 */
export function tradeToEntryInput(
  trade: {
    accountId: string;
    market: Market;
    symbol: string;
    instrument: Instrument;
    direction: string;
    executions: readonly FinancialExecution[];
    otherFeesMinor: number|null;
    financial?:unknown;
    journal: { notes: string | null };
    setup?: { setupId: string } | null;
  },
  timezone: string,
  currency: string,
): TradeEntryInput {
  const fills = [...trade.executions]
    .sort((a, b) => (Date.parse(a.at) - Date.parse(b.at)) || a.sequence - b.sequence)
    .map((execution) => {
      const local = localFieldsOf(execution.at, timezone);
      return {
        side: execution.side,
        quantity: formatQuantity(execution.quantity),
        price: formatPrice(execution.price, trade.market, trade.instrument),
        date: local.date,
        time: local.time,
        fee: execution.feeMinor===null || execution.feeMinor===0&&!trade.financial ? "" : minorToString(execution.feeMinor, currency),
      };
    });

  const opens = fills.filter((fill) => (fill.side === "buy") === (trade.direction === "long"));
  const closes = fills.filter((fill) => (fill.side === "buy") !== (trade.direction === "long"));

  const simple =
    !trade.financial && opens.length === 1 &&
    closes.length <= 1 &&
    (closes.length === 0 || closes[0].quantity === opens[0].quantity) &&
    trade.executions.every((execution) => execution.feeMinor === 0);

  return {
    accountId: trade.accountId,
    // Whatever it is filed under now, archived or not. Editing a trade must not quietly
    // unfile it, and the picker is what decides whether it may be chosen again.
    setupId: trade.setup?.setupId ?? "",
    market: trade.market,
    symbol: trade.symbol,
    direction: trade.direction === "short" ? "short" : "long",
    mode: simple ? "simple" : "fills",

    entryDate: simple ? opens[0].date : "",
    entryTime: simple ? opens[0].time : "",
    entryPrice: simple ? opens[0].price : "",
    quantity: simple ? opens[0].quantity : "",
    stillOpen: simple && closes.length === 0,
    exitDate: simple && closes.length === 1 ? closes[0].date : "",
    exitTime: simple && closes.length === 1 ? closes[0].time : "",
    exitPrice: simple && closes.length === 1 ? closes[0].price : "",

    fills,

    fees: trade.otherFeesMinor===null || trade.otherFeesMinor===0&&!trade.financial ? "" : minorToString(trade.otherFeesMinor, currency),
    ...(trade.financial?{financialMode:"preserve-unavailable" as const}:{}),
    instrument: instrumentToFields(trade.instrument),
    notes: trade.journal.notes ?? "",
  };
}

/** The inverse of buildInstrument: the union member back as flat form values. */
export function instrumentToFields(instrument: Instrument): Record<string, string> {
  const values: Record<string, string> = {};
  for (const field of INSTRUMENT_FIELDS[instrument.market]) {
    const value = (instrument as unknown as Record<string, unknown>)[field.name];
    values[field.name] = typeof value === "string" ? value : "";
  }
  return values;
}

/** A blank form for a given account and market. */
export function emptyTradeEntry(
  accountId: string,
  market: Market,
  currency: string,
): TradeEntryInput {
  return {
    accountId,
    setupId: "",
    market,
    symbol: "",
    direction: "long",
    mode: "simple",
    entryDate: "",
    entryTime: "",
    entryPrice: "",
    quantity: "",
    stillOpen: false,
    exitDate: "",
    exitTime: "",
    exitPrice: "",
    fills: [{ ...EMPTY_FILL }, { ...EMPTY_FILL, side: "sell" }],
    fees: "",
    instrument: initialInstrumentFields(market, currency),
    notes: "",
  };
}

/** Financial edits preserve empty cost fields; the legacy constructor is never the persisted authority. */
export function buildFinancialTradeEditEntry(raw:TradeEntryInput,account:TradingAccount,now=new Date()):({ok:true;input:FinancialTradeEditInput;notices:string[]}|Extract<TradeEntryResult,{ok:false}>) {
 if(raw.financialMode!=="preserve-unavailable"||raw.mode!=="fills")return {ok:false,errors:{fills:"Use the fills editor to preserve unavailable source costs."},message:"Financial editing mode is required."};
 const parsed=buildTradeEntry(raw,account,now);if(!parsed.ok)return parsed;
 const active=raw.fills.map((fill,row)=>({fill,row,when:resolveLocalInstant(fill.date,fill.time,account.timezone)})).filter(({fill})=>fill.quantity.trim()!==""||fill.price.trim()!==""||fill.date.trim()!==""||fill.time.trim()!=="").sort((a,b)=>!a.when||!b.when?a.row-b.row:Date.parse(a.when.instant)-Date.parse(b.when.instant)||a.row-b.row);
 const executions=parsed.input.executions.map((e,index)=>({...e,feeMinor:active[index].fill.fee.trim()===""?null:e.feeMinor}));
 return {...parsed,input:{...parsed.input,executions,otherFeesMinor:raw.fees.trim()===""?null:parsed.input.otherFeesMinor??0,financialMode:"preserve-unavailable"}};
}
