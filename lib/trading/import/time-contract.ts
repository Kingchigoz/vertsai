import { hasOnlyKeys, inspectBoundedJson, PHASE_2_RUNTIME_LIMITS } from "./contract-runtime.ts";

export const MAX_TIMESTAMP_FRACTION_DIGITS = 9;
export const CANONICAL_TIME_MIN = "0001-01-01T00:00:00.000000000Z";
export const CANONICAL_TIME_MAX = "9999-12-31T23:59:59.999999999Z";
const MIN_EPOCH_NS = -62_135_596_800_000_000_000n;
const MAX_EPOCH_NS = 253_402_300_799_999_999_999n;

export interface LocalDateTimeParts { year: number; month: number; day: number; hour: number; minute: number; second: number; fraction?: string }
export type CanonicalTimestampSource =
  | { kind: "offset"; original: string; timezone: null; offsetMinutes: number; fold: null }
  | { kind: "local"; local: LocalDateTimeParts; timezone: string; offsetMinutes: number; fold: "earlier" | "later" | null }
  | { kind: "epoch"; original: string; unit: "seconds" | "milliseconds" | "microseconds" | "nanoseconds"; timezone: null; offsetMinutes: null; fold: null };
export interface CanonicalTimestamp { instant: string; epochNanoseconds: string; precision: "second" | "millisecond" | "microsecond" | "nanosecond"; source: CanonicalTimestampSource }
export type CanonicalTimeInput =
  | { kind: "offset"; value: string }
  | { kind: "local"; value: LocalDateTimeParts; timezone: string; fold?: "earlier" | "later" }
  | { kind: "epoch"; value: string; unit: "seconds" | "milliseconds" | "microseconds" | "nanoseconds" };
export type TimeResolution =
  | { ok: true; value: CanonicalTimestamp }
  | { ok: false; code: "timestamp-invalid" | "timezone-invalid" | "timezone-required" | "timezone-offset-unsupported" | "local-time-ambiguous" | "local-time-nonexistent" | "resource-limit"; message: string; candidates?: readonly string[] };

const OFFSET_TIMESTAMP = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?(Z|[+-]\d{2}:\d{2})$/;
const INTEGER = /^-?(?:0|[1-9]\d*)$/;

function utcMs(parts: Pick<LocalDateTimeParts, "year" | "month" | "day" | "hour" | "minute" | "second">): number {
  const date = new Date(0);
  date.setUTCFullYear(parts.year, parts.month - 1, parts.day);
  date.setUTCHours(parts.hour, parts.minute, parts.second, 0);
  return date.getTime();
}
function validParts(parts: LocalDateTimeParts): boolean {
  const { year, month, day, hour, minute, second, fraction = "" } = parts;
  if (!Number.isInteger(year) || year < 1 || year > 9999 || !Number.isInteger(month) || month < 1 || month > 12 || !Number.isInteger(day) || day < 1 || day > 31) return false;
  if (!Number.isInteger(hour) || hour < 0 || hour > 23 || !Number.isInteger(minute) || minute < 0 || minute > 59 || !Number.isInteger(second) || second < 0 || second > 59 || typeof fraction !== "string" || !/^\d{0,9}$/.test(fraction)) return false;
  const date = new Date(utcMs(parts));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day && date.getUTCHours() === hour && date.getUTCMinutes() === minute && date.getUTCSeconds() === second;
}
function precisionOf(digits: number): CanonicalTimestamp["precision"] { return digits === 0 ? "second" : digits <= 3 ? "millisecond" : digits <= 6 ? "microsecond" : "nanosecond" }
function floorDiv(value: bigint, divisor: bigint): bigint { const quotient = value / divisor; return value < 0n && value % divisor !== 0n ? quotient - 1n : quotient }
function formatInstant(epochNanoseconds: bigint, fractionDigits: number): string | null {
  if (epochNanoseconds < MIN_EPOCH_NS || epochNanoseconds > MAX_EPOCH_NS) return null;
  const second = floorDiv(epochNanoseconds, 1_000_000_000n);
  const fraction = epochNanoseconds - second * 1_000_000_000n;
  const date = new Date(Number(second * 1_000n));
  if (!Number.isFinite(date.getTime())) return null;
  const whole = date.toISOString().slice(0, 19);
  return fractionDigits === 0 ? `${whole}Z` : `${whole}.${fraction.toString().padStart(9, "0").slice(0, fractionDigits)}Z`;
}
function buildTimestamp(epochNanoseconds: bigint, fractionDigits: number, source: CanonicalTimestampSource): TimeResolution {
  const instant = formatInstant(epochNanoseconds, fractionDigits);
  return instant === null
    ? { ok: false, code: "timestamp-invalid", message: `Timestamp is outside the supported range ${CANONICAL_TIME_MIN} through ${CANONICAL_TIME_MAX}.` }
    : { ok: true, value: { instant, epochNanoseconds: epochNanoseconds.toString(), precision: precisionOf(fractionDigits), source } };
}
function zonedParts(instantMs: number, timezone: string): LocalDateTimeParts {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(new Date(instantMs));
  const map = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return { year: Number(map.year), month: Number(map.month), day: Number(map.day), hour: Number(map.hour), minute: Number(map.minute), second: Number(map.second) };
}
function offsetSecondsAt(instantMs: number, timezone: string): number { return Math.round((utcMs(zonedParts(instantMs, timezone)) - Math.trunc(instantMs / 1_000) * 1_000) / 1_000) }
function sameLocal(a: LocalDateTimeParts, b: LocalDateTimeParts): boolean { return a.year === b.year && a.month === b.month && a.day === b.day && a.hour === b.hour && a.minute === b.minute && a.second === b.second }

export function isValidIanaTimezone(timezone: string): boolean {
  if (typeof timezone !== "string" || timezone.length > 160) return false;
  try { new Intl.DateTimeFormat("en", { timeZone: timezone }).format(0); return timezone.includes("/") || timezone === "UTC"; } catch { return false; }
}

export function resolveCanonicalTimestamp(input: CanonicalTimeInput): TimeResolution {
  const structural = inspectBoundedJson(input);
  if (structural) return { ok: false, code: structural.code === "resource-limit" ? "resource-limit" : "timestamp-invalid", message: structural.message };
  if (!input || typeof input !== "object" || !("kind" in input)) return { ok: false, code: "timestamp-invalid", message: "Timestamp input is invalid." };
  if (input.kind === "epoch") {
    if (!hasOnlyKeys(input as unknown as Record<string, unknown>, ["kind", "value", "unit"]) || typeof input.value !== "string" || input.value.length > PHASE_2_RUNTIME_LIMITS.epochLength || !INTEGER.test(input.value) || !["seconds", "milliseconds", "microseconds", "nanoseconds"].includes(input.unit)) return { ok: false, code: "timestamp-invalid", message: "Epoch timestamp must be a bounded integer with an explicit supported unit." };
    const multiplier = { seconds: 1_000_000_000n, milliseconds: 1_000_000n, microseconds: 1_000n, nanoseconds: 1n }[input.unit];
    const digits = { seconds: 0, milliseconds: 3, microseconds: 6, nanoseconds: 9 }[input.unit];
    return buildTimestamp(BigInt(input.value) * multiplier, digits, { kind: "epoch", original: input.value, unit: input.unit, timezone: null, offsetMinutes: null, fold: null });
  }
  if (input.kind === "offset") {
    if (!hasOnlyKeys(input as unknown as Record<string, unknown>, ["kind", "value"]) || typeof input.value !== "string" || input.value.length > 64) return { ok: false, code: "timestamp-invalid", message: "Offset timestamp is invalid." };
    const match = OFFSET_TIMESTAMP.exec(input.value);
    if (!match) return { ok: false, code: "timestamp-invalid", message: "Timestamp must include an explicit UTC offset and use the supported ISO calendar format." };
    const [, year, month, day, hour, minute, second, fraction = "", offset] = match;
    const parts: LocalDateTimeParts = { year: Number(year), month: Number(month), day: Number(day), hour: Number(hour), minute: Number(minute), second: Number(second), fraction };
    if (!validParts(parts)) return { ok: false, code: "timestamp-invalid", message: "Timestamp contains an invalid calendar value." };
    let offsetMinutes = 0;
    if (offset !== "Z") {
      const sign = offset[0] === "+" ? 1 : -1;
      const hours = Number(offset.slice(1, 3)); const minutes = Number(offset.slice(4, 6));
      if (hours > 14 || minutes > 59 || (hours === 14 && minutes !== 0)) return { ok: false, code: "timestamp-invalid", message: "Timestamp contains an invalid UTC offset." };
      offsetMinutes = sign * (hours * 60 + minutes);
    }
    const ns = BigInt(utcMs(parts) - offsetMinutes * 60_000) * 1_000_000n + BigInt(fraction.padEnd(9, "0") || "0");
    return buildTimestamp(ns, fraction.length, { kind: "offset", original: input.value, timezone: null, offsetMinutes, fold: null });
  }
  if (input.kind !== "local" || !hasOnlyKeys(input as unknown as Record<string, unknown>, ["kind", "value", "timezone", "fold"]) || !input.value || typeof input.value !== "object" || !hasOnlyKeys(input.value as unknown as Record<string, unknown>, ["year", "month", "day", "hour", "minute", "second", "fraction"])) return { ok: false, code: "timestamp-invalid", message: "Timestamp input kind or shape is unsupported." };
  if (!input.timezone) return { ok: false, code: "timezone-required", message: "A source timezone must be confirmed." };
  if (!isValidIanaTimezone(input.timezone)) return { ok: false, code: "timezone-invalid", message: "The confirmed source timezone is invalid." };
  if (!validParts(input.value) || (input.fold !== undefined && input.fold !== "earlier" && input.fold !== "later")) return { ok: false, code: "timestamp-invalid", message: "Timestamp contains an invalid local calendar value." };
  const naiveMs = utcMs(input.value);
  const offsets = new Set<number>();
  for (let hours = -72; hours <= 72; hours += 6) offsets.add(offsetSecondsAt(naiveMs + hours * 3_600_000, input.timezone));
  const candidates = [...offsets].map((offsetSeconds) => ({ instantMs: naiveMs - offsetSeconds * 1_000, offsetSeconds })).filter(({ instantMs }) => sameLocal(zonedParts(instantMs, input.timezone), input.value)).sort((a, b) => a.instantMs - b.instantMs);
  if (candidates.length === 0) return { ok: false, code: "local-time-nonexistent", message: "This local time does not exist in the confirmed timezone. Vertsai will not shift it." };
  if (candidates.some((candidate) => candidate.offsetSeconds % 60 !== 0)) return { ok: false, code: "timezone-offset-unsupported", message: "This historical timezone instant uses a sub-minute offset that cannot be represented exactly." };
  if (candidates.length > 1 && input.fold === undefined) return { ok: false, code: "local-time-ambiguous", message: "This local time occurs more than once. Choose the earlier or later occurrence.", candidates: candidates.map(({ instantMs }) => new Date(instantMs).toISOString()) };
  if (candidates.length === 1 && input.fold !== undefined) return { ok: false, code: "timestamp-invalid", message: "DST fold evidence is valid only for an ambiguous local time." };
  const selected = input.fold === "later" ? candidates.at(-1)! : candidates[0]!;
  const fraction = input.value.fraction ?? "";
  const ns = BigInt(selected.instantMs) * 1_000_000n + BigInt(fraction.padEnd(9, "0") || "0");
  return buildTimestamp(ns, fraction.length, { kind: "local", local: { ...input.value }, timezone: input.timezone, offsetMinutes: selected.offsetSeconds / 60, fold: input.fold ?? null });
}

export function parseCanonicalInstant(value: string): CanonicalTimestamp | null {
  if (typeof value !== "string" || !value.endsWith("Z")) return null;
  const resolved = resolveCanonicalTimestamp({ kind: "offset", value });
  return resolved.ok && resolved.value.instant === value ? resolved.value : null;
}
export function isCanonicalTimestamp(value: CanonicalTimestamp): boolean {
  const structural = inspectBoundedJson(value);
  if (structural || !value || typeof value !== "object" || !hasOnlyKeys(value as unknown as Record<string, unknown>, ["instant", "epochNanoseconds", "precision", "source"]) || typeof value.instant !== "string" || typeof value.epochNanoseconds !== "string" || value.epochNanoseconds.length > PHASE_2_RUNTIME_LIMITS.epochLength || !INTEGER.test(value.epochNanoseconds) || !["second", "millisecond", "microsecond", "nanosecond"].includes(value.precision)) return false;
  const source = value.source;
  if (!source || typeof source !== "object") return false;
  let resolved: TimeResolution;
  if (source.kind === "offset") {
    if (!hasOnlyKeys(source as unknown as Record<string, unknown>, ["kind", "original", "timezone", "offsetMinutes", "fold"]) || typeof source.original !== "string" || source.timezone !== null || !Number.isInteger(source.offsetMinutes) || source.fold !== null) return false;
    resolved = resolveCanonicalTimestamp({ kind: "offset", value: source.original });
  }
  else if (source.kind === "epoch") {
    if (!hasOnlyKeys(source as unknown as Record<string, unknown>, ["kind", "original", "unit", "timezone", "offsetMinutes", "fold"]) || typeof source.original !== "string" || !["seconds", "milliseconds", "microseconds", "nanoseconds"].includes(source.unit) || source.timezone !== null || source.offsetMinutes !== null || source.fold !== null) return false;
    resolved = resolveCanonicalTimestamp({ kind: "epoch", value: source.original, unit: source.unit });
  }
  else if (source.kind === "local") {
    if (!hasOnlyKeys(source as unknown as Record<string, unknown>, ["kind", "local", "timezone", "offsetMinutes", "fold"]) || !source.local || typeof source.local !== "object" || !hasOnlyKeys(source.local as unknown as Record<string, unknown>, ["year", "month", "day", "hour", "minute", "second", "fraction"]) || typeof source.timezone !== "string" || !Number.isInteger(source.offsetMinutes) || ![null, "earlier", "later"].includes(source.fold)) return false;
    resolved = resolveCanonicalTimestamp({ kind: "local", value: source.local, timezone: source.timezone, ...(source.fold ? { fold: source.fold } : {}) });
  }
  else return false;
  if (!resolved.ok || resolved.value.instant !== value.instant || resolved.value.epochNanoseconds !== value.epochNanoseconds || resolved.value.precision !== value.precision || resolved.value.source.kind !== source.kind) return false;
  if (source.kind === "offset" && resolved.value.source.kind === "offset") return resolved.value.source.original === source.original && resolved.value.source.offsetMinutes === source.offsetMinutes;
  if (source.kind === "epoch" && resolved.value.source.kind === "epoch") return resolved.value.source.original === source.original && resolved.value.source.unit === source.unit;
  if (source.kind === "local" && resolved.value.source.kind === "local") {
    const left = resolved.value.source.local; const right = source.local;
    return left.year === right.year && left.month === right.month && left.day === right.day && left.hour === right.hour && left.minute === right.minute && left.second === right.second && (left.fraction ?? "") === (right.fraction ?? "") && resolved.value.source.timezone === source.timezone && resolved.value.source.offsetMinutes === source.offsetMinutes && resolved.value.source.fold === source.fold;
  }
  return false;
}
