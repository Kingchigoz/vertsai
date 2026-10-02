import { createHash } from "node:crypto";
import { decimalToString, normalizeDecimal, parseDecimal } from "../decimal.ts";
import type { SourceExecution } from "./source.ts";

/** Evidence, not an assertion that similar observations are the same execution.
 * stream is independent of filename, provider and financial enrichment. Occurrence
 * spans the source stream, including separate positions in the same timestamp.
 */
export interface SourceEventIdentity {
  version: 1;
  family: string;
  event: string;
  stream: string;
  occurrence: number;
  multiplicity: number;
  allocationIds?: string[];
}
/** Firestore may return map keys in a different order. Object insertion order is not identity. */
export const digest = (value: unknown): string => createHash("sha256").update(JSON.stringify(value, (_key, held) =>
  held !== null && typeof held === "object" && !Array.isArray(held)
    ? Object.fromEntries(Object.keys(held).sort().map((key) => [key, held[key]]))
    : held,
)).digest("hex");

export function sourceEventIdentities(rows: readonly SourceExecution[], instrumentNamespace: string): Map<number, SourceEventIdentity> {
  const decimal = (s: string) => decimalToString(normalizeDecimal(parseDecimal(s)!));
  const ordered = [...rows].sort((a, b) => a.sequence - b.sequence);
  if (new Set(ordered.map((r) => r.sequence)).size !== ordered.length) throw new Error("Source sequence must be unique.");
  const values = ordered.map((r) => {
    const family = digest([instrumentNamespace, r.symbol.toUpperCase(), new Date(r.at).toISOString(), r.side]);
    // Price/quantity/IDs are matching evidence; a changed price or richer ID must not
    // bypass the family claim and create a second execution without conflict review.
    const event = digest([family, decimal(r.quantity), decimal(r.price), r.externalId]);
    return { family, event };
  });
  const stream = digest(values);
  const counts = new Map<string, number>();
  for (const v of values) counts.set(v.family, (counts.get(v.family) ?? 0) + 1);
  const seen = new Map<string, number>();
  return new Map(ordered.map((row, i) => {
    const v = values[i]!;
    const occurrence = seen.get(v.family) ?? 0;
    seen.set(v.family, occurrence + 1);
    return [row.sequence, { version: 1, ...v, stream, occurrence, multiplicity: counts.get(v.family)! }];
  }));
}
export function sameObservation(a: SourceEventIdentity, b: SourceEventIdentity): boolean {
  if (a.family !== b.family || a.event !== b.event) return false;
  if (a.stream === b.stream) return a.occurrence === b.occurrence && a.multiplicity === b.multiplicity;
  return a.multiplicity === 1 && b.multiplicity === 1;
}
