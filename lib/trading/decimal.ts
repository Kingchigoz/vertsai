/**
 * Exact decimal arithmetic for prices and quantities.
 *
 * Trade accounting cannot use JavaScript numbers. 0.1 + 0.2 is not 0.3 in binary
 * floating point, and a journal whose totals do not reconcile is worthless. The errors
 * are small individually and unbounded in aggregate, which is the worst combination:
 * nothing looks wrong until a year of trades disagrees with the broker.
 *
 * Scaled integers in a `number` do not solve it either. At nanosecond-style scale a
 * price times a quantity exceeds Number.MAX_SAFE_INTEGER on an ordinary position, and
 * the result is silently wrong rather than an error. So the representation is a native
 * BigInt with an explicit decimal scale, which is exact at any magnitude and needs no
 * dependency.
 *
 *   value = units / 10^scale
 *
 *   118.20      → { units:      11820n, scale: 2 }
 *   0.00123456  → { units:     123456n, scale: 8 }
 *   1.08453     → { units:     108453n, scale: 5 }
 *   4523.25     → { units:     452325n, scale: 2 }
 *
 * Money is NOT represented here. Money is an integer count of a currency's minor units
 * and lives in money.ts, because a currency has a fixed number of decimal places and a
 * broker settles to it exactly. Prices and quantities have no such fixed precision —
 * that is the whole distinction.
 */
export interface Decimal {
  units: bigint;
  /** Digits after the point. Always >= 0. */
  scale: number;
}

/**
 * An exact ratio used only while a calculation cannot be represented by a finite
 * decimal. Prices and quantities remain Decimal values at the storage boundary.
 */
export interface Rational {
  numerator: bigint;
  /** Always positive. */
  denominator: bigint;
}

export type RoundingMode = "half-even" | "half-up" | "trunc";

/** The most decimal places we will accept. Well beyond any real instrument. */
export const MAX_SCALE = 30;

function assertScale(scale: number): void {
  // Arithmetic products may legitimately exceed MAX_SCALE even though stored inputs
  // cannot. The caller still has to choose a finite, non-negative integer scale.
  if (!Number.isInteger(scale) || scale < 0) {
    throw new Error(`Invalid decimal scale: ${scale}`);
  }
}

/** Canonical form: optional sign, digits, optional fraction. No exponent notation. */
const CANONICAL = /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/;

/**
 * Parses a canonical decimal string.
 *
 * Deliberately strict. Exponent notation, leading plus, leading zeros, spaces, thousands
 * separators and a bare "." are all rejected rather than guessed at — this parses values
 * that will be stored and reconciled, not free text a human is typing. Input from a form
 * is normalised before it reaches here.
 */
export function parseDecimal(input: string): Decimal | null {
  if (typeof input !== "string") return null;
  const text = input.trim();
  if (!CANONICAL.test(text)) return null;

  const [whole, fraction = ""] = text.split(".");
  if (fraction.length > MAX_SCALE) return null;

  const negative = whole.startsWith("-");
  const digits = `${negative ? whole.slice(1) : whole}${fraction}`;
  const units = BigInt(digits);

  return { units: negative ? -units : units, scale: fraction.length };
}

/** Accepts looser human input — "1,234.50", " 25000 ", "+3" — then parses canonically. */
export function parseUserDecimal(input: string): Decimal | null {
  const cleaned = input.trim().replace(/[\s,_]/g, "").replace(/^\+/, "");
  if (cleaned === "") return null;

  // "  .5" and "5." are things people type; neither is canonical.
  const normalised = cleaned
    .replace(/^(-?)\./, "$10.")
    .replace(/\.$/, "")
    .replace(/^(-?)0+(\d)/, "$1$2");

  return parseDecimal(normalised);
}

export function decimalToString(value: Decimal): string {
  const negative = value.units < 0n;
  const digits = (negative ? -value.units : value.units).toString();

  if (value.scale === 0) return `${negative ? "-" : ""}${digits}`;

  const padded = digits.padStart(value.scale + 1, "0");
  const whole = padded.slice(0, padded.length - value.scale);
  const fraction = padded.slice(padded.length - value.scale);

  return `${negative ? "-" : ""}${whole}.${fraction}`;
}

/** Drops trailing fractional zeros without changing the value. */
export function normalizeDecimal(value: Decimal): Decimal {
  let { units, scale } = value;

  if (units === 0n) return { units: 0n, scale: 0 };

  while (scale > 0 && units % 10n === 0n) {
    units /= 10n;
    scale -= 1;
  }

  return { units, scale };
}

/** Raises the scale exactly. Never lowers it — that would need rounding. */
export function rescale(value: Decimal, scale: number): Decimal {
  assertScale(scale);
  if (scale < value.scale) {
    throw new Error(
      `rescale cannot reduce ${value.scale} to ${scale} without rounding; use roundDecimal`,
    );
  }
  const factor = 10n ** BigInt(scale - value.scale);
  return { units: value.units * factor, scale };
}

function align(a: Decimal, b: Decimal): [bigint, bigint, number] {
  const scale = Math.max(a.scale, b.scale);
  return [rescale(a, scale).units, rescale(b, scale).units, scale];
}

export function addDecimal(a: Decimal, b: Decimal): Decimal {
  const [x, y, scale] = align(a, b);
  return { units: x + y, scale };
}

export function subtractDecimal(a: Decimal, b: Decimal): Decimal {
  const [x, y, scale] = align(a, b);
  return { units: x - y, scale };
}

/** Exact. Scales add, so nothing is lost and nothing is rounded. */
export function multiplyDecimal(a: Decimal, b: Decimal): Decimal {
  return { units: a.units * b.units, scale: a.scale + b.scale };
}

export function negateDecimal(value: Decimal): Decimal {
  return { units: -value.units, scale: value.scale };
}

export function absDecimal(value: Decimal): Decimal {
  return { units: value.units < 0n ? -value.units : value.units, scale: value.scale };
}

/** -1, 0 or 1. */
export function compareDecimal(a: Decimal, b: Decimal): -1 | 0 | 1 {
  const [x, y] = align(a, b);
  return x < y ? -1 : x > y ? 1 : 0;
}

export function isZeroDecimal(value: Decimal): boolean {
  return value.units === 0n;
}

export function decimalSign(value: Decimal): -1 | 0 | 1 {
  return value.units < 0n ? -1 : value.units > 0n ? 1 : 0;
}

/**
 * Rounds a BigInt down by `drop` decimal digits.
 *
 * Half-even is the default everywhere money is produced. Half-up is biased: round
 * 0.005 up every time and a million small roundings drift measurably in one direction.
 * Half-even sends the exact halves alternately up and down, so the bias cancels. It is
 * what financial systems use, and it is why "banker's rounding" has that name.
 */
function roundUnits(units: bigint, drop: number, mode: RoundingMode): bigint {
  if (drop <= 0) return units;

  const divisor = 10n ** BigInt(drop);
  const negative = units < 0n;
  const magnitude = negative ? -units : units;

  const quotient = magnitude / divisor;
  const remainder = magnitude % divisor;
  const doubled = remainder * 2n;

  let carry = 0n;
  if (mode === "half-up") {
    if (doubled >= divisor) carry = 1n;
  } else if (mode === "half-even") {
    if (doubled > divisor) carry = 1n;
    else if (doubled === divisor && quotient % 2n !== 0n) carry = 1n;
  }

  const rounded = quotient + carry;
  return negative ? -rounded : rounded;
}

export function roundDecimal(
  value: Decimal,
  scale: number,
  mode: RoundingMode = "half-even",
): Decimal {
  assertScale(scale);
  if (scale >= value.scale) return rescale(value, scale);
  return { units: roundUnits(value.units, value.scale - scale, mode), scale };
}

function gcd(a: bigint, b: bigint): bigint {
  let x = a < 0n ? -a : a;
  let y = b < 0n ? -b : b;
  while (y !== 0n) [x, y] = [y, x % y];
  return x;
}

export function rational(numerator: bigint, denominator = 1n): Rational {
  if (denominator === 0n) throw new Error("Division by zero.");
  if (numerator === 0n) return { numerator: 0n, denominator: 1n };

  const negative = denominator < 0n;
  const n = negative ? -numerator : numerator;
  const d = negative ? -denominator : denominator;
  const common = gcd(n, d);
  return { numerator: n / common, denominator: d / common };
}

export function decimalToRational(value: Decimal): Rational {
  return rational(value.units, 10n ** BigInt(value.scale));
}

export function addRational(a: Rational, b: Rational): Rational {
  return rational(
    a.numerator * b.denominator + b.numerator * a.denominator,
    a.denominator * b.denominator,
  );
}

export function subtractRational(a: Rational, b: Rational): Rational {
  return rational(
    a.numerator * b.denominator - b.numerator * a.denominator,
    a.denominator * b.denominator,
  );
}

export function multiplyRational(a: Rational, b: Rational): Rational {
  return rational(a.numerator * b.numerator, a.denominator * b.denominator);
}

export function divideRational(a: Rational, b: Rational): Rational {
  if (b.numerator === 0n) throw new Error("Division by zero.");
  return rational(a.numerator * b.denominator, a.denominator * b.numerator);
}

/** Rounds an exact ratio to a finite decimal in one quotient/remainder operation. */
export function rationalToDecimal(
  value: Rational,
  scale: number,
  mode: RoundingMode = "half-even",
): Decimal {
  assertScale(scale);
  if (value.denominator <= 0n) throw new Error("Rational denominator must be positive.");

  const numerator = value.numerator * 10n ** BigInt(scale);
  const negative = numerator < 0n;
  const magnitude = negative ? -numerator : numerator;
  const quotient = magnitude / value.denominator;
  const remainder = magnitude % value.denominator;

  let carry = 0n;
  const doubled = remainder * 2n;
  if (mode === "half-up") {
    if (doubled >= value.denominator) carry = 1n;
  } else if (mode === "half-even") {
    if (doubled > value.denominator) carry = 1n;
    else if (doubled === value.denominator && quotient % 2n !== 0n) carry = 1n;
  }

  const units = quotient + carry;
  return { units: negative ? -units : units, scale };
}

/**
 * Division, which is the one operation that cannot be exact — 1/3 has no finite decimal
 * form. The caller must therefore say how many digits they want, so the rounding is a
 * decision rather than an accident.
 */
export function divideDecimal(
  a: Decimal,
  b: Decimal,
  scale: number,
  mode: RoundingMode = "half-even",
): Decimal {
  return rationalToDecimal(
    divideRational(decimalToRational(a), decimalToRational(b)),
    scale,
    mode,
  );
}

export function decimalFromInt(value: number | bigint): Decimal {
  return { units: BigInt(value), scale: 0 };
}

export const ZERO: Decimal = { units: 0n, scale: 0 };

/** True when a value has no more decimal places than an instrument allows. */
export function fitsPrecision(value: Decimal, maxScale: number): boolean {
  return normalizeDecimal(value).scale <= maxScale;
}
