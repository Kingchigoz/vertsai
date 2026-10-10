import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { CanonicalMappingTarget } from "../lib/trading/import/mapping-spec.ts";
import {
  suggestImportMappings,
  type ImportMappingSuggestions,
} from "../lib/trading/import/mapping-suggestions.ts";
import {
  decodeRetainedImportSource,
  parseRetainedImportSource,
  type RetainedImportSource,
  type RetainedSourceResult,
} from "../lib/trading/import/retained-source.ts";
import { fingerprintSourceSchema } from "../lib/trading/import/schema-fingerprint.ts";
import { PHASE_3_WORKFLOW_LIMITS as L } from "../lib/trading/import/workflow-contract.ts";

const aliasCases: readonly [CanonicalMappingTarget, readonly string[]][] = [
  ["timestamp", ["timestamp", "datetime", "executiontimestamp", "executiondatetime"]],
  ["timestamp.date", ["date", "executiondate", "tradedate"]],
  ["timestamp.time", ["time", "executiontime", "tradetime"]],
  ["instrument.symbol", ["symbol", "ticker", "instrumentsymbol"]],
  ["instrument.market", ["market", "assetclass", "instrumenttype"]],
  ["instrument.venue", ["venue", "exchange"]],
  ["instrument.securityId", ["securityid", "isin"]],
  ["instrument.settlementCurrency", ["settlementcurrency"]],
  ["instrument.underlying", ["underlying", "underlyingsymbol"]],
  ["instrument.expiry", ["expiry", "expiration", "expirationdate"]],
  ["instrument.strike", ["strike", "strikeprice"]],
  ["instrument.optionRight", ["optionright", "putcall"]],
  ["instrument.multiplier", ["multiplier", "contractmultiplier"]],
  ["instrument.root", ["root", "rootsymbol"]],
  ["instrument.contractMonth", ["contractmonth"]],
  ["instrument.tickSize", ["ticksize"]],
  ["instrument.tickValue", ["tickvalue"]],
  ["instrument.base", ["basecurrency", "baseasset"]],
  ["instrument.quote", ["quotecurrency", "quoteasset"]],
  ["instrument.lotSize", ["lotsize"]],
  ["instrument.contractSize", ["contractsize"]],
  ["instrument.underlyingKind", ["underlyingkind"]],
  ["instrument.settlement", ["settlementtype"]],
  ["instrument.pnlModel", ["pnlmodel"]],
  ["action", ["action", "side", "buysell"]],
  ["quantity", ["quantity", "qty", "size", "volume"]],
  ["quantityUnit", ["quantityunit", "qtyunit"]],
  ["price", ["price", "executionprice", "fillprice"]],
  ["price.denomination", ["pricedenomination"]],
  ["currency", ["currency", "ccy"]],
  ["external.executionId", ["executionid", "execid", "fillid"]],
  ["external.orderId", ["orderid"]],
  ["external.accountRef", ["accountid", "accountref"]],
  ["financial.commission", ["commission", "commissions"]],
  ["financial.executionFee", ["executionfee", "fee", "fees"]],
  ["financial.otherFee", ["otherfee", "otherfees", "fee", "fees"]],
  ["financial.reportedGrossPnl", ["grosspnl", "grossprofitloss", "pnl", "profitloss"]],
  ["financial.reportedNetPnl", ["netpnl", "netprofitloss", "pnl", "profitloss"]],
] as const;

function csvCell(value: string, delimiter: string): string {
  return value.includes(delimiter) || /["\r\n]/.test(value)
    ? `"${value.replaceAll('"', '""')}"`
    : value;
}

function source(
  headers: readonly string[],
  rows: readonly (readonly string[])[] = [headers.map(() => "value")],
  delimiter: "," | ";" | "\t" | "|" = ",",
  filename = "unknown.csv",
): RetainedImportSource {
  const text = [headers, ...rows]
    .map((row) => row.map((cell) => csvCell(cell, delimiter)).join(delimiter))
    .join("\n");
  const result = parseRetainedImportSource({ text, filename, delimiter });
  assert.equal(result.ok, true, JSON.stringify(result));
  return (result as { ok: true; value: RetainedImportSource }).value;
}

function report(input: unknown): ImportMappingSuggestions {
  const result = suggestImportMappings(input);
  assert.equal(result.ok, true, JSON.stringify(result));
  const value = (result as { ok: true; value: ImportMappingSuggestions }).value;
  assert.ok(value.suggestions.length <= L.suggestions);
  assert.ok(value.suggestions.every((item) => item.evidence.length <= L.evidencePerSuggestion));
  assert.ok(new TextEncoder().encode(JSON.stringify(value)).byteLength <= L.displayPageBytes);
  return value;
}

function expectedFailure(input: unknown): void {
  const decoded = decodeRetainedImportSource(input);
  assert.equal(decoded.ok, false);
  assert.deepEqual(suggestImportMappings(input), decoded);
}

function targets(value: ImportMappingSuggestions): CanonicalMappingTarget[] {
  return value.suggestions.map((suggestion) => suggestion.target);
}

function nullRecords(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(nullRecords);
  if (value && typeof value === "object") {
    const result: Record<string, unknown> = Object.create(null);
    for (const [key, child] of Object.entries(value)) result[key] = nullRecords(child);
    return result;
  }
  return value;
}

describe("Phase 3 provider-neutral mapping suggestions", () => {
  it("suggests an unknown generic schema without provider or readiness authority", () => {
    const value = report(source(
      ["Timestamp", "Symbol", "Side", "Qty", "Price", "Commission", "Currency"],
      [["2026-01-02T03:04:05Z", "ABC", "BUY", "2", "12.50", "1.00", "USD"]],
    ));
    assert.deepEqual(value.suggestions.map((item) => [item.target, item.input.ordinal]), [
      ["timestamp", 0], ["instrument.symbol", 1], ["action", 2], ["quantity", 3],
      ["price", 4], ["currency", 6], ["financial.commission", 5],
    ]);
    assert.ok(value.suggestions.every((item) => item.confirmationRequired === true));
    assert.deepEqual(Object.keys(value), [
      "version", "structuralSchemaFingerprint", "sampledRowCount", "sampleComplete",
      "suggestions", "unmatchedColumnOrdinals", "suppressedSuggestionCount",
    ]);
    const encoded = JSON.stringify(value);
    for (const forbidden of ["provider", "readiness", "origin", "ownerUid", "accountId", "confirmationRef"]) {
      assert.equal(encoded.includes(forbidden), false);
    }
    const first = value.suggestions[0]!;
    assert.deepEqual(Object.keys(first), ["id", "target", "input", "confidence", "confirmationRequired", "evidence", "ambiguities"]);
    assert.deepEqual(Object.keys(first.input), ["kind", "ordinal", "header"]);
    assert.deepEqual(Object.keys(first.evidence[0]!), ["kind", "normalizedHeader", "alias"]);
    assert.deepEqual(Object.keys(first.evidence[1]!), ["kind", "profile"]);
    if (first.evidence[1]!.kind === "sample-profile") {
      assert.deepEqual(Object.keys(first.evidence[1]!.profile), [
        "sampledRows", "emptyCells", "nonEmptyCells", "decimalShapeCells", "dateShapeCells",
        "timeShapeCells", "offsetTimestampShapeCells", "currencyCodeShapeCells",
      ]);
    }
  });

  it("implements every fixed alias and the complete target table exactly", () => {
    for (const [target, aliases] of aliasCases) {
      for (const alias of aliases) {
        const found = targets(report(source([alias], [["x"]])));
        const expected = alias === "fee" || alias === "fees"
          ? ["financial.executionFee", "financial.otherFee"]
          : alias === "pnl" || alias === "profitloss"
            ? ["financial.reportedGrossPnl", "financial.reportedNetPnl"]
            : [target];
        assert.deepEqual(found, expected, `${target}:${alias}`);
      }
    }
  });

  it("uses accepted header normalization while preserving the raw header", () => {
    for (const header of ["Execution_ID", "Execution-ID", "Execution ID"]) {
      const value = report(source([header]));
      assert.deepEqual(targets(value), ["external.executionId"]);
      assert.equal(value.suggestions[0]!.input.header, header);
    }
    assert.deepEqual(targets(report(source(["Ｓｙｍｂｏｌ"]))), ["instrument.symbol"]);
  });

  it("does not use substrings or unsupported identity and money shortcuts", () => {
    const headers = ["mysymbol", "symbolcomment", "priceestimate", "Trade ID", "ID", "Cost", "Total Cost", "Amount"];
    const value = report(source(headers));
    assert.deepEqual(value.suggestions, []);
    assert.deepEqual(value.unmatchedColumnOrdinals, headers.map((_, ordinal) => ordinal));
  });

  it("does not create candidates from plausible values or an empty header", () => {
    const unknown = report(source(["Alpha", "Beta"], [["2026-01-02T03:04:05Z", "10.25"]]));
    assert.deepEqual(unknown.suggestions, []);
    assert.deepEqual(unknown.unmatchedColumnOrdinals, [0, 1]);
    const blank = report(source(["", "Alpha"], [["x", "y"]]));
    assert.deepEqual(blank.suggestions, []);
    assert.deepEqual(blank.unmatchedColumnOrdinals, [0, 1]);
  });

  it("preserves deliberate fee and P&L ambiguity without adding financial semantics", () => {
    for (const [header, expected] of [
      ["Fee", ["financial.executionFee", "financial.otherFee"]],
      ["PnL", ["financial.reportedGrossPnl", "financial.reportedNetPnl"]],
    ] as const) {
      const value = report(source([header], [["1"]]));
      assert.deepEqual(targets(value), expected);
      assert.ok(value.suggestions.every((item) => item.confidence === "tentative"));
      assert.ok(value.suggestions.every((item) => item.ambiguities.includes("column-matches-multiple-targets")));
      assert.equal(JSON.stringify(value).includes("financialSemantics"), false);
    }
  });

  it("calculates ambiguity from the complete pool before per-target truncation", () => {
    const value = report(source(["Qty", "Quantity", "Size", "Volume"], [["1", "2", "3", "4"]]));
    assert.deepEqual(value.suggestions.map((item) => item.input.ordinal), [0, 1, 2]);
    assert.equal(value.suppressedSuggestionCount, 1);
    assert.ok(value.suggestions.every((item) => item.ambiguities.includes("multiple-columns-for-target")));
    assert.ok(value.suggestions.every((item) => item.confidence === "tentative"));
  });

  it("keeps normalized duplicate headers as distinct tentative ordinals", () => {
    const value = report(source(["Symbol", "symbol"], [["A", "B"]]));
    assert.deepEqual(value.suggestions.map((item) => item.input.ordinal), [0, 1]);
    for (const item of value.suggestions) {
      assert.deepEqual(item.ambiguities, ["multiple-columns-for-target", "duplicate-matching-header"]);
    }
  });

  it("marks an empty sample tentative and keeps lexical evidence non-authoritative", () => {
    const empty = report(source(["Price", "Other"], [["  ", "keeps-row"]]));
    const suggestion = empty.suggestions[0]!;
    assert.equal(suggestion.confidence, "tentative");
    assert.deepEqual(suggestion.ambiguities, ["no-nonempty-sample"]);
    assert.deepEqual(suggestion.evidence[1], {
      kind: "sample-profile",
      profile: {
        sampledRows: 1, emptyCells: 1, nonEmptyCells: 0, decimalShapeCells: 0,
        dateShapeCells: 0, timeShapeCells: 0, offsetTimestampShapeCells: 0,
        currencyCodeShapeCells: 0,
      },
    });
    const invalidNumber = report(source(["Price"], [["not-a-number"]])).suggestions[0]!;
    assert.equal(invalidNumber.confidence, "strong");
    assert.equal(invalidNumber.evidence[1]!.kind, "sample-profile");
    if (invalidNumber.evidence[1]!.kind === "sample-profile") {
      assert.equal(invalidNumber.evidence[1]!.profile.decimalShapeCells, 0);
    }
  });

  it("samples only the first 100 rows with exact completeness boundaries", () => {
    for (const count of [99, 100, 101]) {
      const rows = Array.from({ length: count }, (_, index) => [index === 100 ? "no" : "1"]);
      const value = report(source(["Quantity"], rows));
      assert.equal(value.sampledRowCount, Math.min(count, 100));
      assert.equal(value.sampleComplete, count <= 100);
      const evidence = value.suggestions[0]!.evidence[1]!;
      assert.equal(evidence.kind, "sample-profile");
      if (evidence.kind === "sample-profile") {
        assert.equal(evidence.profile.decimalShapeCells, Math.min(count, 100));
      }
    }
  });

  it("is stable across sampled row order and ignores changes after row 100", () => {
    const firstHundred = Array.from({ length: 100 }, (_, index) => [index % 2 ? "1" : "ABC"]);
    const a = report(source(["Price"], [...firstHundred, ["tail-a"]]));
    const b = report(source(["Price"], [...firstHundred].reverse().concat([["tail-a"]])));
    const c = report(source(["Price"], [...firstHundred, ["tail-b"]]));
    assert.deepEqual(a, b);
    assert.deepEqual(a, c);
  });

  it("counts every exact lexical shape without interpreting it", () => {
    const values = [
      "1", "-1.25", "+1,25", "2026-01-02", "02/01/2026", "9999-99-99",
      "12:34", "12:34:56.123 PM", "2026-01-02T03:04:05Z",
      "2026-01-02 03:04:05+01:30", "ABC", "USD", "usd", " ", "no",
    ];
    const item = report(source(["Price", "Other"], values.map((value) => [value, "keeps-row"]))).suggestions[0]!;
    const evidence = item.evidence[1]!;
    assert.equal(evidence.kind, "sample-profile");
    if (evidence.kind === "sample-profile") {
      assert.deepEqual(evidence.profile, {
        sampledRows: 15, emptyCells: 1, nonEmptyCells: 14, decimalShapeCells: 3,
        dateShapeCells: 3, timeShapeCells: 2, offsetTimestampShapeCells: 2,
        currencyCodeShapeCells: 2,
      });
    }
    assert.equal(item.confidence, "strong");
    assert.equal(JSON.stringify(item).includes("normalizedTimestamp"), false);
  });

  it("counts quoted decimal-comma evidence without choosing separator semantics", () => {
    const item = report(source(["Price"], [["1,234"]])).suggestions[0]!;
    const evidence = item.evidence[1]!;
    assert.equal(evidence.kind, "sample-profile");
    if (evidence.kind === "sample-profile") assert.equal(evidence.profile.decimalShapeCells, 1);
    assert.equal(JSON.stringify(item).includes("decimalSeparator"), false);
  });

  it("returns deterministic detached reports and never mutates the source", () => {
    const input = source(["Symbol", "Price"], [["ABC", "1"]]);
    const inputSnapshot = structuredClone(input);
    const first = report(input);
    const second = report(input);
    const secondSnapshot = structuredClone(second);
    assert.deepEqual(first, second);
    assert.notEqual(first, second);
    assert.notEqual(first.suggestions, second.suggestions);
    assert.notEqual(first.unmatchedColumnOrdinals, second.unmatchedColumnOrdinals);
    assert.notEqual(first.suggestions[0], second.suggestions[0]);
    assert.notEqual(first.suggestions[0]!.input, second.suggestions[0]!.input);
    assert.notEqual(first.suggestions[0]!.evidence, second.suggestions[0]!.evidence);
    const firstProfile = first.suggestions[0]!.evidence[1];
    const secondProfile = second.suggestions[0]!.evidence[1];
    assert.equal(firstProfile?.kind, "sample-profile");
    assert.equal(secondProfile?.kind, "sample-profile");
    if (firstProfile?.kind === "sample-profile" && secondProfile?.kind === "sample-profile") {
      assert.notEqual(firstProfile.profile, secondProfile.profile);
      (firstProfile.profile as { sampledRows: number }).sampledRows = 99;
    }
    (first.suggestions as unknown[]).pop();
    (first.unmatchedColumnOrdinals as number[]).push(99);
    (first.suggestions[0] as { id: string }).id = "changed";
    assert.deepEqual(second, secondSnapshot);
    assert.deepEqual(input, inputSnapshot);
  });

  it("reuses the exact accepted structural fingerprint and drift semantics", () => {
    const input = source(["Symbol", "Price"], [["ABC", "1"]], ",", "a.csv");
    const direct = fingerprintSourceSchema({
      version: 1,
      delimiter: input.delimiter,
      columns: input.headers.map((header, ordinal) => ({ ordinal, header })),
    });
    assert.equal(report(input).structuralSchemaFingerprint, direct.structural);
    const reordered = report(source(["Price", "Symbol"], [["1", "ABC"]]));
    const semicolon = report(source(["Symbol", "Price"], [["ABC", "1"]], ";"));
    assert.notEqual(reordered.structuralSchemaFingerprint, direct.structural);
    assert.notEqual(semicolon.structuralSchemaFingerprint, direct.structural);
    assert.equal(report(source(["Symbol", "Price"], [["XYZ", "2"]], ",", "b.csv")).structuralSchemaFingerprint, direct.structural);
  });

  it("handles 128 columns and emits the reachable maximum 114 suggestions", () => {
    const maximumColumns = Array.from({ length: 128 }, (_, index) => index === 127 ? "Price" : `Unknown${index}`);
    const columns = report(source(maximumColumns));
    assert.deepEqual(columns.suggestions.map((item) => item.input.ordinal), [127]);
    assert.equal(columns.unmatchedColumnOrdinals.length, 127);

    const rawHeaders = aliasCases.flatMap(([, aliases]) => {
      const alias = aliases[0]!;
      return [alias, alias.toUpperCase(), alias[0]!.toUpperCase() + alias.slice(1)];
    });
    assert.equal(rawHeaders.length, 114);
    const maximum = report(source(rawHeaders));
    assert.equal(maximum.suggestions.length, 114);
    assert.equal(maximum.suppressedSuggestionCount, 0);
    for (const [target] of aliasCases) {
      assert.equal(maximum.suggestions.filter((item) => item.target === target).length, 3);
    }
  });

  it("always respects global, per-target, evidence, and response-byte limits", () => {
    const headers = aliasCases.flatMap(([, aliases]) => {
      const alias = aliases[0]!;
      return [alias, alias.toUpperCase(), alias[0]!.toUpperCase() + alias.slice(1)];
    });
    const value = report(source(headers));
    assert.ok(value.suggestions.length <= L.suggestions);
    for (const [target] of aliasCases) {
      assert.ok(value.suggestions.filter((item) => item.target === target).length <= L.suggestionsPerTarget);
    }
    assert.ok(value.suggestions.every((item) => item.evidence.length === 2 && item.evidence.length <= L.evidencePerSuggestion));
    assert.ok(new TextEncoder().encode(JSON.stringify(value)).byteLength <= L.displayPageBytes);
  });

  it("propagates accepted decoder failures exactly", () => {
    const valid = source(["Symbol"], [["ABC"]]);
    const oversizedHeader = structuredClone(valid) as unknown as { headers: string[] };
    oversizedHeader.headers[0] = "x".repeat(513);
    const malformedRow = structuredClone(valid) as unknown as { rows: Array<{ cells: string[] }> };
    malformedRow.rows[0]!.cells.push("extra");
    const oversizedCell = structuredClone(valid) as unknown as { rows: Array<{ cells: string[] }> };
    oversizedCell.rows[0]!.cells[0] = "x".repeat(32_769);
    const oversizedRows = structuredClone(valid) as unknown as {
      rows: Array<{ sourceOrdinal: number; line: number; cells: string[] }>;
    };
    oversizedRows.rows = Array.from({ length: 20_001 }, (_, sourceOrdinal) => ({
      sourceOrdinal,
      line: sourceOrdinal + 2,
      cells: ["ABC"],
    }));
    const artifactLimit = structuredClone(valid) as unknown as {
      headers: string[];
      rows: Array<{ sourceOrdinal: number; line: number; cells: string[] }>;
      metrics: { records: number; cells: number; maxColumns: number; maxCellChars: number };
    };
    artifactLimit.headers = Array.from({ length: 128 }, (_, ordinal) => `H${ordinal}`);
    artifactLimit.rows = Array.from({ length: 3_900 }, (_, sourceOrdinal) => ({
      sourceOrdinal,
      line: sourceOrdinal + 2,
      cells: Array.from({ length: 128 }, () => "12345678901"),
    }));
    artifactLimit.metrics.records = 3_901;
    artifactLimit.metrics.cells = 3_901 * 128;
    artifactLimit.metrics.maxColumns = 128;
    artifactLimit.metrics.maxCellChars = 11;
    const extra = { ...valid, extra: true };
    for (const invalid of [oversizedHeader, malformedRow, oversizedCell, oversizedRows, artifactLimit, extra, { ...valid, version: 2 }]) {
      expectedFailure(invalid);
    }
  });

  it("does not reintroduce the obsolete 256,000-edge ceiling", () => {
    const headers = Array.from({ length: 14 }, (_, index) => index === 0 ? "Symbol" : `U${index}`);
    const rows = Array.from({ length: 19_000 }, () => headers.map(() => "x"));
    const input = source(headers, rows);
    assert.ok(input.metrics.cells > 256_000);
    const value = report(input);
    assert.equal(value.sampledRowCount, 100);
    assert.equal(value.sampleComplete, false);
    assert.deepEqual(targets(value), ["instrument.symbol"]);
  });

  it("accepts nested null-prototype records and returns detached output", () => {
    const input = nullRecords(source(["Symbol"], [["ABC"]]));
    const value = report(input);
    assert.deepEqual(targets(value), ["instrument.symbol"]);
    assert.notEqual(value, input);
  });

  it("rejects accessors without invoking them", () => {
    const valid = source(["Symbol"], [["ABC"]]);
    let reads = 0;
    const root = { ...valid };
    Object.defineProperty(root, "headers", { enumerable: true, get() { reads += 1; throw new Error("read"); } });
    expectedFailure(root);
    const nested = structuredClone(valid);
    Object.defineProperty(nested.rows[0]!, "cells", { enumerable: true, get() { reads += 1; throw new Error("read"); } });
    expectedFailure(nested);
    assert.equal(reads, 0);
  });

  it("fails closed for hostile JSON-like runtime values", () => {
    const valid = source(["Symbol"], [["ABC"]]);
    const hidden = structuredClone(valid);
    Object.defineProperty(hidden, "headers", { value: hidden.headers, enumerable: false });
    const sparse = structuredClone(valid);
    delete (sparse.rows as Array<unknown>)[0];
    const cycle = structuredClone(valid) as RetainedImportSource & { self?: unknown };
    cycle.self = cycle;
    const exotic = Object.assign(Object.create({ inherited: true }), valid);
    const symbolKey = { ...valid, [Symbol("extra")]: true };
    for (const invalid of [null, new Map(), new Set(), 1n, Symbol("x"), () => {}, hidden, sparse, cycle, exotic, symbolKey]) {
      expectedFailure(invalid);
    }
  });

  it("rejects extra, missing, prototype-key, and unsupported-version shapes", () => {
    const valid = source(["Symbol"], [["ABC"]]);
    const missing = { ...valid } as Partial<RetainedImportSource>;
    delete missing.metrics;
    const prototypeKey = JSON.parse(JSON.stringify(valid)) as Record<string, unknown>;
    Object.defineProperty(prototypeKey, "__proto__", { value: "payload", enumerable: true });
    const nestedExtra = structuredClone(valid) as unknown as { rows: Array<Record<string, unknown>> };
    nestedExtra.rows[0]!.extra = true;
    const nestedMissing = structuredClone(valid) as unknown as { rows: Array<Record<string, unknown>> };
    delete nestedMissing.rows[0]!.line;
    for (const invalid of [{ ...valid, extra: true }, missing, nestedExtra, nestedMissing, prototypeKey, { ...valid, version: 2 }]) {
      expectedFailure(invalid);
    }
    assert.equal(Object.getPrototypeOf({}), Object.prototype);
  });

  it("preserves source evidence across both success and failure", () => {
    const valid = source(["Symbol", "Price"], [["ABC", "1"]]);
    const snapshot = structuredClone(valid);
    report(valid);
    assert.deepEqual(valid, snapshot);
    const invalid = { ...valid, extra: true };
    const invalidSnapshot = structuredClone(invalid);
    const result: RetainedSourceResult<ImportMappingSuggestions> = suggestImportMappings(invalid);
    assert.equal(result.ok, false);
    assert.deepEqual(invalid, invalidSnapshot);
  });
});
