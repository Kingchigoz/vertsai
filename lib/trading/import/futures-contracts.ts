/*
 * Futures contracts Vertsai can price without asking the trader (King, 2026-10-16).
 *
 * Fills exports from Tradovate and NinjaTrader name the contract ("ESZ6") and its tick size, but
 * never what one tick is worth, and P&L cannot be computed without it. This is a short, checked
 * list of exchange contract specifications, not a contract database: a root that is missing here,
 * or whose tick size in the file differs from the list, stays unknown rather than guessed.
 *
 * Every value is the exchange's published minimum tick and its value in USD. Change one only
 * against the exchange's contract specification page, and add a test for it.
 */
export interface FuturesContractSpec { name: string; tickSize: string; tickValue: string; currency: "USD" }

export const FUTURES_CONTRACTS: Readonly<Record<string, FuturesContractSpec>> = Object.freeze({
  /* CME equity index */
  ES: { name: "E-mini S&P 500", tickSize: "0.25", tickValue: "12.5", currency: "USD" },
  MES: { name: "Micro E-mini S&P 500", tickSize: "0.25", tickValue: "1.25", currency: "USD" },
  NQ: { name: "E-mini Nasdaq-100", tickSize: "0.25", tickValue: "5", currency: "USD" },
  MNQ: { name: "Micro E-mini Nasdaq-100", tickSize: "0.25", tickValue: "0.5", currency: "USD" },
  RTY: { name: "E-mini Russell 2000", tickSize: "0.1", tickValue: "5", currency: "USD" },
  M2K: { name: "Micro E-mini Russell 2000", tickSize: "0.1", tickValue: "0.5", currency: "USD" },
  /* CBOT equity index */
  YM: { name: "E-mini Dow", tickSize: "1", tickValue: "5", currency: "USD" },
  MYM: { name: "Micro E-mini Dow", tickSize: "1", tickValue: "0.5", currency: "USD" },
  /* NYMEX energy */
  CL: { name: "Crude Oil", tickSize: "0.01", tickValue: "10", currency: "USD" },
  MCL: { name: "Micro WTI Crude Oil", tickSize: "0.01", tickValue: "1", currency: "USD" },
  NG: { name: "Henry Hub Natural Gas", tickSize: "0.001", tickValue: "10", currency: "USD" },
  /* COMEX metals */
  GC: { name: "Gold", tickSize: "0.1", tickValue: "10", currency: "USD" },
  MGC: { name: "Micro Gold", tickSize: "0.1", tickValue: "1", currency: "USD" },
  SI: { name: "Silver", tickSize: "0.005", tickValue: "25", currency: "USD" },
  HG: { name: "Copper", tickSize: "0.0005", tickValue: "12.5", currency: "USD" },
  /* CME FX */
  "6E": { name: "Euro FX", tickSize: "0.00005", tickValue: "6.25", currency: "USD" },
  /* CBOT grains */
  ZC: { name: "Corn", tickSize: "0.25", tickValue: "12.5", currency: "USD" },
  ZS: { name: "Soybeans", tickSize: "0.25", tickValue: "12.5", currency: "USD" },
  ZW: { name: "Chicago SRW Wheat", tickSize: "0.25", tickValue: "12.5", currency: "USD" },
  /* CME crypto */
  BTC: { name: "Bitcoin", tickSize: "5", tickValue: "25", currency: "USD" },
  MBT: { name: "Micro Bitcoin", tickSize: "5", tickValue: "0.5", currency: "USD" },
});

const MONTH_CODES: Readonly<Record<string, number>> = { F: 1, G: 2, H: 3, J: 4, K: 5, M: 6, N: 7, Q: 8, U: 9, V: 10, X: 11, Z: 12 };
const pad = (n: number) => String(n).padStart(2, "0");
const sameNumber = (a: string, b: string) => { const x = Number(a), y = Number(b); return Number.isFinite(x) && Number.isFinite(y) && x === y; };

/**
 * The contract month ("2026-12") of a contract name, or null when it cannot be read for certain.
 *
 * Accepts "ESZ6", "MNQZ26", "M2KZ6" and "MNQ 12-26", optionally followed by the fill's trading
 * date ("ESZ6 2026-10-16"). A one-digit year needs that date: a fill can only trade a contract
 * that has not expired, so the year is the first one on or after the fill's year with that last
 * digit, and a month before the fill's month is refused rather than pushed a decade ahead.
 */
export function futuresContractMonth(value: string): string | null {
  if (typeof value !== "string" || value.length > 64) return null;
  const [contract = "", reference, ...rest] = value.trim().toUpperCase().split(/\s+(?=\d{4}-\d{2}-\d{2}$)/);
  if (rest.length) return null;
  const ref = reference === undefined ? null : /^(\d{4})-(\d{2})-(\d{2})$/.exec(reference);
  if (reference !== undefined && !ref) return null;
  const dashed = /^[A-Z0-9]{1,6} (\d{2})-(\d{2})$/.exec(contract);
  if (dashed) { const month = Number(dashed[1]); return month >= 1 && month <= 12 ? `20${dashed[2]}-${pad(month)}` : null; }
  const coded = /^[A-Z0-9]+?([FGHJKMNQUVXZ])(\d{1,2})$/.exec(contract);
  if (!coded) return null;
  const month = MONTH_CODES[coded[1]!]!, digits = coded[2]!;
  if (digits.length === 2) return `20${digits}-${pad(month)}`;
  if (!ref) return null;
  const refYear = Number(ref[1]), refMonth = Number(ref[2]);
  let year = refYear - (refYear % 10) + Number(digits);
  if (year < refYear) year += 10;
  if (year === refYear && month < refMonth) return null;
  return `${year}-${pad(month)}`;
}

/**
 * What one tick of this contract is worth in USD, from the checked list. Given "ES 0.25" it also
 * requires the file's tick size to match the list. Null for a root that is not listed or a tick
 * size that disagrees, so the value is never guessed.
 */
export function futuresTickValue(value: string): string | null {
  if (typeof value !== "string" || value.length > 64) return null;
  const [root = "", tickSize, ...rest] = value.trim().toUpperCase().split(/\s+/);
  if (rest.length || !Object.hasOwn(FUTURES_CONTRACTS, root)) return null;
  const spec = FUTURES_CONTRACTS[root]!;
  if (tickSize !== undefined && !sameNumber(tickSize, spec.tickSize)) return null;
  return spec.tickValue;
}
