import { createHash } from "node:crypto";

import {
  CSV_LIMITS,
  readCsv,
  type CsvFailure,
  type CsvMetrics,
  type Delimiter,
} from "./csv.ts";
import { inspectBoundedJson } from "./contract-runtime.ts";
import { digest } from "./event-identity.ts";
import {
  fingerprintSourceSchema,
  type SchemaFingerprint,
  type SourceSchema,
} from "./schema-fingerprint.ts";
import {
  PHASE_3_WORKFLOW_LIMITS,
  type ImportSourceManifest,
} from "./workflow-contract.ts";

export type RetainedSourceFailure =
  | { ok: false; code: "source-runtime-invalid" }
  | { ok: false; code: "source-version-unsupported" }
  | { ok: false; code: "source-resource-limit" }
  | { ok: false; code: "source-integrity-invalid" }
  | {
      ok: false;
      code: "source-csv-invalid";
      reason: Exclude<CsvFailure["reason"], "resource-limit">;
      line: number | null;
    };

export type RetainedSourceResult<T> =
  | { ok: true; value: T }
  | RetainedSourceFailure;

export interface ParseRetainedImportSourceInput {
  text: string;
  filename: string;
  delimiter: Delimiter | null;
}

export interface RetainedImportSourceRow {
  sourceOrdinal: number;
  line: number;
  cells: readonly string[];
}

export interface RetainedImportSource {
  version: 1;
  parserVersion: 1;
  artifactDigest: string;
  filename: string;
  originalBytes: number;
  delimiter: Delimiter;
  headers: readonly string[];
  metrics: CsvMetrics;
  rows: readonly RetainedImportSourceRow[];
}

export interface RetainedImportSourceShard {
  version: 1;
  ordinal: number;
  payload: string;
  digest: string;
}

export interface RetainedImportSourceBundle {
  manifest: ImportSourceManifest;
  shards: readonly RetainedImportSourceShard[];
}

const textEncoder = new TextEncoder();
const delimiters: readonly Delimiter[] = [",", ";", "\t", "|"];
const digestPattern = /^[0-9a-f]{64}$/;
const artifactKeys = [
  "version",
  "parserVersion",
  "artifactDigest",
  "filename",
  "originalBytes",
  "delimiter",
  "headers",
  "metrics",
  "rows",
] as const;
const metricsKeys = ["bytes", "records", "cells", "maxColumns", "maxCellChars", "scannedChars"] as const;
const rowKeys = ["sourceOrdinal", "line", "cells"] as const;
const manifestKeys = [
  "version",
  "artifactVersion",
  "parserVersion",
  "artifactDigest",
  "retainedDigest",
  "filename",
  "originalBytes",
  "schema",
  "fingerprint",
  "metrics",
  "shardCount",
  "serializedBytes",
] as const;
const schemaKeys = ["version", "delimiter", "columns"] as const;
const columnKeys = ["ordinal", "header"] as const;
const fingerprintKeys = [
  "version",
  "structural",
  "matching",
  "normalizedHeaders",
  "ambiguousMatchingHeaders",
] as const;
const shardKeys = ["version", "ordinal", "payload", "digest"] as const;

const runtimeFailure = (): RetainedSourceFailure => ({ ok: false, code: "source-runtime-invalid" });
const versionFailure = (): RetainedSourceFailure => ({ ok: false, code: "source-version-unsupported" });
const resourceFailure = (): RetainedSourceFailure => ({ ok: false, code: "source-resource-limit" });
const integrityFailure = (): RetainedSourceFailure => ({ ok: false, code: "source-integrity-invalid" });

interface ShapeSuccess<T> { ok: true; value: T }
interface ShapeFailure { ok: false; resource?: true }
type ShapeResult<T> = ShapeSuccess<T> | ShapeFailure;

function exactRecord(input: unknown, keys: readonly string[]): ShapeResult<Record<string, unknown>> {
  try {
    if (input === null || typeof input !== "object" || Array.isArray(input)) return { ok: false };
    const prototype = Object.getPrototypeOf(input);
    if (prototype !== Object.prototype && prototype !== null) return { ok: false };
    if (Object.getOwnPropertySymbols(input).length !== 0) return { ok: false };
    const names = Object.getOwnPropertyNames(input);
    if (names.length !== keys.length || keys.some((key) => !names.includes(key))) return { ok: false };
    const values: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
    for (const key of keys) {
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) return { ok: false };
      values[key] = descriptor.value;
    }
    return { ok: true, value: values };
  } catch {
    return { ok: false };
  }
}

function denseArray(input: unknown, maximum: number): ShapeResult<unknown[]> {
  try {
    if (!Array.isArray(input) || Object.getPrototypeOf(input) !== Array.prototype) return { ok: false };
    if (Object.getOwnPropertySymbols(input).length !== 0) return { ok: false };
    const lengthDescriptor = Object.getOwnPropertyDescriptor(input, "length");
    if (!lengthDescriptor || !("value" in lengthDescriptor) || !Number.isSafeInteger(lengthDescriptor.value)) return { ok: false };
    const length = lengthDescriptor.value as number;
    if (length > maximum) return { ok: false, resource: true };
    const names = Object.getOwnPropertyNames(input);
    if (names.length !== length + 1 || names[length] !== "length") return { ok: false };
    const values: unknown[] = [];
    for (let index = 0; index < length; index += 1) {
      const key = String(index);
      if (names[index] !== key) return { ok: false };
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) return { ok: false };
      values.push(descriptor.value);
    }
    return { ok: true, value: values };
  } catch {
    return { ok: false };
  }
}

function hasInvalidUnicode(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const low = value.charCodeAt(index + 1);
      if (!(low >= 0xdc00 && low <= 0xdfff)) return true;
      index += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true;
    }
  }
  return false;
}

function validSourceString(value: string): boolean {
  return !value.includes("\0") && !value.includes("\ufffd") && !hasInvalidUnicode(value);
}

function positiveSafeInteger(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) > 0;
}

function nonNegativeSafeInteger(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0;
}

function checkVersion(value: unknown): "valid" | "unsupported" | "invalid" {
  if (value === 1) return "valid";
  if (Number.isSafeInteger(value)) return "unsupported";
  return "invalid";
}

function isDigest(value: unknown): value is string {
  return typeof value === "string" && value.length === 64 && digestPattern.test(value);
}

function canonicalArtifactJson(artifact: RetainedImportSource): string {
  return JSON.stringify({
    version: artifact.version,
    parserVersion: artifact.parserVersion,
    artifactDigest: artifact.artifactDigest,
    filename: artifact.filename,
    originalBytes: artifact.originalBytes,
    delimiter: artifact.delimiter,
    headers: artifact.headers,
    metrics: {
      bytes: artifact.metrics.bytes,
      records: artifact.metrics.records,
      cells: artifact.metrics.cells,
      maxColumns: artifact.metrics.maxColumns,
      maxCellChars: artifact.metrics.maxCellChars,
      scannedChars: artifact.metrics.scannedChars,
    },
    rows: artifact.rows.map((row) => ({
      sourceOrdinal: row.sourceOrdinal,
      line: row.line,
      cells: row.cells,
    })),
  });
}

function sanitizeFilename(value: string): RetainedSourceResult<string> {
  const normalized = value.replace(/\\/g, "/");
  const basename = normalized.slice(normalized.lastIndexOf("/") + 1);
  const sanitized = basename.replace(/[\u0000-\u001f\u007f]/g, "").trim() || "import.csv";
  if (sanitized.length > PHASE_3_WORKFLOW_LIMITS.filenameChars) return resourceFailure();
  if (hasInvalidUnicode(sanitized)) return runtimeFailure();
  return { ok: true, value: sanitized };
}

function decodeMetrics(input: unknown): RetainedSourceResult<CsvMetrics> {
  const record = exactRecord(input, metricsKeys);
  if (!record.ok) return runtimeFailure();
  const values = record.value;
  if (!metricsKeys.every((key) => nonNegativeSafeInteger(values[key]))) return runtimeFailure();
  return {
    ok: true,
    value: {
      bytes: values.bytes as number,
      records: values.records as number,
      cells: values.cells as number,
      maxColumns: values.maxColumns as number,
      maxCellChars: values.maxCellChars as number,
      scannedChars: values.scannedChars as number,
    },
  };
}

function decodeArtifact(input: unknown): RetainedSourceResult<RetainedImportSource> {
  const root = exactRecord(input, artifactKeys);
  if (!root.ok) return runtimeFailure();
  const values = root.value;

  const version = checkVersion(values.version);
  const parserVersion = checkVersion(values.parserVersion);
  if (version === "unsupported" || parserVersion === "unsupported") return versionFailure();
  if (version === "invalid" || parserVersion === "invalid") return runtimeFailure();

  const headersShape = denseArray(values.headers, CSV_LIMITS.columns);
  if (!headersShape.ok) return headersShape.resource ? resourceFailure() : runtimeFailure();
  const rowsShape = denseArray(values.rows, CSV_LIMITS.records);
  if (!rowsShape.ok) return rowsShape.resource ? resourceFailure() : runtimeFailure();
  if (headersShape.value.length === 0 || rowsShape.value.length === 0) return runtimeFailure();

  if (!isDigest(values.artifactDigest)) return runtimeFailure();
  if (typeof values.filename !== "string" || values.filename.length === 0) return runtimeFailure();
  if (values.filename.length > PHASE_3_WORKFLOW_LIMITS.filenameChars) return resourceFailure();
  const sanitized = sanitizeFilename(values.filename);
  if (!sanitized.ok) return sanitized;
  if (sanitized.value !== values.filename) return runtimeFailure();
  if (!positiveSafeInteger(values.originalBytes)) return runtimeFailure();
  if (values.originalBytes > CSV_LIMITS.bytes) return resourceFailure();
  if (!delimiters.includes(values.delimiter as Delimiter)) return runtimeFailure();

  const headers: string[] = [];
  for (const value of headersShape.value) {
    if (typeof value !== "string") return runtimeFailure();
    if (value.length > 512) return resourceFailure();
    if (!validSourceString(value) || value.trim() !== value) return runtimeFailure();
    headers.push(value);
  }
  const namedHeaders = headers.filter(Boolean);
  if (new Set(namedHeaders).size !== namedHeaders.length) return runtimeFailure();

  const aggregateCells = (rowsShape.value.length + 1) * headers.length;
  if (aggregateCells > CSV_LIMITS.cells) return resourceFailure();

  const metricsResult = decodeMetrics(values.metrics);
  if (!metricsResult.ok) return metricsResult;
  const metrics = metricsResult.value;
  if (
    metrics.bytes !== values.originalBytes
    || metrics.records !== rowsShape.value.length + 1
    || metrics.cells !== aggregateCells
    || metrics.maxColumns !== headers.length
  ) return runtimeFailure();
  if (metrics.maxCellChars > CSV_LIMITS.cellChars || metrics.scannedChars > 5 * (values.originalBytes as number)) return resourceFailure();
  if (metrics.scannedChars === 0) return runtimeFailure();

  const artifactShell = {
    version: 1,
    parserVersion: 1,
    artifactDigest: values.artifactDigest,
    filename: values.filename,
    originalBytes: values.originalBytes,
    delimiter: values.delimiter,
    headers,
    metrics: {
      bytes: metrics.bytes,
      records: metrics.records,
      cells: metrics.cells,
      maxColumns: metrics.maxColumns,
      maxCellChars: metrics.maxCellChars,
      scannedChars: metrics.scannedChars,
    },
    rows: [] as never[],
  };
  let canonicalBytes = textEncoder.encode(JSON.stringify(artifactShell)).byteLength;
  if (canonicalBytes > PHASE_3_WORKFLOW_LIMITS.retainedSourceBytes) return resourceFailure();

  const rows: RetainedImportSourceRow[] = [];
  let previousLine = 1;
  let retainedMaximum = headers.reduce((maximum, header) => Math.max(maximum, header.length), 0);
  for (let index = 0; index < rowsShape.value.length; index += 1) {
    const rowShape = exactRecord(rowsShape.value[index], rowKeys);
    if (!rowShape.ok) return runtimeFailure();
    const rowValues = rowShape.value;
    if (rowValues.sourceOrdinal !== index) return runtimeFailure();
    if (!Number.isSafeInteger(rowValues.line) || (rowValues.line as number) < 2) return runtimeFailure();
    if ((rowValues.line as number) <= previousLine || (rowValues.line as number) > (values.originalBytes as number) + 1) return runtimeFailure();
    const cellsShape = denseArray(rowValues.cells, CSV_LIMITS.columns);
    if (!cellsShape.ok) return cellsShape.resource ? resourceFailure() : runtimeFailure();
    if (cellsShape.value.length !== headers.length) return runtimeFailure();
    const rowShell = JSON.stringify({ sourceOrdinal: index, line: rowValues.line, cells: [] });
    canonicalBytes += textEncoder.encode(rowShell).byteLength + (index === 0 ? 0 : 1);
    if (canonicalBytes > PHASE_3_WORKFLOW_LIMITS.retainedSourceBytes) return resourceFailure();
    const cells: string[] = [];
    for (let cellIndex = 0; cellIndex < cellsShape.value.length; cellIndex += 1) {
      const value = cellsShape.value[cellIndex];
      if (typeof value !== "string") return runtimeFailure();
      if (value.length > CSV_LIMITS.cellChars) return resourceFailure();
      if (!validSourceString(value)) return runtimeFailure();
      canonicalBytes += textEncoder.encode(JSON.stringify(value)).byteLength + (cellIndex === 0 ? 0 : 1);
      if (canonicalBytes > PHASE_3_WORKFLOW_LIMITS.retainedSourceBytes) return resourceFailure();
      retainedMaximum = Math.max(retainedMaximum, value.length);
      cells.push(value);
    }
    rows.push({ sourceOrdinal: index, line: rowValues.line as number, cells });
    previousLine = rowValues.line as number;
  }

  if (metrics.maxCellChars < retainedMaximum) return runtimeFailure();

  const artifact: RetainedImportSource = {
    version: 1,
    parserVersion: 1,
    artifactDigest: values.artifactDigest,
    filename: values.filename,
    originalBytes: values.originalBytes as number,
    delimiter: values.delimiter as Delimiter,
    headers,
    metrics: { ...metrics },
    rows,
  };
  if (textEncoder.encode(canonicalArtifactJson(artifact)).byteLength > PHASE_3_WORKFLOW_LIMITS.retainedSourceBytes) return resourceFailure();
  return { ok: true, value: artifact };
}

function sourceSchema(artifact: RetainedImportSource): SourceSchema {
  return {
    version: 1,
    delimiter: artifact.delimiter,
    columns: artifact.headers.map((header, ordinal) => ({ ordinal, header })),
  };
}

function retainedDigest(artifact: RetainedImportSource): string {
  return digest(["vertsai.import.retained-source", 1, artifact]);
}

function shardDigest(ordinal: number, payload: string): string {
  return digest(["vertsai.import.retained-source-shard", 1, ordinal, payload]);
}

function buildManifest(
  artifact: RetainedImportSource,
  shardCount: number,
  serializedBytes: number,
): ImportSourceManifest {
  const schema = sourceSchema(artifact);
  return {
    version: 1,
    artifactVersion: 1,
    parserVersion: 1,
    artifactDigest: artifact.artifactDigest,
    retainedDigest: retainedDigest(artifact),
    filename: artifact.filename,
    originalBytes: artifact.originalBytes,
    schema,
    fingerprint: fingerprintSourceSchema(schema),
    metrics: { ...artifact.metrics },
    shardCount,
    serializedBytes,
  };
}

export function parseRetainedImportSource(
  input: unknown,
): RetainedSourceResult<RetainedImportSource> {
  try {
    const request = exactRecord(input, ["text", "filename", "delimiter"]);
    if (!request.ok) return runtimeFailure();
    const { text, filename, delimiter } = request.value;
    if (typeof text !== "string" || typeof filename !== "string" || (delimiter !== null && !delimiters.includes(delimiter as Delimiter))) return runtimeFailure();
    if (text.length > CSV_LIMITS.bytes) return resourceFailure();
    const bytes = textEncoder.encode(text);
    if (bytes.byteLength > CSV_LIMITS.bytes) return resourceFailure();
    if (hasInvalidUnicode(text)) {
      return { ok: false, code: "source-csv-invalid", reason: "invalid-text", line: null };
    }
    if (filename.length > PHASE_3_WORKFLOW_LIMITS.uploadMetadataBytes) return resourceFailure();
    if (textEncoder.encode(JSON.stringify({ filename, delimiter })).byteLength > PHASE_3_WORKFLOW_LIMITS.uploadMetadataBytes) return resourceFailure();
    const sanitizedFilename = sanitizeFilename(filename);
    if (!sanitizedFilename.ok) return sanitizedFilename;
    const parsed = readCsv(text, (delimiter as Delimiter | null) ?? undefined);
    if (!parsed.ok) {
      if (parsed.reason === "resource-limit") return resourceFailure();
      return { ok: false, code: "source-csv-invalid", reason: parsed.reason, line: parsed.line ?? null };
    }
    const artifact: RetainedImportSource = {
      version: 1,
      parserVersion: 1,
      artifactDigest: createHash("sha256").update(bytes).digest("hex"),
      filename: sanitizedFilename.value,
      originalBytes: bytes.byteLength,
      delimiter: parsed.table.delimiter,
      headers: [...parsed.table.header],
      metrics: { ...parsed.metrics },
      rows: parsed.table.rows.map((row, sourceOrdinal) => ({
        sourceOrdinal,
        line: row.line,
        cells: [...row.cells],
      })),
    };
    return decodeArtifact(artifact);
  } catch {
    return runtimeFailure();
  }
}

export function decodeRetainedImportSource(
  input: unknown,
): RetainedSourceResult<RetainedImportSource> {
  try {
    return decodeArtifact(input);
  } catch {
    return runtimeFailure();
  }
}

export function encodeRetainedImportSource(
  input: unknown,
): RetainedSourceResult<string> {
  try {
    const decoded = decodeArtifact(input);
    if (!decoded.ok) return decoded;
    return { ok: true, value: canonicalArtifactJson(decoded.value) };
  } catch {
    return runtimeFailure();
  }
}

export function decodeRetainedImportSourceJson(
  input: unknown,
): RetainedSourceResult<RetainedImportSource> {
  try {
    if (typeof input !== "string") return runtimeFailure();
    if (input.length > PHASE_3_WORKFLOW_LIMITS.retainedSourceBytes) return resourceFailure();
    if (textEncoder.encode(input).byteLength > PHASE_3_WORKFLOW_LIMITS.retainedSourceBytes) return resourceFailure();
    let parsed: unknown;
    try {
      parsed = JSON.parse(input) as unknown;
    } catch {
      return runtimeFailure();
    }
    return decodeArtifact(parsed);
  } catch {
    return runtimeFailure();
  }
}

export function shardRetainedImportSource(
  input: unknown,
): RetainedSourceResult<RetainedImportSourceBundle> {
  try {
    const decoded = decodeArtifact(input);
    if (!decoded.ok) return decoded;
    const encoded = canonicalArtifactJson(decoded.value);
    const serializedBytes = textEncoder.encode(encoded).byteLength;
    if (serializedBytes > PHASE_3_WORKFLOW_LIMITS.retainedSourceBytes) return resourceFailure();

    const shards: RetainedImportSourceShard[] = [];
    let offset = 0;
    while (offset < encoded.length) {
      const ordinal = shards.length;
      if (ordinal >= PHASE_3_WORKFLOW_LIMITS.sourceShards) return resourceFailure();
      let low = 1;
      let high = encoded.length - offset;
      let selected = 0;
      while (low <= high) {
        const mid = Math.floor((low + high) / 2);
        let safeLength = mid;
        const boundary = offset + safeLength;
        const last = encoded.charCodeAt(boundary - 1);
        const next = encoded.charCodeAt(boundary);
        if (last >= 0xd800 && last <= 0xdbff && next >= 0xdc00 && next <= 0xdfff) safeLength -= 1;
        const payload = encoded.slice(offset, offset + safeLength);
        const candidate = { version: 1, ordinal, payload, digest: "0".repeat(64) };
        const size = textEncoder.encode(JSON.stringify(candidate)).byteLength;
        if (size <= PHASE_3_WORKFLOW_LIMITS.sourceShardBytes) {
          selected = Math.max(selected, safeLength);
          low = mid + 1;
        } else {
          high = mid - 1;
        }
      }
      if (selected === 0) return resourceFailure();
      const payload = encoded.slice(offset, offset + selected);
      const shard: RetainedImportSourceShard = { version: 1, ordinal, payload, digest: shardDigest(ordinal, payload) };
      if (textEncoder.encode(JSON.stringify(shard)).byteLength > PHASE_3_WORKFLOW_LIMITS.sourceShardBytes) return resourceFailure();
      shards.push(shard);
      offset += selected;
    }

    const manifest = buildManifest(decoded.value, shards.length, serializedBytes);
    const bundle: RetainedImportSourceBundle = { manifest, shards };
    if (textEncoder.encode(JSON.stringify(bundle)).byteLength > PHASE_3_WORKFLOW_LIMITS.sourceAcceptanceTransactionBytes) return resourceFailure();
    return { ok: true, value: bundle };
  } catch {
    return runtimeFailure();
  }
}

function decodeSchema(input: unknown): RetainedSourceResult<SourceSchema> {
  const record = exactRecord(input, schemaKeys);
  if (!record.ok) return runtimeFailure();
  const version = checkVersion(record.value.version);
  if (version === "unsupported") return versionFailure();
  if (version === "invalid" || !delimiters.includes(record.value.delimiter as Delimiter)) return runtimeFailure();
  const columnsShape = denseArray(record.value.columns, CSV_LIMITS.columns);
  if (!columnsShape.ok) return columnsShape.resource ? resourceFailure() : runtimeFailure();
  if (columnsShape.value.length === 0) return runtimeFailure();
  const columns: Array<{ ordinal: number; header: string }> = [];
  for (let index = 0; index < columnsShape.value.length; index += 1) {
    const column = exactRecord(columnsShape.value[index], columnKeys);
    if (!column.ok) return runtimeFailure();
    if (column.value.ordinal !== index || typeof column.value.header !== "string") return runtimeFailure();
    if (column.value.header.length > 512) return resourceFailure();
    if (!validSourceString(column.value.header) || column.value.header.trim() !== column.value.header) return runtimeFailure();
    columns.push({ ordinal: index, header: column.value.header });
  }
  const namedHeaders = columns.map((column) => column.header).filter(Boolean);
  if (new Set(namedHeaders).size !== namedHeaders.length) return runtimeFailure();
  return { ok: true, value: { version: 1, delimiter: record.value.delimiter as Delimiter, columns } };
}

function decodeStringArray(input: unknown, maximum: number): RetainedSourceResult<string[]> {
  const shape = denseArray(input, maximum);
  if (!shape.ok) return shape.resource ? resourceFailure() : runtimeFailure();
  const values: string[] = [];
  for (const item of shape.value) {
    if (typeof item !== "string" || !validSourceString(item)) return runtimeFailure();
    values.push(item);
  }
  return { ok: true, value: values };
}

function decodeFingerprint(input: unknown): RetainedSourceResult<SchemaFingerprint> {
  const record = exactRecord(input, fingerprintKeys);
  if (!record.ok) return runtimeFailure();
  const version = checkVersion(record.value.version);
  if (version === "unsupported") return versionFailure();
  if (version === "invalid") return runtimeFailure();
  if (!isDigest(record.value.structural)) return runtimeFailure();
  if (!isDigest(record.value.matching)) return runtimeFailure();
  const normalized = decodeStringArray(record.value.normalizedHeaders, CSV_LIMITS.columns);
  if (!normalized.ok) return normalized;
  const ambiguous = decodeStringArray(record.value.ambiguousMatchingHeaders, CSV_LIMITS.columns);
  if (!ambiguous.ok) return ambiguous;
  return {
    ok: true,
    value: {
      version: 1,
      structural: record.value.structural,
      matching: record.value.matching,
      normalizedHeaders: normalized.value,
      ambiguousMatchingHeaders: ambiguous.value,
    },
  };
}

function decodeManifest(input: unknown): RetainedSourceResult<ImportSourceManifest> {
  const record = exactRecord(input, manifestKeys);
  if (!record.ok) return runtimeFailure();
  for (const key of ["version", "artifactVersion", "parserVersion"] as const) {
    const version = checkVersion(record.value[key]);
    if (version === "unsupported") return versionFailure();
    if (version === "invalid") return runtimeFailure();
  }
  if (!isDigest(record.value.artifactDigest)) return runtimeFailure();
  if (!isDigest(record.value.retainedDigest)) return runtimeFailure();
  if (typeof record.value.filename !== "string" || record.value.filename.length === 0) return runtimeFailure();
  if (record.value.filename.length > PHASE_3_WORKFLOW_LIMITS.filenameChars) return resourceFailure();
  if (!positiveSafeInteger(record.value.originalBytes)) return runtimeFailure();
  if (record.value.originalBytes > CSV_LIMITS.bytes) return resourceFailure();
  if (!positiveSafeInteger(record.value.shardCount) || !positiveSafeInteger(record.value.serializedBytes)) return runtimeFailure();
  if (record.value.shardCount > PHASE_3_WORKFLOW_LIMITS.sourceShards || record.value.serializedBytes > PHASE_3_WORKFLOW_LIMITS.retainedSourceBytes) return resourceFailure();
  const sanitized = sanitizeFilename(record.value.filename);
  if (!sanitized.ok) return sanitized;
  if (sanitized.value !== record.value.filename) return runtimeFailure();
  const schema = decodeSchema(record.value.schema);
  if (!schema.ok) return schema;
  const fingerprint = decodeFingerprint(record.value.fingerprint);
  if (!fingerprint.ok) return fingerprint;
  const metrics = decodeMetrics(record.value.metrics);
  if (!metrics.ok) return metrics;
  if (
    metrics.value.bytes > CSV_LIMITS.bytes
    || metrics.value.records > CSV_LIMITS.records + 1
    || metrics.value.cells > CSV_LIMITS.cells
    || metrics.value.maxColumns > CSV_LIMITS.columns
    || metrics.value.maxCellChars > CSV_LIMITS.cellChars
    || metrics.value.scannedChars > 5 * Math.max(metrics.value.bytes, 1)
  ) return resourceFailure();
  return {
    ok: true,
    value: {
      version: 1,
      artifactVersion: 1,
      parserVersion: 1,
      artifactDigest: record.value.artifactDigest,
      retainedDigest: record.value.retainedDigest,
      filename: record.value.filename,
      originalBytes: record.value.originalBytes,
      schema: schema.value,
      fingerprint: fingerprint.value,
      metrics: metrics.value,
      shardCount: record.value.shardCount,
      serializedBytes: record.value.serializedBytes,
    },
  };
}

export function verifyRetainedImportSource(
  input: unknown,
): RetainedSourceResult<RetainedImportSource> {
  try {
    let inspected;
    try {
      inspected = inspectBoundedJson(input);
    } catch {
      return runtimeFailure();
    }
    if (inspected) return inspected.code === "resource-limit" ? resourceFailure() : runtimeFailure();
    const bundle = exactRecord(input, ["manifest", "shards"]);
    if (!bundle.ok) return runtimeFailure();
    const manifestResult = decodeManifest(bundle.value.manifest);
    if (!manifestResult.ok) return manifestResult;
    const manifest = manifestResult.value;
    const shardsShape = denseArray(bundle.value.shards, PHASE_3_WORKFLOW_LIMITS.sourceShards);
    if (!shardsShape.ok) return shardsShape.resource ? resourceFailure() : runtimeFailure();
    if (manifest.shardCount !== shardsShape.value.length) return integrityFailure();
    if (shardsShape.value.length === 0) return integrityFailure();

    const shards: RetainedImportSourceShard[] = [];
    let payloadBytes = 0;
    for (let index = 0; index < shardsShape.value.length; index += 1) {
      const record = exactRecord(shardsShape.value[index], shardKeys);
      if (!record.ok) return runtimeFailure();
      const version = checkVersion(record.value.version);
      if (version === "unsupported") return versionFailure();
      if (version === "invalid") return runtimeFailure();
      if (!nonNegativeSafeInteger(record.value.ordinal)) return runtimeFailure();
      if (typeof record.value.payload !== "string" || record.value.payload.length === 0) return runtimeFailure();
      if (!isDigest(record.value.digest)) return runtimeFailure();
      if (hasInvalidUnicode(record.value.payload)) return runtimeFailure();
      if (record.value.ordinal !== index) return integrityFailure();
      const shard: RetainedImportSourceShard = {
        version: 1,
        ordinal: index,
        payload: record.value.payload,
        digest: record.value.digest,
      };
      if (textEncoder.encode(JSON.stringify(shard)).byteLength > PHASE_3_WORKFLOW_LIMITS.sourceShardBytes) return resourceFailure();
      payloadBytes += textEncoder.encode(shard.payload).byteLength;
      shards.push(shard);
    }

    const detachedBundle = { manifest, shards };
    if (textEncoder.encode(JSON.stringify(detachedBundle)).byteLength > PHASE_3_WORKFLOW_LIMITS.sourceAcceptanceTransactionBytes) return resourceFailure();
    for (const shard of shards) {
      if (shard.digest !== shardDigest(shard.ordinal, shard.payload)) return integrityFailure();
    }
    if (payloadBytes > PHASE_3_WORKFLOW_LIMITS.retainedSourceBytes) return resourceFailure();
    if (payloadBytes !== manifest.serializedBytes) return integrityFailure();
    const joined = shards.map((shard) => shard.payload).join("");
    const artifactResult = decodeRetainedImportSourceJson(joined);
    if (!artifactResult.ok) {
      if (artifactResult.code === "source-resource-limit" || artifactResult.code === "source-version-unsupported") return artifactResult;
      return integrityFailure();
    }
    const encoded = canonicalArtifactJson(artifactResult.value);
    if (encoded !== joined) return integrityFailure();
    const expected = buildManifest(artifactResult.value, shards.length, payloadBytes);
    if (JSON.stringify(manifest) !== JSON.stringify(expected)) return integrityFailure();
    return { ok: true, value: artifactResult.value };
  } catch {
    return runtimeFailure();
  }
}
