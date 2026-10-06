import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { describe, it } from "node:test";

import { readCsv, CSV_LIMITS, type Delimiter } from "../lib/trading/import/csv.ts";
import { digest } from "../lib/trading/import/event-identity.ts";
import { inspectImportSource } from "../lib/trading/import/inspection.ts";
import {
  decodeRetainedImportSource,
  decodeRetainedImportSourceJson,
  encodeRetainedImportSource,
  parseRetainedImportSource,
  shardRetainedImportSource,
  verifyRetainedImportSource,
  type RetainedImportSource,
  type RetainedImportSourceBundle,
} from "../lib/trading/import/retained-source.ts";
import { fingerprintSourceSchema } from "../lib/trading/import/schema-fingerprint.ts";
import { PHASE_3_WORKFLOW_LIMITS } from "../lib/trading/import/workflow-contract.ts";

const encoder = new TextEncoder();

function parsed(text = "Name,Value\nalpha,1\nbeta,2", filename = "input.csv", delimiter: Delimiter | null = ","): RetainedImportSource {
  const result = parseRetainedImportSource({ text, filename, delimiter });
  assert.equal(result.ok, true, JSON.stringify(result));
  if (!result.ok) throw new Error("fixture did not parse");
  return result.value;
}

function bundled(artifact = parsed()): RetainedImportSourceBundle {
  const result = shardRetainedImportSource(artifact);
  assert.equal(result.ok, true, JSON.stringify(result));
  if (!result.ok) throw new Error("fixture did not shard");
  return result.value;
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

function canonicalJson(artifact: RetainedImportSource): string {
  const result = encodeRetainedImportSource(artifact);
  assert.equal(result.ok, true, JSON.stringify(result));
  if (!result.ok) throw new Error("fixture did not encode");
  return result.value;
}

function artifactWithSerializedBytes(target: number): RetainedImportSource {
  const seed = parsed("H\nx", "boundary.csv", ",");
  const rows: Array<{ sourceOrdinal: number; line: number; cells: string[] }> = [
    { sourceOrdinal: 0, line: 2, cells: ["é".repeat(64)] },
  ];
  const artifact: RetainedImportSource = {
    ...seed,
    originalBytes: 2_000_000,
    metrics: {
      bytes: 2_000_000,
      records: 2,
      cells: 2,
      maxColumns: 1,
      maxCellChars: 32_768,
      scannedChars: 1,
    },
    rows,
  };
  for (let index = 0; index < 40; index += 1) {
    const sourceOrdinal = rows.length;
    rows.push({ sourceOrdinal, line: sourceOrdinal + 2, cells: ["\u0001".repeat(32_768)] });
    artifact.metrics.records = rows.length + 1;
    artifact.metrics.cells = rows.length + 1;
    const length = encoder.encode(JSON.stringify(artifact)).byteLength;
    if (length >= target) {
      rows.pop();
      artifact.metrics.records = rows.length + 1;
      artifact.metrics.cells = rows.length + 1;
      break;
    }
  }
  const ordinal = rows.length;
  rows.push({ sourceOrdinal: ordinal, line: ordinal + 2, cells: [""] });
  artifact.metrics.records = rows.length + 1;
  artifact.metrics.cells = rows.length + 1;
  const base = encoder.encode(JSON.stringify(artifact)).byteLength;
  const needed = target - base;
  assert.ok(needed >= 0 && needed <= 32_768 * 6, `unrepresentable boundary delta ${needed}`);
  const controls = Math.floor(needed / 6);
  const ascii = needed % 6;
  rows[ordinal]!.cells[0] = "\u0001".repeat(controls) + "x".repeat(ascii);
  let actual = encoder.encode(JSON.stringify(artifact)).byteLength;
  if (actual !== target) {
    const difference = target - actual;
    assert.ok(difference >= 0 && difference <= 5);
    rows[ordinal]!.cells[0] += "x".repeat(difference);
    actual = encoder.encode(JSON.stringify(artifact)).byteLength;
  }
  assert.equal(actual, target);
  assert.ok(rows[ordinal]!.cells[0].length <= CSV_LIMITS.cellChars);
  return artifact;
}

function backslashArtifact(backslashCount: number, asciiTail = 0): RetainedImportSource {
  assert.ok(backslashCount >= 0 && backslashCount <= 64 * CSV_LIMITS.cellChars);
  const base = Math.floor(backslashCount / 64);
  const remainder = backslashCount % 64;
  const rows = Array.from({ length: 64 }, (_, sourceOrdinal) => ({
    sourceOrdinal,
    line: sourceOrdinal + 2,
    cells: ["\\".repeat(base + (sourceOrdinal < remainder ? 1 : 0))],
  }));
  rows[63]!.cells[0] += "x".repeat(asciiTail);
  const maxCellChars = Math.max(...rows.map((row) => row.cells[0].length));
  assert.ok(maxCellChars <= CSV_LIMITS.cellChars);
  return {
    version: 1,
    parserVersion: 1,
    artifactDigest: "a".repeat(64),
    filename: "bundle-boundary.csv",
    originalBytes: CSV_LIMITS.bytes,
    delimiter: ",",
    headers: ["H"],
    metrics: {
      bytes: CSV_LIMITS.bytes,
      records: 65,
      cells: 65,
      maxColumns: 1,
      maxCellChars,
      scannedChars: 1,
    },
    rows,
  };
}

function fixedSplitBundle(artifact: RetainedImportSource): RetainedImportSourceBundle {
  const encoded = canonicalJson(artifact);
  const payloads: string[] = [];
  for (let index = 0; index < 13; index += 1) payloads.push(encoded.slice(index * 300_000, (index + 1) * 300_000));
  payloads.push(encoded.slice(3_900_000));
  assert.equal(payloads.length, 14);
  assert.ok(payloads.every((payload) => payload.length > 0));
  const shards = payloads.map((payload, ordinal) => ({
    version: 1 as const,
    ordinal,
    payload,
    digest: digest(["vertsai.import.retained-source-shard", 1, ordinal, payload]),
  }));
  assert.ok(shards.every((shard) => encoder.encode(JSON.stringify(shard)).byteLength <= PHASE_3_WORKFLOW_LIMITS.sourceShardBytes));
  const schema = {
    version: 1 as const,
    delimiter: artifact.delimiter,
    columns: artifact.headers.map((header, ordinal) => ({ ordinal, header })),
  };
  return {
    manifest: {
      version: 1,
      artifactVersion: 1,
      parserVersion: 1,
      artifactDigest: artifact.artifactDigest,
      retainedDigest: digest(["vertsai.import.retained-source", 1, artifact]),
      filename: artifact.filename,
      originalBytes: artifact.originalBytes,
      schema,
      fingerprint: fingerprintSourceSchema(schema),
      metrics: { ...artifact.metrics },
      shardCount: shards.length,
      serializedBytes: encoder.encode(encoded).byteLength,
    },
    shards,
  };
}

function bundleByteLength(bundle: RetainedImportSourceBundle): number {
  return encoder.encode(JSON.stringify(bundle)).byteLength;
}

function exactBundleBoundary(target: number): RetainedImportSourceBundle {
  let low = 1_950_000;
  let high = 2_097_000;
  let selected = low;
  let selectedBytes = 0;
  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    const candidate = fixedSplitBundle(backslashArtifact(mid));
    const bytes = bundleByteLength(candidate);
    if (bytes <= target) {
      selected = mid;
      selectedBytes = bytes;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  const difference = target - selectedBytes;
  assert.ok(difference >= 0 && difference <= 4, `bundle boundary gap ${difference}`);
  const exact = fixedSplitBundle(backslashArtifact(selected, difference));
  assert.equal(bundleByteLength(exact), target);
  return exact;
}

describe("Phase 3 retained source parsing", () => {
  it("accepts unknown providers without provider or semantic output", () => {
    const artifact = parsed("Nebula Clock,Odd Token\nraw,UNKNOWN");
    assert.deepEqual(artifact.headers, ["Nebula Clock", "Odd Token"]);
    assert.deepEqual(artifact.rows[0]!.cells, ["raw", "UNKNOWN"]);
    assert.deepEqual(Object.keys(artifact), ["version", "parserVersion", "artifactDigest", "filename", "originalBytes", "delimiter", "headers", "metrics", "rows"]);
  });

  it("preserves all four explicit delimiters and automatic detection", () => {
    for (const delimiter of [",", ";", "\t", "|"] as const) {
      const text = `A${delimiter}B\nleft${delimiter}right`;
      assert.deepEqual(parsed(text, "d.csv", delimiter).rows[0]!.cells, ["left", "right"]);
      assert.equal(parsed(text, "d.csv", null).delimiter, delimiter);
    }
  });

  it("matches unchanged parser headers, cells, lines, delimiter, and metrics exactly", () => {
    const text = ' A ,B\r\n"one\ntwo","say ""yes"""\r\n 003 , +4 ';
    const direct = readCsv(text, ",");
    assert.ok(direct.ok);
    if (!direct.ok) return;
    const artifact = parsed(text);
    assert.equal(artifact.delimiter, direct.table.delimiter);
    assert.deepEqual(artifact.headers, direct.table.header);
    assert.deepEqual(artifact.rows.map((row) => ({ line: row.line, cells: row.cells })), direct.table.rows.map((row) => ({ line: row.line, cells: row.cells })));
    assert.deepEqual(artifact.metrics, direct.metrics);
  });

  it("preserves lexical values, whitespace, empty strings, signs, and leading zeros", () => {
    const artifact = parsed("A,B,C,D,E,F\n 001 ,+2,-0,0,UNKNOWN,N/A\n,,,,,");
    assert.deepEqual(artifact.rows[0]!.cells, [" 001 ", "+2", "-0", "0", "UNKNOWN", "N/A"]);
    assert.deepEqual(artifact.rows[1]!.cells, ["", "", "", "", "", ""]);
  });

  it("retains BOM bytes in the original digest while preserving parser behavior", () => {
    const text = "\ufeffA,B\n1,2";
    const artifact = parsed(text);
    assert.deepEqual(artifact.headers, ["A", "B"]);
    assert.equal(artifact.artifactDigest, createHash("sha256").update(encoder.encode(text)).digest("hex"));
    assert.notEqual(artifact.artifactDigest, createHash("sha256").update(encoder.encode(text.slice(1))).digest("hex"));
  });

  it("preserves combining and supplementary-plane Unicode through every API", () => {
    const value = "e\u0301-😀";
    const artifact = parsed(`A\n${value}`);
    const json = canonicalJson(artifact);
    const decoded = decodeRetainedImportSourceJson(json);
    assert.ok(decoded.ok);
    const bundle = bundled(artifact);
    const verified = verifyRetainedImportSource(JSON.parse(JSON.stringify(bundle)));
    assert.ok(verified.ok);
    if (decoded.ok && verified.ok) {
      assert.equal(decoded.value.rows[0]!.cells[0], value);
      assert.equal(verified.value.rows[0]!.cells[0], value);
    }
  });

  it("maps parser failures without repair", () => {
    const cases: Array<[string, string]> = [
      ['A,B\n"bad,2', "malformed-quotes"],
      ["A,B\n1", "row-width"],
      ["A,A\n1,2", "duplicate-header"],
      ["A,B\n\0,2", "invalid-text"],
      ["A,B\n\ufffd,2", "invalid-text"],
      ["", "empty"],
      ["A,B", "no-data-rows"],
    ];
    for (const [text, reason] of cases) {
      const result = parseRetainedImportSource({ text, filename: "x.csv", delimiter: "," });
      assert.equal(result.ok, false);
      if (!result.ok) {
        assert.equal(result.code, "source-csv-invalid");
        if (result.code === "source-csv-invalid") assert.equal(result.reason, reason);
      }
    }
  });

  it("keeps first-record-as-header behavior and multiple empty headers", () => {
    assert.deepEqual(parsed("1,2\n3,4").headers, ["1", "2"]);
    const empty = parsed(",A,\n1,2,3");
    assert.deepEqual(empty.headers, ["", "A", ""]);
    assert.deepEqual(empty.rows[0]!.cells, ["1", "2", "3"]);
  });

  it("accepts ambiguous matching headers without collapsing ordinals", () => {
    const artifact = parsed("Trade ID,trade_id\na,b");
    const fingerprint = fingerprintSourceSchema({ version: 1, delimiter: artifact.delimiter, columns: artifact.headers.map((header, ordinal) => ({ ordinal, header })) });
    assert.deepEqual(fingerprint.ambiguousMatchingHeaders, ["tradeid"]);
  });

  it("enforces header and column boundaries", () => {
    assert.ok(parseRetainedImportSource({ text: `${"H".repeat(512)}\nx`, filename: "x.csv", delimiter: "," }).ok);
    assert.deepEqual(parseRetainedImportSource({ text: `${"H".repeat(513)}\nx`, filename: "x.csv", delimiter: "," }), { ok: false, code: "source-resource-limit" });
    const columns128 = Array.from({ length: 128 }, (_, index) => `H${index}`).join(",");
    const values128 = Array.from({ length: 128 }, () => "x").join(",");
    assert.ok(parseRetainedImportSource({ text: `${columns128}\n${values128}`, filename: "x.csv", delimiter: "," }).ok);
    const columns129 = Array.from({ length: 129 }, (_, index) => `H${index}`).join(",");
    const values129 = Array.from({ length: 129 }, () => "x").join(",");
    assert.deepEqual(parseRetainedImportSource({ text: `${columns129}\n${values129}`, filename: "x.csv", delimiter: "," }), { ok: false, code: "source-resource-limit" });
  });

  it("enforces record, cell, and aggregate-cell boundaries", () => {
    const rows20k = `H\n${Array.from({ length: 20_000 }, () => "x").join("\n")}`;
    assert.ok(parseRetainedImportSource({ text: rows20k, filename: "x.csv", delimiter: "," }).ok);
    assert.deepEqual(parseRetainedImportSource({ text: `${rows20k}\nx`, filename: "x.csv", delimiter: "," }), { ok: false, code: "source-resource-limit" });
    assert.ok(parseRetainedImportSource({ text: `H\n${"x".repeat(32_768)}`, filename: "x.csv", delimiter: "," }).ok);
    assert.deepEqual(parseRetainedImportSource({ text: `H\n${"x".repeat(32_769)}`, filename: "x.csv", delimiter: "," }), { ok: false, code: "source-resource-limit" });
    const header = Array.from({ length: 100 }, (_, index) => `H${index}`).join(",");
    const row = Array.from({ length: 100 }, () => "x").join(",");
    const exact = `${header}\n${Array.from({ length: 4_999 }, () => row).join("\n")}`;
    assert.ok(encoder.encode(exact).byteLength < CSV_LIMITS.bytes);
    assert.ok(parseRetainedImportSource({ text: exact, filename: "x.csv", delimiter: "," }).ok);
    assert.deepEqual(parseRetainedImportSource({ text: `${exact}\n${row}`, filename: "x.csv", delimiter: "," }), { ok: false, code: "source-resource-limit" });
  });

  it("does not apply the Phase 2 edge ceiling to a valid retained source", () => {
    const header = Array.from({ length: 128 }, (_, index) => `H${index}`).join(",");
    const row = Array.from({ length: 128 }, () => "x").join(",");
    const text = `${header}\n${Array.from({ length: 2_100 }, () => row).join("\n")}`;
    const result = parseRetainedImportSource({ text, filename: "x.csv", delimiter: "," });
    assert.ok(result.ok);
    if (result.ok) assert.ok(result.value.metrics.cells > 256_000);
  });

  it("counts UTF-8 input bytes and rejects lone surrogates", () => {
    const text = `H\n${"é".repeat(1_048_576)}`;
    assert.ok(text.length < CSV_LIMITS.bytes);
    assert.ok(encoder.encode(text).byteLength > CSV_LIMITS.bytes);
    assert.deepEqual(parseRetainedImportSource({ text, filename: "x.csv", delimiter: "," }), { ok: false, code: "source-resource-limit" });
    for (const invalid of ["\ud800", "\udc00"]) {
      assert.deepEqual(parseRetainedImportSource({ text: `H\n${invalid}`, filename: "x.csv", delimiter: "," }), { ok: false, code: "source-csv-invalid", reason: "invalid-text", line: null });
    }
  });

  it("accepts exactly 2,097,152 UTF-8 bytes and rejects 2,097,153", () => {
    const rows = Array.from({ length: 64 }, () => "é".repeat(16_384));
    rows[0] = "é".repeat(16_352);
    const oneOver = `H\n${rows.join("\n")}`;
    rows[0] = `x${rows[0]!.slice(1)}`;
    const exact = `H\n${rows.join("\n")}`;
    assert.equal(encoder.encode(exact).byteLength, 2_097_152);
    assert.equal(encoder.encode(oneOver).byteLength, 2_097_153);
    assert.ok(exact.length < CSV_LIMITS.bytes && oneOver.length < CSV_LIMITS.bytes);
    assert.equal(rows.length, 64);
    assert.ok(rows.every((row) => row.length <= CSV_LIMITS.cellChars));
    const accepted = parseRetainedImportSource({ text: exact, filename: "exact.csv", delimiter: "," });
    assert.ok(accepted.ok);
    assert.deepEqual(parseRetainedImportSource({ text: oneOver, filename: "over.csv", delimiter: "," }), { ok: false, code: "source-resource-limit" });
  });

  it("sanitizes filenames exactly and enforces metadata/name bounds", () => {
    assert.equal(parsed("H\nx", "/tmp/report.csv").filename, "report.csv");
    assert.equal(parsed("H\nx", "C:\\tmp\\report.csv").filename, "report.csv");
    assert.equal(parsed("H\nx", "\u0001 \t ").filename, "import.csv");
    assert.equal(parsed("H\nx", "/\ud800/report.csv").filename, "report.csv");
    assert.deepEqual(parseRetainedImportSource({ text: "H\nx", filename: "/tmp/\ud800.csv", delimiter: "," }), { ok: false, code: "source-runtime-invalid" });
    assert.equal(parsed("H\nx", "x".repeat(255)).filename.length, 255);
    assert.deepEqual(parseRetainedImportSource({ text: "H\nx", filename: "x".repeat(256), delimiter: "," }), { ok: false, code: "source-resource-limit" });
    assert.deepEqual(parseRetainedImportSource({ text: "H\nx", filename: "x".repeat(9_000), delimiter: "," }), { ok: false, code: "source-resource-limit" });
    let reads = 0;
    const request = { filename: "x.csv", delimiter: "," } as Record<string, unknown>;
    Object.defineProperty(request, "text", { enumerable: true, get() { reads += 1; return "H\nx"; } });
    assert.deepEqual(parseRetainedImportSource(request), { ok: false, code: "source-runtime-invalid" });
    assert.equal(reads, 0);
  });
});

describe("Phase 3 retained source decoding", () => {
  it("rejects missing, extra, and inconsistent artifact fields", () => {
    const artifact = parsed();
    const extra = { ...artifact, accountId: "forbidden" };
    assert.deepEqual(decodeRetainedImportSource(extra), { ok: false, code: "source-runtime-invalid" });
    const missing = clone(artifact) as unknown as Record<string, unknown>;
    delete missing.filename;
    assert.deepEqual(decodeRetainedImportSource(missing), { ok: false, code: "source-runtime-invalid" });
    for (const mutation of [
      (value: RetainedImportSource) => { (value.rows[0] as { sourceOrdinal: number }).sourceOrdinal = 2; },
      (value: RetainedImportSource) => { (value.rows[0] as { line: number }).line = 1; },
      (value: RetainedImportSource) => { (value.rows[0] as unknown as { cells: string[] }).cells.pop(); },
      (value: RetainedImportSource) => { value.metrics.records += 1; },
    ]) {
      const changed = clone(artifact);
      mutation(changed);
      assert.equal(decodeRetainedImportSource(changed).ok, false);
    }
    for (const kind of ["row", "metrics"] as const) {
      for (const extraKey of [false, true]) {
        const changed = clone(artifact);
        const target = kind === "row" ? changed.rows[0]! : changed.metrics;
        if (extraKey) (target as unknown as Record<string, unknown>).authority = "forbidden";
        else delete (target as unknown as Record<string, unknown>)[kind === "row" ? "line" : "records"];
        assert.deepEqual(decodeRetainedImportSource(changed), { ok: false, code: "source-runtime-invalid" });
      }
    }
  });

  it("rejects every inconsistent metric relation and invalid row geometry", () => {
    const base = parsed("A,B\n1,2\n3,4");
    const runtimeMutations: Array<(value: RetainedImportSource) => void> = [
      (value) => { value.metrics.bytes += 1; },
      (value) => { value.metrics.records += 1; },
      (value) => { value.metrics.cells += 1; },
      (value) => { value.metrics.maxColumns += 1; },
      (value) => { value.metrics.maxCellChars = 0; },
      (value) => { value.metrics.scannedChars = 0; },
      (value) => { (value.rows[1] as { line: number }).line = value.rows[0]!.line; },
      (value) => { (value.rows[1] as { line: number }).line = value.rows[0]!.line - 1; },
      (value) => { (value.rows[0]!.cells as string[]).pop(); },
    ];
    for (const mutate of runtimeMutations) {
      const changed = clone(base);
      mutate(changed);
      assert.deepEqual(decodeRetainedImportSource(changed), { ok: false, code: "source-runtime-invalid" });
    }
    const cellLimit = clone(base);
    cellLimit.metrics.maxCellChars = CSV_LIMITS.cellChars + 1;
    assert.deepEqual(decodeRetainedImportSource(cellLimit), { ok: false, code: "source-resource-limit" });
    const scanLimit = clone(base);
    scanLimit.metrics.scannedChars = scanLimit.originalBytes * 5 + 1;
    assert.deepEqual(decodeRetainedImportSource(scanLimit), { ok: false, code: "source-resource-limit" });
  });

  it("distinguishes unsupported versions from malformed versions", () => {
    for (const key of ["version", "parserVersion"] as const) {
      const unsupported = clone(parsed()) as unknown as Record<string, unknown>;
      unsupported[key] = 2;
      assert.deepEqual(decodeRetainedImportSource(unsupported), { ok: false, code: "source-version-unsupported" });
      const invalid = clone(parsed()) as unknown as Record<string, unknown>;
      invalid[key] = "1";
      assert.deepEqual(decodeRetainedImportSource(invalid), { ok: false, code: "source-runtime-invalid" });
    }
  });

  it("accepts null-prototype records and rejects hostile runtime shapes without invoking getters", () => {
    const artifact = parsed();
    const nullRoot = Object.assign(Object.create(null) as Record<string, unknown>, artifact);
    assert.ok(decodeRetainedImportSource(nullRoot).ok);
    let reads = 0;
    const getter = clone(artifact) as unknown as Record<string, unknown>;
    Object.defineProperty(getter, "filename", { enumerable: true, get() { reads += 1; return "x.csv"; } });
    assert.deepEqual(decodeRetainedImportSource(getter), { ok: false, code: "source-runtime-invalid" });
    assert.equal(reads, 0);
    const sparse = clone(artifact);
    delete (sparse.rows as Array<unknown>)[0];
    assert.deepEqual(decodeRetainedImportSource(sparse), { ok: false, code: "source-runtime-invalid" });
    const arraySymbol = clone(artifact);
    (arraySymbol.headers as string[] & Record<symbol, unknown>)[Symbol("x")] = true;
    assert.deepEqual(decodeRetainedImportSource(arraySymbol), { ok: false, code: "source-runtime-invalid" });
    const symbol = clone(artifact) as RetainedImportSource & Record<symbol, unknown>;
    symbol[Symbol("x")] = true;
    assert.deepEqual(decodeRetainedImportSource(symbol), { ok: false, code: "source-runtime-invalid" });
    const exotic = Object.assign(Object.create({}), artifact);
    assert.deepEqual(decodeRetainedImportSource(exotic), { ok: false, code: "source-runtime-invalid" });
    for (const invalid of [new Map(), new Set(), 1n, () => undefined]) {
      const changed = clone(artifact) as unknown as Record<string, unknown>;
      changed.metrics = invalid;
      assert.deepEqual(decodeRetainedImportSource(changed), { ok: false, code: "source-runtime-invalid" });
    }
    const hidden = clone(artifact);
    Object.defineProperty(hidden.metrics, "bytes", { value: hidden.metrics.bytes, enumerable: false });
    assert.deepEqual(decodeRetainedImportSource(hidden), { ok: false, code: "source-runtime-invalid" });
    const nestedNull = clone(artifact);
    nestedNull.metrics = Object.assign(Object.create(null) as typeof nestedNull.metrics, nestedNull.metrics);
    (nestedNull.rows as Array<unknown>)[0] = Object.assign(Object.create(null) as object, nestedNull.rows[0]);
    assert.ok(decodeRetainedImportSource(nestedNull).ok);
    const rowGetter = clone(artifact);
    Object.defineProperty(rowGetter.rows[0], "line", { enumerable: true, get() { reads += 1; return 2; } });
    assert.deepEqual(decodeRetainedImportSource(rowGetter), { ok: false, code: "source-runtime-invalid" });
    const cellGetter = clone(artifact);
    Object.defineProperty(cellGetter.rows[0]!.cells, "0", { enumerable: true, get() { reads += 1; return "x"; } });
    assert.deepEqual(decodeRetainedImportSource(cellGetter), { ok: false, code: "source-runtime-invalid" });
    const metricGetter = clone(artifact);
    Object.defineProperty(metricGetter.metrics, "bytes", { enumerable: true, get() { reads += 1; return artifact.originalBytes; } });
    assert.deepEqual(decodeRetainedImportSource(metricGetter), { ok: false, code: "source-runtime-invalid" });
    assert.equal(reads, 0);
    const extraArray = clone(artifact);
    (extraArray.rows as unknown as Record<string, unknown>).extra = true;
    assert.deepEqual(decodeRetainedImportSource(extraArray), { ok: false, code: "source-runtime-invalid" });
    const exoticArray = clone(artifact);
    Object.setPrototypeOf(exoticArray.headers, null);
    assert.deepEqual(decodeRetainedImportSource(exoticArray), { ok: false, code: "source-runtime-invalid" });
    const rowCycle = clone(artifact);
    (rowCycle.rows as unknown as unknown[])[0] = rowCycle.rows;
    assert.deepEqual(decodeRetainedImportSource(rowCycle), { ok: false, code: "source-runtime-invalid" });
    const cellCycle = clone(artifact);
    (cellCycle.rows[0]!.cells as unknown as unknown[])[0] = cellCycle.rows[0]!.cells;
    assert.deepEqual(decodeRetainedImportSource(cellCycle), { ok: false, code: "source-runtime-invalid" });
  });

  it("round-trips prototype-like literal headers without using them as keys", () => {
    const artifact = parsed("__proto__,constructor,prototype\na,b,c");
    const verified = verifyRetainedImportSource(bundled(artifact));
    assert.ok(verified.ok);
    if (verified.ok) assert.deepEqual(verified.value.headers, ["__proto__", "constructor", "prototype"]);
    assert.deepEqual(parseRetainedImportSource({ text: "H\nx", filename: "x.csv", delimiter: ",", accountId: "forbidden" }), { ok: false, code: "source-runtime-invalid" });
  });

  it("returns detached records and arrays", () => {
    const input = parsed();
    const result = decodeRetainedImportSource(input);
    assert.ok(result.ok);
    if (!result.ok) return;
    const snapshot = clone(result.value);
    (input.headers as string[])[0] = "mutated";
    (input.rows[0]!.cells as string[])[0] = "mutated";
    input.metrics.bytes = 1;
    assert.deepEqual(result.value, snapshot);
    assert.notEqual(result.value.headers, input.headers);
    assert.notEqual(result.value.rows, input.rows);
    assert.notEqual(result.value.rows[0]!.cells, input.rows[0]!.cells);
    assert.notEqual(result.value.metrics, input.metrics);
  });

  it("canonicalizes object insertion order deterministically", () => {
    const artifact = parsed();
    const reordered = Object.fromEntries(Object.entries(artifact).reverse());
    reordered.metrics = Object.fromEntries(Object.entries(artifact.metrics).reverse());
    reordered.rows = artifact.rows.map((row) => Object.fromEntries(Object.entries(row).reverse()));
    const first = encodeRetainedImportSource(artifact);
    const second = encodeRetainedImportSource(reordered);
    assert.ok(first.ok && second.ok);
    if (first.ok && second.ok) assert.equal(first.value, second.value);
  });

  it("enforces exact 6,000,000 and 6,000,001 UTF-8 serialized boundaries", () => {
    const accepted = artifactWithSerializedBytes(6_000_000);
    const rejected = artifactWithSerializedBytes(6_000_001);
    assert.equal(encoder.encode(JSON.stringify(accepted)).byteLength, 6_000_000);
    assert.equal(encoder.encode(JSON.stringify(rejected)).byteLength, 6_000_001);
    assert.ok(JSON.stringify(accepted).length < 6_000_000);
    assert.ok(JSON.stringify(rejected).length < 6_000_000);
    assert.ok(decodeRetainedImportSource(accepted).ok);
    assert.ok(encodeRetainedImportSource(accepted).ok);
    assert.ok(decodeRetainedImportSourceJson(JSON.stringify(accepted)).ok);
    assert.deepEqual(decodeRetainedImportSource(rejected), { ok: false, code: "source-resource-limit" });
    assert.deepEqual(encodeRetainedImportSource(rejected), { ok: false, code: "source-resource-limit" });
    assert.deepEqual(decodeRetainedImportSourceJson(JSON.stringify(rejected)), { ok: false, code: "source-resource-limit" });
  });

  it("accounts incrementally for every JSON escape and UTF-8 width", () => {
    const artifact = parsed('A,B,C,D,E\n"\u0001\u0002","say ""yes""",\\,漢,😀');
    const encoded = encodeRetainedImportSource(artifact);
    assert.ok(encoded.ok);
    if (encoded.ok) assert.equal(encoder.encode(encoded.value).byteLength, encoder.encode(JSON.stringify(artifact)).byteLength);
  });

  it("rejects oversized retained input in a bounded child for all decoding consumers", { timeout: 15_000 }, () => {
    const script = `
      import { decodeRetainedImportSource, encodeRetainedImportSource, shardRetainedImportSource } from './lib/trading/import/retained-source.ts';
      import { inspectImportSource } from './lib/trading/import/inspection.ts';
      const cell = 'x'.repeat(32768);
      const headers = Array.from({ length: 64 }, (_, index) => 'H' + index);
      const rows = Array.from({ length: 32 }, (_, sourceOrdinal) => ({ sourceOrdinal, line: sourceOrdinal + 2, cells: Array(64).fill(cell) }));
      const artifact = { version: 1, parserVersion: 1, artifactDigest: 'a'.repeat(64), filename: 'large.csv', originalBytes: 2097152, delimiter: ',', headers, metrics: { bytes: 2097152, records: 33, cells: 2112, maxColumns: 64, maxCellChars: 32768, scannedChars: 1 }, rows };
      const results = [decodeRetainedImportSource, encodeRetainedImportSource, shardRetainedImportSource, inspectImportSource].map((fn) => fn(artifact));
      process.stdout.write(JSON.stringify(results));
    `;
    const child = spawnSync(process.execPath, ["--max-old-space-size=128", "--experimental-strip-types", "--input-type=module", "-e", script], {
      cwd: process.cwd(),
      encoding: "utf8",
      timeout: 10_000,
      maxBuffer: 1_000_000,
    });
    assert.equal(child.error, undefined);
    assert.equal(child.status, 0, child.stderr);
    assert.deepEqual(JSON.parse(child.stdout), Array.from({ length: 4 }, () => ({ ok: false, code: "source-resource-limit" })));
  });

  it("bounds and validates JSON decoding", () => {
    assert.deepEqual(decodeRetainedImportSourceJson(1), { ok: false, code: "source-runtime-invalid" });
    assert.deepEqual(decodeRetainedImportSourceJson("{"), { ok: false, code: "source-runtime-invalid" });
    assert.deepEqual(decodeRetainedImportSourceJson("é".repeat(3_000_001)), { ok: false, code: "source-resource-limit" });
  });
});

describe("Phase 3 retained source sharding and verification", () => {
  it("terminates surrogate-safe shard search and chooses every maximal nonfinal shard", { timeout: 15_000 }, () => {
    const script = `
      import { parseRetainedImportSource, shardRetainedImportSource } from './lib/trading/import/retained-source.ts';
      const text = 'A\\n' + Array.from({ length: 100 }, () => '😀'.repeat(2000)).join('\\n');
      const parsed = parseRetainedImportSource({ text, filename: 'emoji.csv', delimiter: ',' });
      const result = parsed.ok ? shardRetainedImportSource(parsed.value) : parsed;
      process.stdout.write(JSON.stringify({ bytes: new TextEncoder().encode(text).byteLength, ok: result.ok }));
    `;
    const child = spawnSync(process.execPath, ["--experimental-strip-types", "--input-type=module", "-e", script], {
      cwd: process.cwd(),
      encoding: "utf8",
      timeout: 10_000,
      maxBuffer: 1_000_000,
    });
    assert.equal(child.error, undefined);
    assert.equal(child.status, 0, child.stderr);
    assert.deepEqual(JSON.parse(child.stdout), { bytes: 800_101, ok: true });

    for (const prefix of ["", "x", "xx", "xxx"]) {
      const text = `A\n${prefix}${Array.from({ length: 100 }, () => "😀".repeat(2_000)).join("\n")}`;
      const artifact = parsed(text, "emoji.csv", ",");
      const first = shardRetainedImportSource(artifact);
      const second = shardRetainedImportSource(artifact);
      assert.ok(first.ok && second.ok);
      if (!first.ok || !second.ok) continue;
      assert.deepEqual(first.value, second.value);
      assert.equal(first.value.shards.map((shard) => shard.payload).join(""), canonicalJson(artifact));
      for (const [index, shard] of first.value.shards.entries()) {
        assert.equal(shard.payload.isWellFormed(), true);
        assert.ok(encoder.encode(JSON.stringify(shard)).byteLength <= PHASE_3_WORKFLOW_LIMITS.sourceShardBytes);
        if (index + 1 < first.value.shards.length) {
          const following = first.value.shards[index + 1]!.payload;
          const nextCodePoint = String.fromCodePoint(following.codePointAt(0)!);
          const extendedPayload = shard.payload + nextCodePoint;
          const extended = {
            version: 1,
            ordinal: shard.ordinal,
            payload: extendedPayload,
            digest: digest(["vertsai.import.retained-source-shard", 1, shard.ordinal, extendedPayload]),
          };
          assert.ok(encoder.encode(JSON.stringify(extended)).byteLength > PHASE_3_WORKFLOW_LIMITS.sourceShardBytes);
        }
      }
    }
  });

  it("verifies fingerprints whose accepted normalization expands beyond header length", () => {
    for (const header of ["\ufb03".repeat(171), "\ufdfa".repeat(512)]) {
      const artifact = parsed(`${header}\nx`, "normalization.csv", ",");
      const bundle = bundled(artifact);
      const direct = fingerprintSourceSchema(bundle.manifest.schema);
      assert.deepEqual(bundle.manifest.fingerprint, direct);
      assert.ok(direct.normalizedHeaders[0]!.length > 512);
      assert.ok(verifyRetainedImportSource(bundle).ok);
    }
    const first = "\ufb03".repeat(171);
    const second = `${"\ufb03".repeat(170)}\ufb00i`;
    const artifact = parsed(`${first},${second}\na,b`, "ambiguous.csv", ",");
    const bundle = bundled(artifact);
    assert.equal(bundle.manifest.fingerprint.normalizedHeaders[0]!.length, 513);
    assert.deepEqual(bundle.manifest.fingerprint.ambiguousMatchingHeaders, ["ffi".repeat(171)]);
    assert.deepEqual(bundle.manifest.fingerprint, fingerprintSourceSchema(bundle.manifest.schema));
    assert.ok(verifyRetainedImportSource(bundle).ok);
    for (const key of ["normalizedHeaders", "ambiguousMatchingHeaders"] as const) {
      const changed = clone(bundle);
      (changed.manifest.fingerprint[key] as string[])[0] += "x";
      assert.deepEqual(verifyRetainedImportSource(changed), { ok: false, code: "source-integrity-invalid" });
    }
  });

  it("uses the specified original, retained, and shard digest formulas", () => {
    const text = "A,B\n1,2";
    const artifact = parsed(text);
    const bundle = bundled(artifact);
    assert.equal(artifact.artifactDigest, createHash("sha256").update(encoder.encode(text)).digest("hex"));
    assert.notEqual(artifact.artifactDigest, digest(text));
    assert.equal(bundle.manifest.retainedDigest, digest(["vertsai.import.retained-source", 1, artifact]));
    for (const shard of bundle.shards) assert.equal(shard.digest, digest(["vertsai.import.retained-source-shard", 1, shard.ordinal, shard.payload]));
  });

  it("sizes complete shard documents, preserves Unicode boundaries, and joins exactly", () => {
    const row = `😀${"\\\"é".repeat(10_000)}`;
    const text = `A\n${Array.from({ length: 20 }, () => `"${row.replaceAll('"', '""')}"`).join("\n")}`;
    const artifact = parsed(text);
    const result = shardRetainedImportSource(artifact);
    assert.ok(result.ok);
    if (!result.ok) return;
    assert.ok(result.value.shards.length > 1);
    for (const [index, shard] of result.value.shards.entries()) {
      assert.equal(shard.ordinal, index);
      assert.ok(encoder.encode(JSON.stringify(shard)).byteLength <= PHASE_3_WORKFLOW_LIMITS.sourceShardBytes);
      const last = shard.payload.charCodeAt(shard.payload.length - 1);
      assert.ok(last < 0xd800 || last > 0xdbff);
    }
    assert.equal(result.value.shards.map((shard) => shard.payload).join(""), canonicalJson(artifact));
  });

  it("accepts a complete 700,000-byte shard document and rejects 700,001 bytes", () => {
    const artifact = parsed(`A\n${Array.from({ length: 24 }, () => "x".repeat(32_000)).join("\n")}`);
    const accepted = bundled(artifact);
    assert.ok(accepted.shards.length > 1);
    assert.equal(encoder.encode(JSON.stringify(accepted.shards[0])).byteLength, 700_000);
    assert.ok(verifyRetainedImportSource(accepted).ok);
    const over = clone(accepted);
    const moved = over.shards[1]!.payload[0]!;
    (over.shards[0] as { payload: string; digest: string }).payload += moved;
    (over.shards[1] as { payload: string; digest: string }).payload = over.shards[1]!.payload.slice(1);
    for (const shard of over.shards) {
      (shard as { digest: string }).digest = digest(["vertsai.import.retained-source-shard", 1, shard.ordinal, shard.payload]);
    }
    assert.equal(over.shards.map((shard) => shard.payload).join(""), canonicalJson(artifact));
    assert.equal(encoder.encode(JSON.stringify(over.shards[0])).byteLength, 700_001);
    assert.deepEqual(verifyRetainedImportSource(over), { ok: false, code: "source-resource-limit" });
  });

  it("accepts an exact 8,000,000-byte bundle and rejects 8,000,001 bytes", { timeout: 30_000 }, () => {
    const accepted = exactBundleBoundary(8_000_000);
    assert.equal(bundleByteLength(accepted), 8_000_000);
    assert.equal(accepted.manifest.metrics.records, 65);
    assert.equal(accepted.manifest.metrics.cells, 65);
    assert.equal(accepted.shards.length, 14);
    assert.ok(verifyRetainedImportSource(accepted).ok);
    const over = exactBundleBoundary(8_000_001);
    assert.equal(bundleByteLength(over), 8_000_001);
    assert.deepEqual(verifyRetainedImportSource(over), { ok: false, code: "source-resource-limit" });
  });

  it("round-trips from the bundle without the original CSV", () => {
    const artifact = parsed('A,B\n" exact ",😀\n0,N/A');
    const bundle = JSON.parse(JSON.stringify(bundled(artifact))) as unknown;
    const verified = verifyRetainedImportSource(bundle);
    assert.ok(verified.ok);
    if (verified.ok) assert.deepEqual(verified.value, artifact);
  });

  it("rejects missing, reordered, duplicate, and payload-corrupted shards", () => {
    const artifact = parsed(`A\n${Array.from({ length: 24 }, () => "x".repeat(32_000)).join("\n")}`);
    const original = bundled(artifact);
    assert.ok(original.shards.length > 1);
    const missing = clone(original);
    (missing.shards as unknown[]).pop();
    assert.deepEqual(verifyRetainedImportSource(missing), { ok: false, code: "source-integrity-invalid" });
    const reordered = clone(original);
    (reordered.shards as unknown[]).reverse();
    assert.deepEqual(verifyRetainedImportSource(reordered), { ok: false, code: "source-integrity-invalid" });
    const duplicate = clone(original);
    (duplicate.shards as unknown as unknown[])[1] = clone(duplicate.shards[0]);
    assert.deepEqual(verifyRetainedImportSource(duplicate), { ok: false, code: "source-integrity-invalid" });
    const wrongOrdinal = clone(original);
    (wrongOrdinal.shards[0] as { ordinal: number }).ordinal = 1;
    assert.deepEqual(verifyRetainedImportSource(wrongOrdinal), { ok: false, code: "source-integrity-invalid" });
    const corrupt = clone(original);
    const firstPayload = corrupt.shards[0]!.payload;
    (corrupt.shards[0] as { payload: string }).payload = `${firstPayload.slice(0, -1)}${firstPayload.endsWith("x") ? "y" : "x"}`;
    assert.deepEqual(verifyRetainedImportSource(corrupt), { ok: false, code: "source-integrity-invalid" });
  });

  it("classifies malformed shard fields before integrity mismatches", () => {
    const original = bundled();
    for (const ordinal of ["0", null, -1, 0.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      const changed = clone(original) as unknown as { shards: Array<Record<string, unknown>> };
      changed.shards[0]!.ordinal = ordinal;
      assert.deepEqual(verifyRetainedImportSource(changed), { ok: false, code: "source-runtime-invalid" });
    }
    for (const payload of [1, null, {}, [], ""]) {
      const changed = clone(original) as unknown as { shards: Array<Record<string, unknown>> };
      changed.shards[0]!.payload = payload;
      assert.deepEqual(verifyRetainedImportSource(changed), { ok: false, code: "source-runtime-invalid" });
    }
    const wrongPosition = clone(original) as unknown as { shards: Array<Record<string, unknown>> };
    wrongPosition.shards[0]!.ordinal = 1;
    assert.deepEqual(verifyRetainedImportSource(wrongPosition), { ok: false, code: "source-integrity-invalid" });
    const stale = clone(original) as unknown as { shards: Array<Record<string, unknown>> };
    const payload = stale.shards[0]!.payload as string;
    stale.shards[0]!.payload = `${payload.slice(0, -1)}x`;
    assert.deepEqual(verifyRetainedImportSource(stale), { ok: false, code: "source-integrity-invalid" });
  });

  it("binds every manifest value to the retained artifact", () => {
    const original = bundled();
    const mutations: Array<(value: RetainedImportSourceBundle) => void> = [
      (value) => { value.manifest.retainedDigest = "0".repeat(64); },
      (value) => { value.manifest.artifactDigest = "0".repeat(64); },
      (value) => { value.manifest.filename = "other.csv"; },
      (value) => { value.manifest.originalBytes += 1; },
      (value) => { value.manifest.metrics.scannedChars += 1; },
      (value) => { (value.manifest.schema.columns[0] as { header: string }).header = "Other"; },
      (value) => { value.manifest.fingerprint.structural = "0".repeat(64); },
    ];
    for (const mutate of mutations) {
      const changed = clone(original);
      mutate(changed);
      assert.deepEqual(verifyRetainedImportSource(changed), { ok: false, code: "source-integrity-invalid" });
    }
  });

  it("rejects noncanonical artifact JSON even with recomputed transport hashes", () => {
    const bundle = clone(bundled());
    const artifact = parsed();
    const noncanonical = JSON.stringify(Object.fromEntries(Object.entries(artifact).reverse()));
    assert.equal(encoder.encode(noncanonical).byteLength, bundle.manifest.serializedBytes);
    const shard = bundle.shards[0] as { ordinal: number; payload: string; digest: string };
    shard.payload = noncanonical;
    shard.digest = digest(["vertsai.import.retained-source-shard", 1, 0, noncanonical]);
    assert.deepEqual(verifyRetainedImportSource(bundle), { ok: false, code: "source-integrity-invalid" });
  });

  it("enforces shard count and version categories", () => {
    const bundle = clone(bundled());
    bundle.manifest.shardCount = 17;
    assert.deepEqual(verifyRetainedImportSource(bundle), { ok: false, code: "source-resource-limit" });
    const unsupported = clone(bundled()) as unknown as { manifest: { version: number } };
    unsupported.manifest.version = 2;
    assert.deepEqual(verifyRetainedImportSource(unsupported), { ok: false, code: "source-version-unsupported" });
  });

  it("distinguishes unsupported and malformed versions at every bundle level", () => {
    type VersionedBundle = {
      manifest: {
        version: unknown;
        artifactVersion: unknown;
        parserVersion: unknown;
        schema: { version: unknown };
        fingerprint: { version: unknown };
      };
      shards: Array<{ version: unknown }>;
    };
    const mutations: Array<(bundle: VersionedBundle, value: unknown) => void> = [
      (bundle, value) => { bundle.manifest.version = value; },
      (bundle, value) => { bundle.manifest.artifactVersion = value; },
      (bundle, value) => { bundle.manifest.parserVersion = value; },
      (bundle, value) => { bundle.manifest.schema.version = value; },
      (bundle, value) => { bundle.manifest.fingerprint.version = value; },
      (bundle, value) => { bundle.shards[0].version = value; },
    ];
    for (const mutate of mutations) {
      const unsupported = clone(bundled()) as unknown as VersionedBundle;
      mutate(unsupported, 2);
      assert.deepEqual(verifyRetainedImportSource(unsupported), { ok: false, code: "source-version-unsupported" });
      const malformed = clone(bundled()) as unknown as VersionedBundle;
      mutate(malformed, "1");
      assert.deepEqual(verifyRetainedImportSource(malformed), { ok: false, code: "source-runtime-invalid" });
    }
  });

  it("accepts nested null-prototype bundle records and rejects hostile descriptors without getter reads", () => {
    const ordinary = clone(bundled());
    const nullBundle = Object.assign(Object.create(null) as Record<string, unknown>, ordinary) as unknown as RetainedImportSourceBundle;
    nullBundle.manifest = Object.assign(Object.create(null) as object, ordinary.manifest) as typeof ordinary.manifest;
    nullBundle.manifest.schema = Object.assign(Object.create(null) as object, ordinary.manifest.schema) as typeof ordinary.manifest.schema;
    nullBundle.manifest.fingerprint = Object.assign(Object.create(null) as object, ordinary.manifest.fingerprint) as typeof ordinary.manifest.fingerprint;
    nullBundle.manifest.metrics = Object.assign(Object.create(null) as object, ordinary.manifest.metrics) as typeof ordinary.manifest.metrics;
    (nullBundle.shards as unknown as unknown[])[0] = Object.assign(Object.create(null) as object, ordinary.shards[0]);
    assert.ok(verifyRetainedImportSource(nullBundle).ok);

    let reads = 0;
    const manifestGetter = clone(ordinary);
    Object.defineProperty(manifestGetter.manifest, "filename", { enumerable: true, get() { reads += 1; return "input.csv"; } });
    assert.deepEqual(verifyRetainedImportSource(manifestGetter), { ok: false, code: "source-runtime-invalid" });
    const shardGetter = clone(ordinary);
    Object.defineProperty(shardGetter.shards[0], "payload", { enumerable: true, get() { reads += 1; return "{}"; } });
    assert.deepEqual(verifyRetainedImportSource(shardGetter), { ok: false, code: "source-runtime-invalid" });
    assert.equal(reads, 0);

    for (const path of ["manifest", "schema", "fingerprint", "shard"] as const) {
      const hidden = clone(ordinary);
      const target = path === "manifest" ? hidden.manifest
        : path === "schema" ? hidden.manifest.schema
          : path === "fingerprint" ? hidden.manifest.fingerprint
            : hidden.shards[0]!;
      const key = Object.keys(target)[0]!;
      const value = (target as unknown as Record<string, unknown>)[key];
      Object.defineProperty(target, key, { value, enumerable: false });
      assert.deepEqual(verifyRetainedImportSource(hidden), { ok: false, code: "source-runtime-invalid" });
    }
    const extraAuthority = clone(ordinary) as unknown as { manifest: Record<string, unknown> };
    extraAuthority.manifest.authority = "forbidden";
    assert.deepEqual(verifyRetainedImportSource(extraAuthority), { ok: false, code: "source-runtime-invalid" });
  });

  it("requires exact keys on every verification record", () => {
    type MutableBundleRecords = {
      manifest: Record<string, unknown> & {
        schema: Record<string, unknown> & { columns: Array<Record<string, unknown>> };
        fingerprint: Record<string, unknown>;
        metrics: Record<string, unknown>;
      };
      shards: Array<Record<string, unknown>>;
    };
    const cases: Array<["root" | "manifest" | "schema" | "column" | "fingerprint" | "metrics" | "shard", string]> = [
      ["root", "manifest"],
      ["manifest", "filename"],
      ["schema", "delimiter"],
      ["column", "header"],
      ["fingerprint", "matching"],
      ["metrics", "records"],
      ["shard", "digest"],
    ];
    for (const [kind, key] of cases) {
      for (const extra of [false, true]) {
        const changed = clone(bundled()) as unknown as MutableBundleRecords;
        const target = kind === "root" ? changed as unknown as Record<string, unknown>
          : kind === "manifest" ? changed.manifest
          : kind === "schema" ? changed.manifest.schema
            : kind === "column" ? changed.manifest.schema.columns[0]!
            : kind === "fingerprint" ? changed.manifest.fingerprint
              : kind === "metrics" ? changed.manifest.metrics
              : changed.shards[0];
        if (extra) target.forbidden = true;
        else delete target[key];
        assert.deepEqual(verifyRetainedImportSource(changed), { ok: false, code: "source-runtime-invalid" });
      }
    }
  });

  it("returns verification output detached in both directions", () => {
    const input = bundled();
    const inputSnapshot = clone(input);
    const result = verifyRetainedImportSource(input);
    assert.ok(result.ok);
    if (!result.ok) return;
    const resultSnapshot = clone(result.value);
    (input.shards[0] as { payload: string }).payload = "changed";
    input.manifest.filename = "changed.csv";
    assert.deepEqual(result.value, resultSnapshot);
    const mutatedInputSnapshot = clone(input);
    (result.value.headers as string[])[0] = "changed";
    (result.value.rows[0]!.cells as string[])[0] = "changed";
    assert.deepEqual(input, mutatedInputSnapshot);
    assert.deepEqual(inputSnapshot, bundled());
  });
});

describe("Phase 3 source inspection", () => {
  it("samples exactly the first 100 rows and scans full-column emptiness", () => {
    const rows = Array.from({ length: 101 }, (_, index) => index === 100 ? "late,101" : ` ,${index}`);
    const artifact = parsed(`Blank,Value\n${rows.join("\n")}`);
    const result = inspectImportSource(artifact);
    assert.ok(result.ok);
    if (!result.ok) return;
    assert.equal(result.value.sampledRowCount, 100);
    assert.equal(result.value.sampleRows.length, 100);
    assert.equal(result.value.sampleComplete, false);
    assert.equal(result.value.sampleRows[99]!.cells[1], "99");
    assert.equal(result.value.columns[0]!.sampledEmptyCells, 100);
    assert.equal(result.value.columns[0]!.sampledNonEmptyCells, 0);
    assert.equal(result.value.columns[0]!.entirelyEmpty, false);
  });

  it("reports empty headers, exact fingerprint parity, and no semantic fields", () => {
    const artifact = parsed(",Value\n,UNKNOWN");
    const result = inspectImportSource(artifact);
    assert.ok(result.ok);
    if (!result.ok) return;
    const direct = fingerprintSourceSchema({ version: 1, delimiter: artifact.delimiter, columns: artifact.headers.map((header, ordinal) => ({ ordinal, header })) });
    assert.equal(result.value.structuralSchemaFingerprint, direct.structural);
    assert.equal(result.value.columns[0]!.emptyHeader, true);
    assert.deepEqual(Object.keys(result.value), ["version", "structuralSchemaFingerprint", "columnCount", "rowCount", "sampledRowCount", "sampleComplete", "columns", "sampleRows"]);
  });

  it("returns detached samples", () => {
    const artifact = parsed();
    const result = inspectImportSource(artifact);
    assert.ok(result.ok);
    if (!result.ok) return;
    const before = clone(result.value);
    (artifact.rows[0]!.cells as string[])[0] = "changed";
    assert.deepEqual(result.value, before);
    assert.notEqual(result.value.sampleRows[0]!.cells, artifact.rows[0]!.cells);
    const artifactAfterInputMutation = clone(artifact);
    (result.value.sampleRows[0]!.cells as string[])[0] = "output-change";
    assert.deepEqual(artifact, artifactAfterInputMutation);
  });

  it("keeps structural fingerprint drift and nondrift behavior", () => {
    const base = parsed("A,B\n1,2", "first.csv", ",");
    const dataChange = parsed("A,B\n9,8", "second.csv", ",");
    const renamed = parsed("A,C\n1,2", "first.csv", ",");
    const reorderedColumns = parsed("B,A\n2,1", "first.csv", ",");
    const changedDelimiter = parsed("A;B\n1;2", "first.csv", ";");
    const reorderedRows = parsed("A,B\n3,4\n1,2", "other.csv", ",");
    const quoted = parsed('A,B\r\n"1",2\r\n3,4', "quoted.csv", ",");
    const first = inspectImportSource(base);
    const second = inspectImportSource(dataChange);
    const third = inspectImportSource(renamed);
    const fourth = inspectImportSource(reorderedColumns);
    const fifth = inspectImportSource(changedDelimiter);
    const sixth = inspectImportSource(reorderedRows);
    const seventh = inspectImportSource(quoted);
    assert.ok(first.ok && second.ok && third.ok && fourth.ok && fifth.ok && sixth.ok && seventh.ok);
    if (first.ok && second.ok && third.ok && fourth.ok && fifth.ok && sixth.ok && seventh.ok) {
      assert.equal(first.value.structuralSchemaFingerprint, second.value.structuralSchemaFingerprint);
      assert.notEqual(first.value.structuralSchemaFingerprint, third.value.structuralSchemaFingerprint);
      assert.notEqual(first.value.structuralSchemaFingerprint, fourth.value.structuralSchemaFingerprint);
      assert.notEqual(first.value.structuralSchemaFingerprint, fifth.value.structuralSchemaFingerprint);
      assert.equal(first.value.structuralSchemaFingerprint, sixth.value.structuralSchemaFingerprint);
      assert.equal(first.value.structuralSchemaFingerprint, seventh.value.structuralSchemaFingerprint);
    }
  });
});
