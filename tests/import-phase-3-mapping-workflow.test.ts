import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";

import { PHASE_2_RUNTIME_LIMITS } from "../lib/trading/import/contract-runtime.ts";
import { createEmptyImportMappingDraft, type ImportMappingDraft } from "../lib/trading/import/mapping-draft.ts";
import type { MappingEntry } from "../lib/trading/import/mapping-spec.ts";
import {
  applyImportMappingDraftEdit,
  decodeImportMappingDraftEdit,
  evaluateImportMappingDraft,
  type ImportMappingConfirmationRequest,
  type ImportMappingDraftEdit,
} from "../lib/trading/import/mapping-workflow.ts";
import type { MappingConfirmation } from "../lib/trading/import/provenance.ts";
import { parseRetainedImportSource, type RetainedImportSource } from "../lib/trading/import/retained-source.ts";
import { PHASE_3_WORKFLOW_LIMITS } from "../lib/trading/import/workflow-contract.ts";

const HEADERS = ["Timestamp", "Symbol", "Action", "Quantity", "Price", "Execution ID"] as const;

function source(text = `${HEADERS.join(",")}\n2026-01-02 03:04:05-07:00,AAPL,Buy,2,100.25,exec-1`): RetainedImportSource {
  const result = parseRetainedImportSource({ text, filename: "trades.csv", delimiter: null });
  assert.equal(result.ok, true);
  if (!result.ok) throw new Error("retained source fixture failed");
  return result.value;
}

function column(target: MappingEntry["target"], ordinal: number, optional = false): MappingEntry {
  return { target, input: { kind: "column", ordinal, header: HEADERS[ordinal]! }, transforms: [], optional };
}

function constant(target: MappingEntry["target"], value: string, optional = false): MappingEntry {
  return { target, input: { kind: "constant", value, confirmationRef: "caller:untrusted" }, transforms: [], optional };
}

function completeDraft(overrides: Partial<ImportMappingDraft> = {}): ImportMappingDraft {
  return {
    ...createEmptyImportMappingDraft(),
    entries: [
      column("timestamp", 0),
      constant("instrument.market", "stocks"),
      column("instrument.symbol", 1),
      column("action", 2),
      column("quantity", 3),
      constant("quantityUnit", "shares"),
      column("price", 4),
    ],
    action: {
      mappings: [{ sourceValue: "Buy", side: "buy", positionEffect: "unspecified" }],
      quantitySign: "unsigned",
    },
    time: {
      format: "yyyy-MM-dd HH:mm:ssXXX",
      timezone: { kind: "from-source" },
      dstFold: "require-per-value",
    },
    currency: { source: "file", value: "USD", allowMixed: false },
    feeSemantics: { sign: "cost-positive", includes: "commission" },
    workflowContext: {
      version: 1,
      rowGranularity: "execution",
      sourcePrecision: { pricesAreExact: true, priceScale: 0 },
      reportedPnlSplit: "unavailable",
    },
    ...overrides,
  };
}

function evaluate(
  draft: unknown = completeDraft(),
  confirmations: unknown = [],
  retained: unknown = source(),
) {
  return evaluateImportMappingDraft({ version: 1, source: retained, draft, confirmations });
}

function successfulEvaluation(draft: unknown = completeDraft(), confirmations: unknown = []) {
  const result = evaluate(draft, confirmations);
  assert.equal(result.ok, true);
  if (!result.ok) throw new Error("mapping evaluation fixture failed");
  return result.value;
}

function confirmationsFrom(requests: readonly ImportMappingConfirmationRequest[]): MappingConfirmation[] {
  return requests.map((request) => ({ ...request, confirmedAt: "2026-10-03T12:00:00Z" }));
}

test("confirmation count limits apply before mapping assembly", () => {
  const retained = source();
  const drafts = [
    createEmptyImportMappingDraft(),
    { ...createEmptyImportMappingDraft(), entries: [column("price", 4)] },
    completeDraft(),
  ];
  const atLimit = Array<null>(PHASE_2_RUNTIME_LIMITS.confirmations).fill(null);
  const aboveLimit = Array<null>(PHASE_2_RUNTIME_LIMITS.confirmations + 1).fill(null);

  for (const draft of drafts) {
    const accepted = evaluate(draft, atLimit, retained);
    assert.equal(!accepted.ok && accepted.code === "workflow-resource-limit", false);
    assert.deepEqual(evaluate(draft, aboveLimit, retained), {
      ok: false,
      code: "workflow-resource-limit",
    });
    assert.deepEqual(evaluate(draft, aboveLimit, null), {
      ok: false,
      code: "workflow-resource-limit",
    });
  }
});

test("confirmation JSON limits count exact UTF-8 bytes", () => {
  const encoder = new TextEncoder();
  const buildConfirmations = (targetBytes: number): MappingConfirmation[] => {
    const confirmations: MappingConfirmation[] = Array.from({ length: 512 }, (_, index) => ({
      version: 1,
      confirmationRef: `r${index}`,
      kind: "mapping",
      target: "price",
      context: null,
      schemaFingerprint: "a".repeat(64),
      mappingDigest: "b".repeat(64),
      mappingRevision: 1,
      acceptedValue: "",
      confirmedAt: "2026-10-03T12:00:00Z",
    }));
    let remaining = targetBytes - encoder.encode(JSON.stringify(confirmations)).byteLength;
    assert.ok(remaining >= 0);
    for (const confirmation of confirmations) {
      if (remaining === 0) break;
      const characters = Math.min(512, Math.ceil(remaining / 2));
      const asciiBytes = remaining % 2;
      const multibyteCharacters = Math.min(characters - asciiBytes, Math.floor(remaining / 2));
      confirmation.acceptedValue = `${"é".repeat(multibyteCharacters)}${asciiBytes === 1 ? "x" : ""}`;
      remaining -= multibyteCharacters * 2 + asciiBytes;
    }
    assert.equal(remaining, 0);
    assert.ok(confirmations.every((confirmation) => confirmation.acceptedValue.length <= 512));
    return confirmations;
  };
  const atLimit = buildConfirmations(PHASE_3_WORKFLOW_LIMITS.confirmationBytes);
  const aboveLimit = buildConfirmations(PHASE_3_WORKFLOW_LIMITS.confirmationBytes + 1);
  const atLimitJson = JSON.stringify(atLimit);
  const aboveLimitJson = JSON.stringify(aboveLimit);

  assert.equal(encoder.encode(atLimitJson).byteLength, 300_000);
  assert.equal(encoder.encode(aboveLimitJson).byteLength, 300_001);
  assert.ok(atLimitJson.length < 300_000);
  assert.ok(aboveLimitJson.length < 300_000);

  const retained = source();
  const drafts = [
    createEmptyImportMappingDraft(),
    { ...createEmptyImportMappingDraft(), entries: [column("price", 4)] },
    completeDraft(),
  ];
  for (const draft of drafts) {
    const accepted = evaluate(draft, atLimit, retained);
    assert.equal(!accepted.ok && accepted.code === "workflow-resource-limit", false);
    assert.deepEqual(evaluate(draft, aboveLimit, retained), {
      ok: false,
      code: "workflow-resource-limit",
    });
  }
});

test("confirmation accessors are rejected before resource accounting", () => {
  let calls = 0;
  const confirmations = Array<null>(PHASE_2_RUNTIME_LIMITS.confirmations + 1).fill(null);
  Object.defineProperty(confirmations, "512", {
    enumerable: true,
    get() {
      calls += 1;
      throw new Error("confirmation getter must not run");
    },
  });
  assert.deepEqual(evaluate(createEmptyImportMappingDraft(), confirmations, source()), {
    ok: false,
    code: "workflow-runtime-invalid",
  });
  assert.equal(calls, 0);
});

test("wide edit roots fail within a bounded child process", () => {
  const program = `
    import assert from "node:assert/strict";
    import { decodeImportMappingDraftEdit } from "./lib/trading/import/mapping-workflow.ts";
    const edit = { version: 1, kind: "remove-entry", target: "price" };
    for (let index = 0; index < 200_000; index += 1) edit["extra" + index] = null;
    assert.deepEqual(decodeImportMappingDraftEdit(edit), { ok: false, code: "workflow-runtime-invalid" });
  `;
  const child = spawnSync(
    process.execPath,
    ["--experimental-strip-types", "--input-type=module", "-e", program],
    { cwd: process.cwd(), encoding: "utf8", timeout: 5_000 },
  );
  assert.equal(child.error, undefined);
  assert.equal(child.status, 0, child.stderr);
  assert.equal(child.signal, null);
});

test("edit discriminant inspection preserves descriptor safety and failure categories", () => {
  const ordinary = { version: 1, kind: "remove-entry", target: "price" };
  const nullPrototype = Object.assign(Object.create(null), ordinary);
  assert.equal(decodeImportMappingDraftEdit(ordinary).ok, true);
  assert.equal(decodeImportMappingDraftEdit(nullPrototype).ok, true);

  const cases = [
    [{ version: 1, target: "price" }, "workflow-runtime-invalid"],
    [{ kind: "remove-entry", target: "price" }, "workflow-runtime-invalid"],
    [{ version: 1, kind: 1, target: "price" }, "workflow-runtime-invalid"],
    [{ version: 1, kind: "unknown" }, "workflow-runtime-invalid"],
    [{ version: "1", kind: "remove-entry", target: "price" }, "workflow-runtime-invalid"],
    [{ version: 1.5, kind: "remove-entry", target: "price" }, "workflow-runtime-invalid"],
    [{ version: 2, kind: "remove-entry", target: "price" }, "workflow-version-unsupported"],
  ] as const;
  for (const [input, code] of cases) {
    assert.deepEqual(decodeImportMappingDraftEdit(input), { ok: false, code });
  }

  let calls = 0;
  const kindAccessor: Record<string, unknown> = { version: 1, target: "price" };
  Object.defineProperty(kindAccessor, "kind", {
    enumerable: true,
    get() {
      calls += 1;
      throw new Error("kind getter must not run");
    },
  });
  const versionAccessor: Record<string, unknown> = { kind: "remove-entry", target: "price" };
  Object.defineProperty(versionAccessor, "version", {
    enumerable: true,
    get() {
      calls += 1;
      throw new Error("version getter must not run");
    },
  });
  assert.deepEqual(decodeImportMappingDraftEdit(kindAccessor), {
    ok: false,
    code: "workflow-runtime-invalid",
  });
  assert.deepEqual(decodeImportMappingDraftEdit(versionAccessor), {
    ok: false,
    code: "workflow-runtime-invalid",
  });
  assert.equal(calls, 0);

  const hiddenKind = { version: 1, target: "price" } as Record<string, unknown>;
  Object.defineProperty(hiddenKind, "kind", { enumerable: false, value: "remove-entry" });
  const hiddenVersion = { kind: "remove-entry", target: "price" } as Record<string, unknown>;
  Object.defineProperty(hiddenVersion, "version", { enumerable: false, value: 1 });
  assert.deepEqual(decodeImportMappingDraftEdit(hiddenKind), {
    ok: false,
    code: "workflow-runtime-invalid",
  });
  assert.deepEqual(decodeImportMappingDraftEdit(hiddenVersion), {
    ok: false,
    code: "workflow-runtime-invalid",
  });
});

test("every edit discriminant decodes with exact keys and detached output", () => {
  const edits: ImportMappingDraftEdit[] = [
    { version: 1, kind: "set-entry", entry: column("price", 4) },
    { version: 1, kind: "remove-entry", target: "price" },
    { version: 1, kind: "set-ignored-columns", ordinals: [5] },
    { version: 1, kind: "set-action", value: completeDraft().action },
    { version: 1, kind: "set-time", value: completeDraft().time },
    { version: 1, kind: "set-currency", value: completeDraft().currency },
    { version: 1, kind: "set-fee-semantics", value: completeDraft().feeSemantics },
    { version: 1, kind: "set-external-identifier", identifier: "execution", value: { issuer: "broker", scope: null } },
    { version: 1, kind: "set-financial-semantics", value: [] },
    { version: 1, kind: "set-workflow-context", value: completeDraft().workflowContext },
  ];
  for (const edit of edits) {
    const decoded = decodeImportMappingDraftEdit(edit);
    assert.equal(decoded.ok, true, edit.kind);
    if (decoded.ok) assert.notEqual(decoded.value, edit);
  }
  assert.deepEqual(decodeImportMappingDraftEdit({ ...edits[0], extra: true }), { ok: false, code: "workflow-runtime-invalid" });
});

test("set-entry appends a new target without reordering existing entries", () => {
  const draft = completeDraft({ entries: [column("timestamp", 0), column("price", 4)] });
  const result = applyImportMappingDraftEdit(draft, { version: 1, kind: "set-entry", entry: column("quantity", 3) });
  assert.equal(result.ok, true);
  if (result.ok) assert.deepEqual(result.value.entries.map((entry) => entry.target), ["timestamp", "price", "quantity"]);
});

test("set-entry replaces the first matching target and removes later duplicates", () => {
  const draft = completeDraft({ entries: [column("price", 4), column("action", 2), constant("price", "12")] });
  const replacement = constant("price", "50");
  const result = applyImportMappingDraftEdit(draft, { version: 1, kind: "set-entry", entry: replacement });
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.deepEqual(result.value.entries.map((entry) => entry.target), ["price", "action"]);
    assert.deepEqual(result.value.entries[0], replacement);
  }
});

test("remove-entry removes all matches and is idempotent when absent", () => {
  const draft = completeDraft({ entries: [column("price", 4), constant("price", "5"), column("action", 2)] });
  const edit = { version: 1, kind: "remove-entry", target: "price" } as const;
  const first = applyImportMappingDraftEdit(draft, edit);
  assert.equal(first.ok, true);
  if (!first.ok) return;
  assert.deepEqual(first.value.entries.map((entry) => entry.target), ["action"]);
  assert.deepEqual(applyImportMappingDraftEdit(first.value, edit), first);
});

test("set-ignored-columns preserves caller order and delegates validity to the draft decoder", () => {
  const valid = applyImportMappingDraftEdit(completeDraft(), { version: 1, kind: "set-ignored-columns", ordinals: [5, 1] });
  assert.equal(valid.ok, true);
  if (valid.ok) assert.deepEqual(valid.value.ignoredColumns, [5, 1]);
  assert.deepEqual(decodeImportMappingDraftEdit({ version: 1, kind: "set-ignored-columns", ordinals: [-1] }), { ok: false, code: "workflow-runtime-invalid" });
});

test("action, time, currency, and fee setters replace only their declared field", () => {
  const cases = [
    ["set-action", "action", null],
    ["set-time", "time", null],
    ["set-currency", "currency", null],
    ["set-fee-semantics", "feeSemantics", null],
  ] as const;
  for (const [kind, field, value] of cases) {
    const original = completeDraft();
    const result = applyImportMappingDraftEdit(original, { version: 1, kind, value });
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.value[field], null);
      assert.deepEqual(result.value.entries, original.entries);
    }
  }
});

test("external-identifier edits preserve the other two namespaces", () => {
  const identifiers = { execution: { issuer: "a", scope: null }, order: { issuer: "b", scope: "desk" }, "provider-account": null };
  const result = applyImportMappingDraftEdit(completeDraft({ externalIdentifiers: identifiers }), {
    version: 1,
    kind: "set-external-identifier",
    identifier: "execution",
    value: { issuer: "new", scope: "scope" },
  });
  assert.equal(result.ok, true);
  if (result.ok) assert.deepEqual(result.value.externalIdentifiers, { ...identifiers, execution: { issuer: "new", scope: "scope" } });
});

test("financial-semantics and workflow-context edits preserve exact values", () => {
  const semantics = [{ target: "financial.commission", scope: "execution", basis: "source-reported", authority: "authoritative", completeness: "complete" }] as const;
  const financial = applyImportMappingDraftEdit(completeDraft(), { version: 1, kind: "set-financial-semantics", value: semantics });
  assert.equal(financial.ok, true);
  if (financial.ok) assert.deepEqual(financial.value.financialSemantics, semantics);
  const context = completeDraft().workflowContext!;
  assert.deepEqual(applyImportMappingDraftEdit(completeDraft(), { version: 1, kind: "set-workflow-context", value: context }), { ok: true, value: completeDraft() });
});

test("unknown edit kinds, extra and missing keys, and unsupported versions fail exactly", () => {
  assert.deepEqual(decodeImportMappingDraftEdit({ version: 1, kind: "invent" }), { ok: false, code: "workflow-runtime-invalid" });
  assert.deepEqual(decodeImportMappingDraftEdit({ version: 1, kind: "remove-entry" }), { ok: false, code: "workflow-runtime-invalid" });
  assert.deepEqual(decodeImportMappingDraftEdit({ version: 1, kind: "remove-entry", target: "price", extra: 1 }), { ok: false, code: "workflow-runtime-invalid" });
  assert.deepEqual(decodeImportMappingDraftEdit({ version: 2, kind: "remove-entry", target: "price" }), { ok: false, code: "workflow-version-unsupported" });
  assert.deepEqual(decodeImportMappingDraftEdit({ version: "1", kind: "remove-entry", target: "price" }), { ok: false, code: "workflow-runtime-invalid" });
});

test("null prototypes succeed and hostile runtime structures fail without getter invocation", () => {
  const nullPrototype = Object.assign(Object.create(null), { version: 1, kind: "remove-entry", target: "price" });
  assert.equal(decodeImportMappingDraftEdit(nullPrototype).ok, true);
  let calls = 0;
  const accessor = { version: 1, kind: "remove-entry" } as Record<string, unknown>;
  Object.defineProperty(accessor, "target", { enumerable: true, get() { calls += 1; return "price"; } });
  assert.deepEqual(decodeImportMappingDraftEdit(accessor), { ok: false, code: "workflow-runtime-invalid" });
  assert.equal(calls, 0);
  const hostile: unknown[] = [Object.create({ version: 1 }), new Map(), new Set(), [1, , 2], { version: 1, kind: "set-action", value: 1n }, { version: 1, kind: "set-action", value: () => null }];
  const cycle: Record<string, unknown> = { version: 1, kind: "set-action" }; cycle.value = cycle; hostile.push(cycle);
  const hidden = { version: 1, kind: "remove-entry", target: "price" }; Object.defineProperty(hidden, "secret", { value: true }); hostile.push(hidden);
  const symbol = { version: 1, kind: "remove-entry", target: "price", [Symbol("x")]: true }; hostile.push(symbol);
  for (const value of hostile) assert.equal(decodeImportMappingDraftEdit(value).ok, false);
  const evaluationRoot: Record<string, unknown> = { version: 1, source: source(), draft: completeDraft() };
  Object.defineProperty(evaluationRoot, "confirmations", { enumerable: true, get() { calls += 1; return []; } });
  assert.deepEqual(evaluateImportMappingDraft(evaluationRoot), { ok: false, code: "workflow-runtime-invalid" });
  assert.equal(calls, 0);
  assert.deepEqual(evaluateImportMappingDraft({ version: 2, source: source(), draft: completeDraft(), confirmations: [] }), { ok: false, code: "workflow-version-unsupported" });
  assert.deepEqual(evaluateImportMappingDraft({ version: 1, source: source(), draft: completeDraft(), confirmations: {}, }), { ok: false, code: "workflow-runtime-invalid" });
});

test("oversized edit JSON returns workflow-resource-limit", () => {
  const result = decodeImportMappingDraftEdit({ version: 1, kind: "set-action", value: { mappings: [{ sourceValue: "x".repeat(610_000), side: "buy", positionEffect: "open" }], quantitySign: "unsigned" } });
  assert.deepEqual(result, { ok: false, code: "workflow-resource-limit" });
});

test("draft and edit inputs remain unchanged and repeated results are detached", () => {
  const draft = completeDraft();
  const edit = { version: 1, kind: "set-entry", entry: constant("price", "101") } as const;
  const beforeDraft = JSON.stringify(draft); const beforeEdit = JSON.stringify(edit);
  const first = applyImportMappingDraftEdit(draft, edit); const second = applyImportMappingDraftEdit(draft, edit);
  assert.equal(JSON.stringify(draft), beforeDraft); assert.equal(JSON.stringify(edit), beforeEdit);
  assert.deepEqual(first, second); assert.notEqual(first, second);
  if (first.ok && second.ok) assert.notEqual(first.value.entries, second.value.entries);
});

test("empty draft evaluates as incomplete-draft", () => {
  const value = successfulEvaluation(createEmptyImportMappingDraft());
  assert.equal(value.readiness, "incomplete-draft");
  assert.equal(value.specification, null);
});

test("a nonempty draft missing assembly context is structurally-valid with ordered diagnostics", () => {
  const value = successfulEvaluation({ ...createEmptyImportMappingDraft(), entries: [column("price", 4)] });
  assert.equal(value.readiness, "structurally-valid-draft");
  assert.deepEqual(value.diagnostics.map((issue) => issue.code), ["draft-action-required", "draft-time-required", "draft-currency-required", "draft-fee-semantics-required", "draft-workflow-context-required"]);
});

test("runtime-invalid assembled semantics are blocked", () => {
  const draft = completeDraft({ externalIdentifiers: { execution: { issuer: "bad issuer", scope: null }, order: null, "provider-account": null }, entries: [...completeDraft().entries, column("external.executionId", 5)] });
  const value = successfulEvaluation(draft);
  assert.equal(value.readiness, "blocked");
  assert.ok(value.diagnostics.some((issue) => issue.code === "mapping-runtime-invalid"));
});

test("missing required Phase 2 targets are structurally-valid-draft", () => {
  const draft = completeDraft({ entries: [column("timestamp", 0), column("price", 4)] });
  const value = successfulEvaluation(draft);
  assert.equal(value.readiness, "structurally-valid-draft");
  assert.ok(value.diagnostics.some((issue) => issue.code === "mapping-required-target-missing"));
});

test("a complete unconfirmed specification is semantically-unresolved", () => {
  const value = successfulEvaluation();
  assert.equal(value.readiness, "semantically-unresolved");
  assert.ok(value.confirmationRequests.length > 0);
  assert.ok(value.diagnostics.every((issue) => issue.code === "mapping-confirmation-required"));
  assert.deepEqual(value.specification?.origin, { kind: "generic" });
  assert.deepEqual(value.specification?.ordering, { sourceOrdinal: "row-order", equalTimestamp: "preserve-source-order" });
  assert.equal(value.specification?.action.contradiction, "block");
  assert.equal(value.specification?.currency.fx, "none");
  assert.equal(value.mappingRevision, 1);
  const withoutContext = completeDraft({ workflowContext: null });
  const unresolved = successfulEvaluation(withoutContext);
  assert.ok(unresolved.specification);
  assert.equal(successfulEvaluation(withoutContext, confirmationsFrom(unresolved.confirmationRequests)).readiness, "semantically-unresolved");
});

test("exactly bound confirmations yield executable-mapping", () => {
  const first = successfulEvaluation();
  const second = successfulEvaluation(completeDraft(), confirmationsFrom(first.confirmationRequests));
  assert.equal(second.readiness, "executable-mapping");
  assert.deepEqual(second.diagnostics, []);
});

test("changing mapping semantics makes prior confirmations stale", () => {
  const first = successfulEvaluation();
  const confirmations = confirmationsFrom(first.confirmationRequests);
  const changed = completeDraft({ feeSemantics: { sign: "cost-negative", includes: "commission" } });
  const value = successfulEvaluation(changed, confirmations);
  assert.equal(value.readiness, "semantically-unresolved");
  assert.ok(value.diagnostics.some((issue) => issue.code === "mapping-confirmation-required"));
});

test("wrong confirmation bindings remain unresolved", () => {
  const first = successfulEvaluation();
  const fields = ["schemaFingerprint", "mappingDigest", "mappingRevision", "kind", "target", "acceptedValue", "confirmedAt"] as const;
  for (const field of fields) {
    const confirmations = confirmationsFrom(first.confirmationRequests);
    const held = confirmations[0]!;
    (held as unknown as Record<string, unknown>)[field] = field === "mappingRevision" ? 2 : field === "confirmedAt" ? "not-a-time" : field === "kind" ? "currency" : "wrong";
    assert.notEqual(successfulEvaluation(completeDraft(), confirmations).readiness, "executable-mapping", field);
  }
});

test("offset timestamps require no invented timezone", () => {
  const value = successfulEvaluation();
  assert.deepEqual(value.specification?.time.timezone, { kind: "from-source" });
  assert.equal(value.confirmationRequests.some((request) => request.target === "timestamp.timezone"), false);
});

test("split date and time with a confirmed IANA timezone assembles and validates", () => {
  const retained = source("Date,Time,Action,Quantity,Price,Symbol\n2026-01-02,03:04:05,Buy,2,100.25,AAPL");
  const draft = completeDraft({
    entries: [
      { target: "timestamp.date", input: { kind: "column", ordinal: 0, header: "Date" }, transforms: [], optional: false },
      { target: "timestamp.time", input: { kind: "column", ordinal: 1, header: "Time" }, transforms: [], optional: false },
      constant("instrument.market", "stocks"),
      { target: "instrument.symbol", input: { kind: "column", ordinal: 5, header: "Symbol" }, transforms: [], optional: false },
      { target: "action", input: { kind: "column", ordinal: 2, header: "Action" }, transforms: [], optional: false },
      { target: "quantity", input: { kind: "column", ordinal: 3, header: "Quantity" }, transforms: [], optional: false },
      constant("quantityUnit", "shares"),
      { target: "price", input: { kind: "column", ordinal: 4, header: "Price" }, transforms: [], optional: false },
    ],
    time: { format: "yyyy-MM-dd HH:mm:ss", timezone: { kind: "confirmed", value: "America/Edmonton" }, dstFold: "require-per-value" },
  });
  const first = evaluate(draft, [], retained); assert.equal(first.ok, true); if (!first.ok) return;
  const second = evaluate(draft, confirmationsFrom(first.value.confirmationRequests), retained); assert.equal(second.ok, true); if (second.ok) assert.equal(second.value.readiness, "executable-mapping");
});

test("missing timezone, incomplete clock format, and offset plus confirmed zone never default", () => {
  const missing = successfulEvaluation(completeDraft({ time: { format: "yyyy-MM-dd HH:mm:ss", timezone: null, dstFold: "require-per-value" } }));
  assert.equal(missing.specification, null);
  const incomplete = successfulEvaluation(completeDraft({ time: { format: "yyyy-MM-dd", timezone: { kind: "from-source" }, dstFold: "require-per-value" } }));
  assert.notEqual(incomplete.readiness, "executable-mapping");
  const contradictory = successfulEvaluation(completeDraft({ time: { format: "yyyy-MM-dd HH:mm:ssXXX", timezone: { kind: "confirmed", value: "UTC" }, dstFold: "require-per-value" } }));
  assert.notEqual(contradictory.readiness, "executable-mapping");
});

test("DST fold policies produce exact confirmation-reference behavior", () => {
  for (const fold of ["require-per-value", "earlier", "later"] as const) {
    const value = successfulEvaluation(completeDraft({ time: { format: "yyyy-MM-dd HH:mm:ss", timezone: { kind: "confirmed", value: "America/Edmonton" }, dstFold: fold } }));
    assert.equal(value.specification?.time.dstFoldConfirmationRef, fold === "require-per-value" ? undefined : "draft:timestamp-dst-fold");
    assert.equal(value.confirmationRequests.some((request) => request.target === "timestamp.dstFold"), fold !== "require-per-value");
  }
});

test("file currency requires uppercase value and confirmation and rejects mixed policy", () => {
  const ordinary = successfulEvaluation();
  assert.ok(ordinary.confirmationRequests.some((request) => request.kind === "currency" && request.acceptedValue === "USD"));
  const lowercase = successfulEvaluation(completeDraft({ currency: { source: "file", value: "usd", allowMixed: false } }));
  assert.notEqual(lowercase.readiness, "executable-mapping");
  const mixed = successfulEvaluation(completeDraft({ currency: { source: "file", value: "USD", allowMixed: true } }));
  assert.equal(mixed.readiness, "blocked");
});

test("row currency requires mapped denomination evidence and never gains file currency or FX", () => {
  const missing = successfulEvaluation(completeDraft({ currency: { source: "row", value: null, allowMixed: true } }));
  assert.equal(missing.readiness, "structurally-valid-draft");
  const mapped = completeDraft({ currency: { source: "row", value: null, allowMixed: true }, entries: [...completeDraft().entries, constant("currency", "USD")] });
  const value = successfulEvaluation(mapped);
  assert.deepEqual(value.specification?.currency, { source: "row", allowMixed: true, fx: "none" });
  assert.equal(value.confirmationRequests.some((request) => request.kind === "currency"), false);
});

test("action mappings and contradictions defer to Phase 2", () => {
  const duplicate = completeDraft({ action: { mappings: [{ sourceValue: "Buy", side: "buy", positionEffect: "open" }, { sourceValue: " buy ", side: "sell", positionEffect: "close" }], quantitySign: "unsigned" } });
  const value = successfulEvaluation(duplicate);
  assert.equal(value.readiness, "blocked");
  assert.ok(value.diagnostics.some((issue) => issue.code === "mapping-action-conflict"));
  assert.equal(value.specification?.action.contradiction, "block");
});

test("financial evidence preserves unavailable, zero, unknown, and reported PnL declarations", () => {
  const entries: MappingEntry[] = [
    ...completeDraft().entries,
    constant("financial.commission", "0"),
    { target: "financial.executionFee", input: { kind: "unavailable", state: "unknown", reason: "not reported" }, transforms: [], optional: true },
    { target: "financial.otherFee", input: { kind: "unavailable", state: "missing", reason: "absent" }, transforms: [], optional: true },
    column("financial.reportedNetPnl", 4, true),
  ];
  const semantics = ["financial.commission", "financial.executionFee", "financial.otherFee", "financial.reportedNetPnl"].map((target) => ({ target, scope: "execution", basis: "source-reported", authority: "advisory", completeness: "unknown" })) as ImportMappingDraft["financialSemantics"];
  const value = successfulEvaluation(completeDraft({ entries, financialSemantics: semantics }));
  assert.deepEqual(value.specification?.entries.slice(-4).map((entry) => entry.input), [
    { kind: "constant", value: "0", confirmationRef: "draft:constant:7" },
    { kind: "unavailable", state: "unknown", reason: "not reported" },
    { kind: "unavailable", state: "missing", reason: "absent" },
    { kind: "column", ordinal: 4, header: "Price" },
  ]);
});

test("external mappings require exact issuer and scope requests and preserve namespaces", () => {
  const draft = completeDraft({
    entries: [...completeDraft().entries, column("external.executionId", 5)],
    externalIdentifiers: { execution: { issuer: "broker", scope: "account/one" }, order: { issuer: "orders", scope: null }, "provider-account": { issuer: "accounts", scope: "desk" } },
  });
  const value = successfulEvaluation(draft);
  assert.deepEqual(value.specification?.externalIdentifiers, {
    execution: { issuer: "broker", scope: "account/one", confirmationRef: "draft:external-execution" },
    order: { issuer: "orders", scope: null, confirmationRef: "draft:external-order" },
    "provider-account": { issuer: "accounts", scope: "desk", confirmationRef: "draft:external-provider-account" },
  });
  assert.deepEqual(value.confirmationRequests.filter((request) => request.kind === "external-identifier").map((request) => request.target), ["external.executionId"]);
});

test("constant entries receive index references and caller references never become authority", () => {
  const value = successfulEvaluation();
  const constants = value.specification!.entries.filter((entry) => entry.input.kind === "constant");
  assert.deepEqual(constants.map((entry) => entry.input.kind === "constant" ? entry.input.confirmationRef : null), ["draft:constant:1", "draft:constant:5"]);
  assert.equal(JSON.stringify(value).includes("caller:untrusted"), false);
});

test("diagnostics preserve Phase 2 order, cap, and readiness precedence", () => {
  const entries = Array.from({ length: 128 }, () => column("timestamp", 0));
  const value = successfulEvaluation(completeDraft({ entries, ignoredColumns: [0] }));
  assert.equal(value.readiness, "blocked");
  assert.equal(value.diagnostics.length, PHASE_2_RUNTIME_LIMITS.diagnostics);
  assert.deepEqual(value.diagnostics.at(-1), { code: "diagnostic-limit", target: null, message: "Additional mapping diagnostics were suppressed after the bounded limit.", source: "phase-2", blocking: true });
  assert.equal(value.diagnostics[0]?.code, "mapping-column-invalid");
});

test("source failures propagate, large sources work, and output is deterministic and detached", () => {
  assert.deepEqual(evaluate(completeDraft(), [], null), { ok: false, code: "source-runtime-invalid" });
  const headers = Array.from({ length: 128 }, (_, index) => `C${index}`);
  headers[0] = "Timestamp"; headers[1] = "Symbol"; headers[2] = "Action"; headers[3] = "Quantity"; headers[4] = "Price";
  const rows = Array.from({ length: 2_048 }, (_, row) => headers.map((_header, columnIndex) => columnIndex === 0 ? `2026-01-02 03:04:${String(row % 60).padStart(2, "0")}-07:00` : "x").join(","));
  const retained = source(`${headers.join(",")}\n${rows.join("\n")}`);
  assert.ok(retained.metrics.cells > 256_000);
  const draft = completeDraft({ entries: completeDraft().entries.map((entry) => entry.input.kind === "column" ? { ...entry, input: { ...entry.input, header: headers[entry.input.ordinal]! } } : entry) });
  const first = evaluate(draft, [], retained); const second = evaluate(draft, [], retained);
  assert.equal(first.ok, true); assert.deepEqual(first, second);
  if (first.ok && second.ok) {
    assert.equal(first.value.specification?.origin.kind, "generic");
    assert.notEqual(first.value, second.value);
    assert.ok(new TextEncoder().encode(JSON.stringify(first.value)).byteLength <= 256_000);
  }
});
