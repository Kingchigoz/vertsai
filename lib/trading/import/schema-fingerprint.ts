import { digest } from "./event-identity.ts";
import { hasOnlyKeys, inspectBoundedJson } from "./contract-runtime.ts";

export interface SourceSchema {
  version: 1;
  delimiter: "," | ";" | "\t" | "|";
  columns: readonly { ordinal: number; header: string }[];
}

export interface SchemaFingerprint {
  version: 1;
  /** Exact normalized structure, including order, case and punctuation. */
  structural: string;
  /** Suggestion-only shape. It must never authorize reuse when structural differs. */
  matching: string;
  normalizedHeaders: readonly string[];
  ambiguousMatchingHeaders: readonly string[];
}

export function normalizeStructuralHeader(header: string): string {
  return header.normalize("NFKC").trim().replace(/\s+/g, " ");
}

export function normalizeMatchingHeader(header: string): string {
  return normalizeStructuralHeader(header).toLocaleLowerCase("en-US").replace(/[\s_.-]+/g, "");
}

export function fingerprintSourceSchema(schema: SourceSchema): SchemaFingerprint {
  const structural = inspectBoundedJson(schema);
  if (structural) throw new Error(structural.message);
  if (!schema || !hasOnlyKeys(schema as unknown as Record<string, unknown>, ["version", "delimiter", "columns"]) || schema.version !== 1 || ![",", ";", "\t", "|"].includes(schema.delimiter) || !Array.isArray(schema.columns) || schema.columns.length === 0 || schema.columns.length > 128) {
    throw new Error("Source schema column count is outside the Phase 2 bound.");
  }
  if (schema.columns.some((column, index) => !column || !hasOnlyKeys(column as unknown as Record<string, unknown>, ["ordinal", "header"]) || column.ordinal !== index || typeof column.header !== "string" || column.header.length > 512)) {
    throw new Error("Source schema columns must have bounded, contiguous ordinals.");
  }
  const normalizedHeaders = schema.columns.map((column) => normalizeStructuralHeader(column.header));
  const matchingHeaders = normalizedHeaders.map(normalizeMatchingHeader);
  const counts = new Map<string, number>();
  for (const header of matchingHeaders) counts.set(header, (counts.get(header) ?? 0) + 1);
  return {
    version: 1,
    structural: digest([schema.version, schema.delimiter, normalizedHeaders]),
    matching: digest([schema.version, schema.delimiter, [...matchingHeaders].sort()]),
    normalizedHeaders,
    ambiguousMatchingHeaders: [...counts.entries()].filter(([, count]) => count > 1).map(([header]) => header).sort(),
  };
}

export function schemaReuseDecision(
  saved: SchemaFingerprint,
  current: SchemaFingerprint,
): "exact" | "reconfirm" {
  return saved.structural === current.structural ? "exact" : "reconfirm";
}
