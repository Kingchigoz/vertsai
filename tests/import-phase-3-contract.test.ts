import assert from "node:assert/strict";
import test from "node:test";

import {
  createEmptyImportMappingDraft,
  decodeImportMappingDraft,
  type ImportMappingDraft,
} from "../lib/trading/import/mapping-draft.ts";
import type { GenericMappingSpecification, MappingEntry } from "../lib/trading/import/mapping-spec.ts";
import {
  canTransitionImportSession,
  decodeImportAccountContext,
  decodeImportWorkflowContext,
  getImportMappingRevision,
  importAccountContextDigest,
  PHASE_3_WORKFLOW_LIMITS,
  type ImportAccountContext,
  type ImportSessionState,
} from "../lib/trading/import/workflow-contract.ts";

function assertDraftIsNotSpecification(draft: ImportMappingDraft): void {
  // @ts-expect-error A structurally decoded draft is not an executable specification.
  const specification: GenericMappingSpecification = draft;
  void specification;
}
void assertDraftIsNotSpecification;

const validEntry = (overrides: Partial<MappingEntry> = {}): MappingEntry => ({
  target: "quantity",
  input: { kind: "column", ordinal: 0, header: "Quantity" },
  transforms: [],
  optional: false,
  ...overrides,
});

const validFinancialSemantic = () => ({
  target: "financial.commission" as const,
  scope: "execution" as const,
  basis: "source-reported" as const,
  authority: "authoritative" as const,
  completeness: "complete" as const,
});

function draft(overrides: Partial<ImportMappingDraft> = {}): ImportMappingDraft {
  return { ...createEmptyImportMappingDraft(), ...overrides };
}

const accountContext = (): ImportAccountContext => ({
  version: 1,
  accountId: "acc-1",
  status: "active",
  currency: "USD",
  markets: ["stocks", "crypto"],
  category: "cash",
  capitalKind: "cash",
  timezone: "America/New_York",
  dayBoundaryMinutes: 0,
});

const workflowContext = () => ({
  version: 1 as const,
  rowGranularity: "execution" as const,
  sourcePrecision: { pricesAreExact: true, priceScale: 0 },
  reportedPnlSplit: "unavailable" as const,
});

function expectDraftFailure(input: unknown, code: string): void {
  assert.deepEqual(decodeImportMappingDraft(input), { ok: false, code });
}

test("empty draft factory has the exact incomplete shape", () => {
  assert.deepEqual(createEmptyImportMappingDraft(), {
    version: 1,
    entries: [],
    ignoredColumns: [],
    action: null,
    time: null,
    currency: null,
    feeSemantics: null,
    externalIdentifiers: { execution: null, order: null, "provider-account": null },
    financialSemantics: [],
    workflowContext: null,
  });
});

test("empty draft factory returns fresh nested containers", () => {
  const first = createEmptyImportMappingDraft();
  const second = createEmptyImportMappingDraft();
  const secondBeforeMutation = structuredClone(second);

  assert.notStrictEqual(first, second);
  assert.notStrictEqual(first.entries, second.entries);
  assert.notStrictEqual(first.ignoredColumns, second.ignoredColumns);
  assert.notStrictEqual(first.externalIdentifiers, second.externalIdentifiers);
  assert.notStrictEqual(first.financialSemantics, second.financialSemantics);

  const mutableFirst = first as unknown as {
    entries: MappingEntry[];
    ignoredColumns: number[];
    externalIdentifiers: { execution: { issuer: string; scope: string | null } | null };
    financialSemantics: ReturnType<typeof validFinancialSemantic>[];
  };
  mutableFirst.entries.push(validEntry());
  mutableFirst.ignoredColumns.push(0);
  mutableFirst.externalIdentifiers.execution = { issuer: "changed", scope: null };
  mutableFirst.financialSemantics.push(validFinancialSemantic());

  assert.deepEqual(second, secondBeforeMutation);
});

test("empty draft decodes as an incomplete draft", () => {
  assert.deepEqual(decodeImportMappingDraft(draft()), { ok: true, value: draft() });
});

test("successful draft decoding detaches all caller-owned data", () => {
  const input = draft({
    entries: [validEntry()],
    action: { mappings: [{ sourceValue: "B", side: "buy", positionEffect: "open" }], quantitySign: null },
  }) as unknown as { entries: Array<{ input: { header: string } }>; action: { mappings: Array<{ sourceValue: string }> } };
  const result = decodeImportMappingDraft(input);
  assert.equal(result.ok, true);
  input.entries[0]!.input.header = "mutated";
  input.action.mappings[0]!.sourceValue = "mutated";
  if (result.ok) {
    assert.equal((result.value.entries[0]!.input as { header: string }).header, "Quantity");
    assert.equal(result.value.action?.mappings[0]?.sourceValue, "B");
  }
});

test("draft root and nested null-prototype records decode", () => {
  const root = Object.assign(Object.create(null), draft({
    action: Object.assign(Object.create(null), {
      mappings: [Object.assign(Object.create(null), { sourceValue: "B", side: "buy", positionEffect: "open" })],
      quantitySign: null,
    }),
    time: Object.assign(Object.create(null), {
      format: null,
      timezone: Object.assign(Object.create(null), { kind: "confirmed", value: "Mars/Olympus" }),
      dstFold: null,
    }),
    externalIdentifiers: Object.assign(Object.create(null), {
      execution: Object.assign(Object.create(null), { issuer: "bad issuer still draft", scope: null }),
      order: null,
      "provider-account": null,
    }),
  }));
  const result = decodeImportMappingDraft(root);
  assert.equal(result.ok, true);
  if (result.ok) assert.equal(Object.getPrototypeOf(result.value), Object.prototype);
});

test("every required draft root property is required", () => {
  for (const key of Object.keys(draft())) {
    const input = { ...draft() } as Record<string, unknown>;
    delete input[key];
    expectDraftFailure(input, "workflow-runtime-invalid");
  }
});

test("draft rejects extra authority-bearing root properties", () => {
  for (const key of ["ownerUid", "accountId", "origin", "confirmations", "mappingDigest", "executable"]) {
    expectDraftFailure({ ...draft(), [key]: "forged" }, "workflow-runtime-invalid");
  }
});

test("draft version failures distinguish unsupported integers from invalid versions", () => {
  expectDraftFailure({ ...draft(), version: 2 }, "workflow-version-unsupported");
  for (const version of [undefined, "1", 1.5, Number.NaN]) {
    const input = { ...draft(), version };
    expectDraftFailure(input, "workflow-runtime-invalid");
  }
  const missing = { ...draft() } as Record<string, unknown>;
  delete missing.version;
  expectDraftFailure(missing, "workflow-runtime-invalid");
});

test("column, constant and composition inputs are preserved exactly", () => {
  const entries: MappingEntry[] = [
    validEntry(),
    validEntry({ target: "instrument.symbol", input: { kind: "constant", value: "  es  ", confirmationRef: "forged-ref" } }),
    validEntry({ target: "timestamp", input: { kind: "compose", operation: "date-time", inputs: [{ ordinal: 1, header: "Date" }, { ordinal: 2, header: "Time" }], separator: " " } }),
    validEntry({ target: "instrument.venue", input: { kind: "compose", operation: "join", inputs: [{ ordinal: 3, header: "V1" }, { ordinal: 4, header: "V2" }], separator: "/" } }),
  ];
  assert.deepEqual(decodeImportMappingDraft(draft({ entries })), { ok: true, value: draft({ entries }) });
});

test("draft rejects unknown transforms and targets", () => {
  const transform = validEntry() as unknown as Record<string, unknown>;
  transform.transforms = [{ kind: "javascript" }];
  expectDraftFailure(draft({ entries: [transform as unknown as MappingEntry] }), "workflow-runtime-invalid");
  expectDraftFailure(draft({ entries: [{ ...validEntry(), target: "external.tradeId" } as unknown as MappingEntry] }), "workflow-runtime-invalid");
});

test("missing and unknown unavailable inputs stay distinct", () => {
  const entries: MappingEntry[] = [
    validEntry({ input: { kind: "unavailable", state: "unknown", reason: "not established" }, optional: false }),
    validEntry({ target: "price", input: { kind: "unavailable", state: "missing", reason: "not present" }, optional: false }),
  ];
  const result = decodeImportMappingDraft(draft({ entries }));
  assert.equal(result.ok, true);
  if (result.ok) assert.deepEqual(result.value.entries.map((entry) => entry.input), entries.map((entry) => entry.input));
});

test("semantic conflicts remain structurally valid drafts", () => {
  const duplicatedEntry = validEntry();
  const action = {
    mappings: [
      { sourceValue: "BUY", side: "buy" as const, positionEffect: "open" as const },
      { sourceValue: " buy ", side: "sell" as const, positionEffect: "close" as const },
    ],
    quantitySign: null,
  };
  const input = draft({
    entries: [
      duplicatedEntry,
      { ...duplicatedEntry, input: { kind: "constant", value: "not-a-number", confirmationRef: "untrusted" } },
      validEntry({ target: "instrument.market", input: { kind: "column", ordinal: 127, header: "Market" } }),
    ],
    ignoredColumns: [1, 1],
    action,
    time: { format: "not-a-format", timezone: { kind: "confirmed", value: "Mars/Olympus" }, dstFold: null },
    currency: { source: "file", value: "ZZZ", allowMixed: true },
    externalIdentifiers: { execution: { issuer: "invalid issuer!", scope: "also invalid!" }, order: null, "provider-account": null },
    financialSemantics: [validFinancialSemantic(), validFinancialSemantic()],
  });
  assert.deepEqual(decodeImportMappingDraft(input), { ok: true, value: input });
});

test("all accepted financial targets decode and false targets fail", () => {
  const targets = [
    "financial.commission",
    "financial.executionFee",
    "financial.otherFee",
    "financial.reportedGrossPnl",
    "financial.reportedNetPnl",
  ] as const;
  for (const target of targets) {
    assert.equal(decodeImportMappingDraft(draft({ financialSemantics: [{ ...validFinancialSemantic(), target }] })).ok, true);
  }
  expectDraftFailure(draft({ financialSemantics: [{ ...validFinancialSemantic(), target: "financial.totalCost" } as never] }), "workflow-runtime-invalid");
});

test("unknown nested keys are rejected in every draft section", () => {
  const cases: unknown[] = [
    { ...draft(), action: { mappings: [], quantitySign: null, confirmationRef: "x" } },
    { ...draft(), time: { format: null, timezone: null, dstFold: null, guess: true } },
    { ...draft(), currency: { source: null, value: null, allowMixed: null, fx: "none" } },
    { ...draft(), feeSemantics: { sign: null, includes: null, extra: true } },
    { ...draft(), externalIdentifiers: { execution: { issuer: "x", scope: null, confirmationRef: "x" }, order: null, "provider-account": null } },
    { ...draft(), financialSemantics: [{ ...validFinancialSemantic(), extra: true }] },
  ];
  for (const input of cases) expectDraftFailure(input, "workflow-runtime-invalid");
});

test("null policy choices remain null without default insertion", () => {
  const input = draft({
    action: { mappings: [], quantitySign: null },
    time: { format: null, timezone: null, dstFold: null },
    currency: { source: null, value: null, allowMixed: null },
    feeSemantics: { sign: null, includes: null },
  });
  assert.deepEqual(decodeImportMappingDraft(input), { ok: true, value: input });
});

test("ignored column ordinals enforce only the structural CSV bound", () => {
  assert.equal(decodeImportMappingDraft(draft({ ignoredColumns: [1, 1] })).ok, true);
  for (const ordinal of [-1, 128, 1.5, "1"]) {
    expectDraftFailure(draft({ ignoredColumns: [ordinal as number] }), "workflow-runtime-invalid");
  }
});

test("entry count boundary is 128", () => {
  assert.equal(decodeImportMappingDraft(draft({ entries: Array.from({ length: 128 }, () => validEntry()) })).ok, true);
  expectDraftFailure(draft({ entries: Array.from({ length: 129 }, () => validEntry()) }), "workflow-resource-limit");
});

test("action count boundary is 128", () => {
  const mapping = { sourceValue: "B", side: "buy" as const, positionEffect: "open" as const };
  assert.equal(decodeImportMappingDraft(draft({ action: { mappings: Array.from({ length: 128 }, () => ({ ...mapping })), quantitySign: null } })).ok, true);
  expectDraftFailure(draft({ action: { mappings: Array.from({ length: 129 }, () => ({ ...mapping })), quantitySign: null } }), "workflow-resource-limit");
});

test("ignored-column count boundary is 128", () => {
  assert.equal(decodeImportMappingDraft(draft({ ignoredColumns: Array.from({ length: 128 }, () => 0) })).ok, true);
  expectDraftFailure(draft({ ignoredColumns: Array.from({ length: 129 }, () => 0) }), "workflow-resource-limit");
});

test("financial declaration count boundary is 128", () => {
  assert.equal(decodeImportMappingDraft(draft({ financialSemantics: Array.from({ length: 128 }, validFinancialSemantic) })).ok, true);
  expectDraftFailure(draft({ financialSemantics: Array.from({ length: 129 }, validFinancialSemantic) }), "workflow-resource-limit");
});

test("composition input count boundary is eight", () => {
  const composed = (length: number): MappingEntry => validEntry({
    input: { kind: "compose", operation: "join", inputs: Array.from({ length }, (_, ordinal) => ({ ordinal, header: `H${ordinal}` })), separator: "-" },
  });
  assert.equal(decodeImportMappingDraft(draft({ entries: [composed(8)] })).ok, true);
  expectDraftFailure(draft({ entries: [composed(9)] }), "workflow-resource-limit");
});

test("transform count boundary is eight", () => {
  const transformed = (length: number): MappingEntry => validEntry({
    transforms: Array.from({ length }, () => ({ kind: "trim" as const })),
  });
  assert.equal(decodeImportMappingDraft(draft({ entries: [transformed(8)] })).ok, true);
  expectDraftFailure(draft({ entries: [transformed(9)] }), "workflow-resource-limit");
});

test("scalar and confirmation-reference length boundaries are resource limits", () => {
  const action = (length: number) => draft({ action: { mappings: [{ sourceValue: "x".repeat(length), side: "buy", positionEffect: "open" }], quantitySign: null } });
  assert.equal(decodeImportMappingDraft(action(512)).ok, true);
  expectDraftFailure(action(513), "workflow-resource-limit");
  const constant = (length: number): MappingEntry => validEntry({ input: { kind: "constant", value: "1", confirmationRef: "x".repeat(length) } });
  assert.equal(decodeImportMappingDraft(draft({ entries: [constant(160)] })).ok, true);
  expectDraftFailure(draft({ entries: [constant(161)] }), "workflow-resource-limit");
});

test("draft byte limit uses encoded JSON bytes", () => {
  const long = "é".repeat(512);
  const entries = Array.from({ length: 128 }, (_, entryIndex): MappingEntry => validEntry({
    target: entryIndex % 2 === 0 ? "quantity" : "price",
    input: {
      kind: "compose",
      operation: "join",
      inputs: Array.from({ length: 8 }, (_, ordinal) => ({ ordinal, header: `${long.slice(0, 510)}${ordinal}` })),
      separator: "\n\t\\\"éééé",
    },
  }));
  const action = {
    mappings: Array.from({ length: 128 }, () => ({ sourceValue: "x".repeat(512), side: "buy" as const, positionEffect: "open" as const })),
    quantitySign: null,
  };
  const input = draft({ entries, action, financialSemantics: Array.from({ length: 128 }, validFinancialSemantic) });
  assert.ok(new TextEncoder().encode(JSON.stringify(input)).byteLength > PHASE_3_WORKFLOW_LIMITS.draftDocumentBytes);
  expectDraftFailure(input, "workflow-resource-limit");
});

function draftAtEncodedJsonByteLength(requestedByteLength: number): ImportMappingDraft {
  const fixture = createEmptyImportMappingDraft();
  const headerParts: Array<{ ordinal: number; header: string }> = [];
  const entries = Array.from({ length: 96 }, (): MappingEntry => {
    const inputs = Array.from({ length: 8 }, (_, ordinal) => ({
      ordinal,
      header: "x".repeat(512),
    }));
    headerParts.push(...inputs);
    return {
      target: "quantity",
      input: { kind: "compose", operation: "join", inputs, separator: "-" },
      transforms: [],
      optional: false,
    };
  });
  (fixture.entries as MappingEntry[]).push(...entries);

  const encoder = new TextEncoder();
  const initialJson = JSON.stringify(fixture);
  const initialByteLength = encoder.encode(initialJson).byteLength;
  let bytesToAdd = requestedByteLength - initialByteLength;
  assert.ok(bytesToAdd >= 0);
  assert.ok(bytesToAdd <= headerParts.length * 512);

  for (const part of headerParts) {
    const replacements = Math.min(bytesToAdd, 512);
    part.header = `${"é".repeat(replacements)}${"x".repeat(512 - replacements)}`;
    assert.equal(part.header.length, 512);
    bytesToAdd -= replacements;
  }

  assert.equal(bytesToAdd, 0);
  assert.equal(JSON.stringify(fixture).length, initialJson.length);
  assert.equal(encoder.encode(JSON.stringify(fixture)).byteLength, requestedByteLength);
  return fixture;
}

test("draft byte boundary distinguishes UTF-8 bytes from string length", () => {
  const atLimit = draftAtEncodedJsonByteLength(600_000);
  const overLimit = draftAtEncodedJsonByteLength(600_001);

  assert.ok(JSON.stringify(atLimit).length < 600_000);
  assert.ok(JSON.stringify(overLimit).length < 600_000);
  assert.equal(new TextEncoder().encode(JSON.stringify(atLimit)).byteLength, 600_000);
  assert.equal(new TextEncoder().encode(JSON.stringify(overLimit)).byteLength, 600_001);

  const accepted = decodeImportMappingDraft(atLimit);
  assert.equal(accepted.ok, true);
  if (accepted.ok) {
    assert.deepEqual(accepted.value, atLimit);
    assert.notStrictEqual(accepted.value, atLimit);
    assert.notStrictEqual(accepted.value.entries, atLimit.entries);
    assert.notStrictEqual(accepted.value.entries[0]?.input, atLimit.entries[0]?.input);
  }
  assert.deepEqual(decodeImportMappingDraft(overLimit), {
    ok: false,
    code: "workflow-resource-limit",
  });
});

test("aggregate graph depth and edge overflows are resource failures", () => {
  let nested: unknown = null;
  for (let index = 0; index < 66; index += 1) nested = { nested };
  expectDraftFailure({ ...draft(), extra: nested }, "workflow-resource-limit");
  expectDraftFailure({ ...draft(), extra: Array.from({ length: 256_001 }, () => null) }, "workflow-resource-limit");
});

test("draft getters fail without invocation", () => {
  let calls = 0;
  const root = { ...draft() } as Record<string, unknown>;
  Object.defineProperty(root, "entries", { enumerable: true, get() { calls += 1; return []; } });
  expectDraftFailure(root, "workflow-runtime-invalid");
  assert.equal(calls, 0);

  const entry = validEntry() as unknown as Record<string, unknown>;
  Object.defineProperty(entry, "input", { enumerable: true, get() { calls += 1; return validEntry().input; } });
  expectDraftFailure(draft({ entries: [entry as unknown as MappingEntry] }), "workflow-runtime-invalid");
  assert.equal(calls, 0);

  const actionItem = { sourceValue: "B", side: "buy", positionEffect: "open" } as Record<string, unknown>;
  Object.defineProperty(actionItem, "sourceValue", { enumerable: true, get() { calls += 1; return "B"; } });
  expectDraftFailure({ ...draft(), action: { mappings: [actionItem], quantitySign: null } }, "workflow-runtime-invalid");
  const timezone = { kind: "confirmed", value: "America/New_York" } as Record<string, unknown>;
  Object.defineProperty(timezone, "value", { enumerable: true, get() { calls += 1; return "America/New_York"; } });
  expectDraftFailure({ ...draft(), time: { format: null, timezone, dstFold: null } }, "workflow-runtime-invalid");
  assert.equal(calls, 0);
});

test("hostile JSON-like draft structures fail safely", () => {
  class Exotic { version = 1; }
  const sparse = draft() as unknown as { entries: unknown[] };
  sparse.entries = new Array(1);
  const cyclic = draft() as unknown as Record<string, unknown>;
  cyclic.self = cyclic;
  const symbol = { ...draft(), [Symbol("hidden")]: true };
  const nonEnumerable = { ...draft() };
  Object.defineProperty(nonEnumerable, "hidden", { value: true, enumerable: false });
  const protoKey = { ...draft() } as Record<string, unknown>;
  Object.defineProperty(protoKey, "__proto__", { value: {}, enumerable: true });
  for (const value of [
    new Exotic(), sparse, cyclic, symbol, nonEnumerable, protoKey,
    () => null, 1n, undefined, new Map(), new Set(), Number.POSITIVE_INFINITY,
  ]) expectDraftFailure(value, "workflow-runtime-invalid");
});

test("account context decodes, sorts markets, and matches the fixed digest", () => {
  const input = accountContext();
  const decoded = decodeImportAccountContext(input);
  assert.equal(decoded.ok, true);
  if (decoded.ok) assert.deepEqual(decoded.value.markets, ["crypto", "stocks"]);
  assert.deepEqual(importAccountContextDigest(input), {
    ok: true,
    value: "499dbb379cbeb0092f7c1422cc0837b1fcd8e0817974b729d383ff87899ab5b2",
  });
  assert.deepEqual(input.markets, ["stocks", "crypto"]);
});

test("account digest ignores input market and object-key order", () => {
  const baseline = importAccountContextDigest(accountContext());
  const reversedMarkets = { ...accountContext(), markets: ["crypto", "stocks"] as const };
  const reordered = {
    dayBoundaryMinutes: 0,
    timezone: "America/New_York",
    capitalKind: "cash",
    category: "cash",
    markets: ["stocks", "crypto"],
    currency: "USD",
    status: "active",
    accountId: "acc-1",
    version: 1,
  };
  assert.deepEqual(importAccountContextDigest(reversedMarkets), baseline);
  assert.deepEqual(importAccountContextDigest(reordered), baseline);
});

test("every relevant account-context change alters the digest", () => {
  const baseline = importAccountContextDigest(accountContext());
  assert.equal(baseline.ok, true);
  const changes: unknown[] = [
    { ...accountContext(), accountId: "acc-2" },
    { ...accountContext(), status: "archived" },
    { ...accountContext(), currency: "CAD" },
    { ...accountContext(), markets: ["stocks"] },
    { ...accountContext(), timezone: "America/Chicago" },
    { ...accountContext(), dayBoundaryMinutes: 1 },
    { ...accountContext(), category: "prop", capitalKind: "funded" },
  ];
  for (const changed of changes) {
    const result = importAccountContextDigest(changed);
    assert.equal(result.ok, true);
    if (baseline.ok && result.ok) assert.notEqual(result.value, baseline.value);
  }
});

test("account context rejects extra fields, duplicates, and invalid account semantics", () => {
  const invalid = "workflow-account-context-invalid";
  assert.deepEqual(decodeImportAccountContext({ ...accountContext(), name: "Display" }), { ok: false, code: "workflow-runtime-invalid" });
  for (const input of [
    { ...accountContext(), markets: ["stocks", "stocks"] },
    { ...accountContext(), markets: [] },
    { ...accountContext(), markets: ["unknown"] },
    { ...accountContext(), category: "cash", capitalKind: "funded" },
    { ...accountContext(), category: "prop", capitalKind: "cash" },
    { ...accountContext(), currency: "usd" },
    { ...accountContext(), currency: "ZZZ" },
    { ...accountContext(), timezone: "Mars/Olympus" },
    { ...accountContext(), dayBoundaryMinutes: -1 },
    { ...accountContext(), dayBoundaryMinutes: 1440 },
    { ...accountContext(), dayBoundaryMinutes: 1.5 },
    { ...accountContext(), accountId: "" },
    { ...accountContext(), accountId: "a/b" },
    { ...accountContext(), accountId: "." },
    { ...accountContext(), accountId: ".." },
  ]) assert.deepEqual(decodeImportAccountContext(input), { ok: false, code: invalid });
});

test("archived account context remains structurally valid and hashable", () => {
  const input = { ...accountContext(), status: "archived" as const };
  assert.equal(decodeImportAccountContext(input).ok, true);
  assert.equal(importAccountContextDigest(input).ok, true);
});

test("account context rejects oversized local collections and strings", () => {
  assert.deepEqual(decodeImportAccountContext({ ...accountContext(), markets: Array.from({ length: 7 }, () => "stocks") }), { ok: false, code: "workflow-resource-limit" });
  assert.deepEqual(decodeImportAccountContext({ ...accountContext(), timezone: "x".repeat(513) }), { ok: false, code: "workflow-resource-limit" });
});

test("account and workflow decoders accept null-prototype records", () => {
  const account = Object.assign(Object.create(null), accountContext());
  const context = Object.assign(Object.create(null), workflowContext(), {
    sourcePrecision: Object.assign(Object.create(null), { pricesAreExact: true, priceScale: 0 }),
  });
  assert.equal(decodeImportAccountContext(account).ok, true);
  assert.equal(decodeImportWorkflowContext(context).ok, true);
});

test("workflow context accepts exact and rounded source precision", () => {
  assert.deepEqual(decodeImportWorkflowContext(workflowContext()), { ok: true, value: workflowContext() });
  const rounded = { ...workflowContext(), sourcePrecision: { pricesAreExact: false, priceScale: 12 } };
  assert.deepEqual(decodeImportWorkflowContext(rounded), { ok: true, value: rounded });
});

test("workflow context rejects invalid precision, unsupported policy, and bad versions", () => {
  for (const scale of [-1, 13, 1.5]) {
    assert.deepEqual(decodeImportWorkflowContext({ ...workflowContext(), sourcePrecision: { pricesAreExact: true, priceScale: scale } }), { ok: false, code: "workflow-runtime-invalid" });
  }
  assert.deepEqual(decodeImportWorkflowContext({ ...workflowContext(), sourcePrecision: { pricesAreExact: true } }), { ok: false, code: "workflow-runtime-invalid" });
  assert.deepEqual(decodeImportWorkflowContext({ ...workflowContext(), sourcePrecision: { pricesAreExact: true, priceScale: 0, extra: true } }), { ok: false, code: "workflow-runtime-invalid" });
  assert.deepEqual(decodeImportWorkflowContext({ ...workflowContext(), rowGranularity: "order" }), { ok: false, code: "workflow-runtime-invalid" });
  assert.deepEqual(decodeImportWorkflowContext({ ...workflowContext(), rowGranularity: "trade" }), { ok: false, code: "workflow-runtime-invalid" });
  assert.deepEqual(decodeImportWorkflowContext({ ...workflowContext(), reportedPnlSplit: "realised-net-of-row-fee" }), { ok: false, code: "workflow-runtime-invalid" });
  assert.deepEqual(decodeImportWorkflowContext({ ...workflowContext(), version: 2 }), { ok: false, code: "workflow-version-unsupported" });
});

test("account and workflow getters fail without invocation", () => {
  let calls = 0;
  const account = { ...accountContext() } as Record<string, unknown>;
  Object.defineProperty(account, "markets", { enumerable: true, get() { calls += 1; return ["stocks"]; } });
  assert.deepEqual(decodeImportAccountContext(account), { ok: false, code: "workflow-runtime-invalid" });
  const context = workflowContext() as unknown as { sourcePrecision: Record<string, unknown> };
  Object.defineProperty(context.sourcePrecision, "priceScale", { enumerable: true, get() { calls += 1; return 0; } });
  assert.deepEqual(decodeImportWorkflowContext(context), { ok: false, code: "workflow-runtime-invalid" });
  assert.equal(calls, 0);
});

test("account and workflow decoders reject exotic and unsupported runtime values", () => {
  class AccountLike { version = 1; }
  for (const input of [new AccountLike(), new Map(), new Set(), 1n, undefined, Number.NaN]) {
    assert.deepEqual(decodeImportAccountContext(input), { ok: false, code: "workflow-runtime-invalid" });
    assert.deepEqual(decodeImportWorkflowContext(input), { ok: false, code: "workflow-runtime-invalid" });
  }
});

test("account and workflow decoders reject sparse, cyclic, symbol-keyed, and descriptor-hostile structures", () => {
  const sparseAccount = { ...accountContext(), markets: new Array(1) };
  const cyclicAccount = { ...accountContext() } as Record<string, unknown>;
  cyclicAccount.extra = cyclicAccount;
  const symbolAccount = { ...accountContext(), [Symbol("hidden")]: true };
  const hiddenAccount = { ...accountContext() };
  Object.defineProperty(hiddenAccount, "hidden", { value: true, enumerable: false });
  const protoAccount = { ...accountContext() } as Record<string, unknown>;
  Object.defineProperty(protoAccount, "constructor", { value: "forged", enumerable: true });
  for (const input of [sparseAccount, cyclicAccount, symbolAccount, hiddenAccount, protoAccount]) {
    assert.deepEqual(decodeImportAccountContext(input), { ok: false, code: "workflow-runtime-invalid" });
  }

  const cyclicPrecision = workflowContext() as unknown as Record<string, unknown>;
  cyclicPrecision.extra = cyclicPrecision;
  const symbolContext = { ...workflowContext(), [Symbol("hidden")]: true };
  const hiddenContext = { ...workflowContext() };
  Object.defineProperty(hiddenContext, "hidden", { value: true, enumerable: false });
  for (const input of [cyclicPrecision, symbolContext, hiddenContext]) {
    assert.deepEqual(decodeImportWorkflowContext(input), { ok: false, code: "workflow-runtime-invalid" });
  }
});

test("origin revision extraction follows canonical Phase 2 origin grammar", () => {
  assert.deepEqual(getImportMappingRevision({ kind: "generic" }), { ok: true, value: 1 });
  assert.deepEqual(getImportMappingRevision({ kind: "provider-preset", presetId: "broker/v1", presetVersion: 7 }), { ok: true, value: 7 });
  assert.deepEqual(getImportMappingRevision({ kind: "saved-mapping", mappingId: "saved_1", mappingVersion: 9 }), { ok: true, value: 9 });
  assert.deepEqual(getImportMappingRevision({ kind: "provider-preset", presetId: "nonexistent/preset", presetVersion: 1 }), { ok: true, value: 1 });
});

test("origin revisions reject invalid revisions, grammar, extra fields, and kinds", () => {
  for (const value of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    assert.deepEqual(getImportMappingRevision({ kind: "provider-preset", presetId: "p", presetVersion: value }), { ok: false, code: "workflow-origin-invalid" });
  }
  assert.deepEqual(getImportMappingRevision({ kind: "saved-mapping", mappingId: "saved/with/slash", mappingVersion: 1 }), { ok: false, code: "workflow-origin-invalid" });
  assert.deepEqual(getImportMappingRevision({ kind: "generic", draftRevision: 1 }), { ok: false, code: "workflow-origin-invalid" });
  assert.deepEqual(getImportMappingRevision({ kind: "unknown" }), { ok: false, code: "workflow-origin-invalid" });
});

test("origin getter fails without invocation", () => {
  let calls = 0;
  const origin = {} as Record<string, unknown>;
  Object.defineProperty(origin, "kind", { enumerable: true, get() { calls += 1; return "generic"; } });
  assert.deepEqual(getImportMappingRevision(origin), { ok: false, code: "workflow-runtime-invalid" });
  assert.equal(calls, 0);
});

test("all 25 import-session transitions match the exact adjacency table", () => {
  const states: ImportSessionState[] = ["awaiting-upload", "reviewing", "preview-ready", "confirming", "job-linked"];
  const allowed = new Set([
    "awaiting-upload:awaiting-upload", "awaiting-upload:reviewing",
    "reviewing:reviewing", "reviewing:preview-ready",
    "preview-ready:preview-ready", "preview-ready:reviewing", "preview-ready:confirming",
    "confirming:confirming", "confirming:job-linked",
    "job-linked:job-linked",
  ]);
  for (const from of states) for (const to of states) {
    assert.equal(canTransitionImportSession(from, to), allowed.has(`${from}:${to}`), `${from} -> ${to}`);
  }
  assert.equal(canTransitionImportSession("reviewing", "confirming"), false);
  assert.equal(canTransitionImportSession("confirming", "reviewing"), false);
  assert.equal(canTransitionImportSession("job-linked", "reviewing"), false);
});

test("malformed import-session states return false without coercion", () => {
  for (const value of [{ toString: () => "reviewing" }, null, 1, "unknown"]) {
    assert.equal(canTransitionImportSession(value, "reviewing"), false);
    assert.equal(canTransitionImportSession("reviewing", value), false);
  }
});
