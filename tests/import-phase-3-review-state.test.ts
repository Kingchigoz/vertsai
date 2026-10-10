import assert from "node:assert/strict";
import test from "node:test";

import { createEmptyImportMappingDraft, type ImportMappingDraft } from "../lib/trading/import/mapping-draft.ts";
import type { ImportConfirmationCommand } from "../lib/trading/import/mapping-confirmations.ts";
import {
  reviewImportMappingConfirmations,
} from "../lib/trading/import/mapping-confirmations.ts";
import * as reviewStateModule from "../lib/trading/import/mapping-review-state.ts";
import {
  applyImportMappingReviewCommand,
  createImportMappingReviewState,
  decodeImportMappingReviewCommand,
  reviewImportMappingReviewState,
  type ImportMappingReviewCommand,
} from "../lib/trading/import/mapping-review-state.ts";
import type { MappingEntry } from "../lib/trading/import/mapping-spec.ts";
import {
  applyImportMappingDraftEdit,
  evaluateImportMappingDraft,
  type ImportMappingConfirmationRequest,
  type ImportMappingDraftEdit,
} from "../lib/trading/import/mapping-workflow.ts";
import type { MappingConfirmation } from "../lib/trading/import/provenance.ts";
import { parseRetainedImportSource, type RetainedImportSource } from "../lib/trading/import/retained-source.ts";
import { PHASE_3_WORKFLOW_LIMITS } from "../lib/trading/import/workflow-contract.ts";

const HEADERS = ["Timestamp", "Symbol", "Action", "Quantity", "Price", "Execution ID"] as const;
const CONFIRMED_AT = "2026-10-03T12:00:00Z";

function source(text = `${HEADERS.join(",")}\n2026-01-02 03:04:05-07:00,AAPL,Buy,2,100.25,exec-1`): RetainedImportSource {
  const parsed = parseRetainedImportSource({ text, filename: "trades.csv", delimiter: null });
  assert.equal(parsed.ok, true);
  if (!parsed.ok) throw new Error("source fixture failed");
  return parsed.value;
}

function column(target: MappingEntry["target"], ordinal: number, optional = false): MappingEntry {
  return { target, input: { kind: "column", ordinal, header: HEADERS[ordinal]! }, transforms: [], optional };
}

function constant(target: MappingEntry["target"], value: string, optional = false): MappingEntry {
  return { target, input: { kind: "constant", value, confirmationRef: "ignored" }, transforms: [], optional };
}

function completeDraft(overrides: Partial<ImportMappingDraft> = {}): ImportMappingDraft {
  return {
    ...createEmptyImportMappingDraft(),
    entries: [
      column("timestamp", 0), constant("instrument.market", "stocks"),
      column("instrument.symbol", 1), column("action", 2), column("quantity", 3),
      constant("quantityUnit", "shares"), column("price", 4),
    ],
    action: { mappings: [{ sourceValue: "Buy", side: "buy", positionEffect: "unspecified" }], quantitySign: "unsigned" },
    time: { format: "yyyy-MM-dd HH:mm:ssXXX", timezone: { kind: "from-source" }, dstFold: "require-per-value" },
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

function evaluated(draft: ImportMappingDraft = completeDraft(), retained: RetainedImportSource = source()) {
  const result = evaluateImportMappingDraft({ version: 1, source: retained, draft, confirmations: [] });
  assert.equal(result.ok, true);
  if (!result.ok) throw new Error("evaluation fixture failed");
  return result.value;
}

function confirmationsFrom(
  requests: readonly ImportMappingConfirmationRequest[],
  confirmedAt = CONFIRMED_AT,
): MappingConfirmation[] {
  return requests.map((request) => ({ ...request, confirmedAt }));
}

function confirmationCommand(
  request: ImportMappingConfirmationRequest,
  kind: "accept" | "revoke" = "accept",
): ImportConfirmationCommand {
  return {
    version: 1,
    kind,
    confirmationRef: request.confirmationRef,
    schemaFingerprint: request.schemaFingerprint,
    mappingDigest: request.mappingDigest,
    mappingRevision: request.mappingRevision,
  };
}

function editCommand(edit: ImportMappingDraftEdit, expectedRevision = 1): ImportMappingReviewCommand {
  return { version: 1, kind: "edit", expectedRevision, edit };
}

function confirmCommand(command: ImportConfirmationCommand, expectedRevision = 1): ImportMappingReviewCommand {
  return { version: 1, kind: "confirmation", expectedRevision, command };
}

function stateInput(
  draft: ImportMappingDraft = completeDraft(),
  confirmations: readonly MappingConfirmation[] = [],
  draftRevision = 1,
  retained: RetainedImportSource = source(),
) {
  const evaluation = evaluated(draft, retained);
  return {
    version: 1,
    source: retained,
    state: {
      version: 1,
      draftRevision,
      structuralSchemaFingerprint: evaluation.structuralSchemaFingerprint,
      draft,
      confirmations,
    },
  };
}

function jsonBytes(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value)).byteLength;
}

test("exports exactly the four review-state APIs", () => {
  assert.deepEqual(Object.keys(reviewStateModule).sort(), [
    "applyImportMappingReviewCommand",
    "createImportMappingReviewState",
    "decodeImportMappingReviewCommand",
    "reviewImportMappingReviewState",
  ]);
});

test("creates an empty revision-one review from retained source", () => {
  const retained = source();
  const direct = reviewImportMappingConfirmations({ version: 1, source: retained, draft: createEmptyImportMappingDraft(), confirmations: [] });
  const result = createImportMappingReviewState(retained);
  assert.equal(result.ok, true); assert.equal(direct.ok, true);
  if (!result.ok || !direct.ok) return;
  assert.equal(result.value.state.draftRevision, 1);
  assert.deepEqual(result.value.state.confirmations, []);
  assert.deepEqual(result.value.review, direct.value);
  assert.equal(result.value.state.structuralSchemaFingerprint, direct.value.evaluation.structuralSchemaFingerprint);
});

test("creation propagates retained-source failures", () => {
  for (const retained of [null, { version: 2 }]) {
    const direct = reviewImportMappingConfirmations({ version: 1, source: retained, draft: createEmptyImportMappingDraft(), confirmations: [] });
    assert.deepEqual(createImportMappingReviewState(retained), direct);
  }
});

test("decodes both command kinds into detached data", () => {
  const request = evaluated().confirmationRequests[0]!;
  const edit = editCommand({ version: 1, kind: "set-currency", value: { source: "file", value: "CAD", allowMixed: false } });
  const editInputSnapshot = structuredClone(edit);
  const firstEdit = decodeImportMappingReviewCommand(edit);
  const secondEdit = decodeImportMappingReviewCommand(edit);
  assert.equal(firstEdit.ok, true); assert.equal(secondEdit.ok, true);
  if (!firstEdit.ok || !secondEdit.ok || firstEdit.value.kind !== "edit" || secondEdit.value.kind !== "edit") throw new Error("edit decode fixture failed");
  assert.deepEqual(firstEdit.value, editInputSnapshot);
  assert.deepEqual(secondEdit.value, editInputSnapshot);
  assert.notEqual(firstEdit.value, secondEdit.value);
  assert.notEqual(firstEdit.value.edit, secondEdit.value.edit);
  if (edit.kind !== "edit" || edit.edit.kind !== "set-currency" || !edit.edit.value
    || firstEdit.value.edit.kind !== "set-currency" || !firstEdit.value.edit.value
    || secondEdit.value.edit.kind !== "set-currency" || !secondEdit.value.edit.value) {
    throw new Error("currency edit decode fixture failed");
  }
  assert.notEqual(firstEdit.value.edit.value, edit.edit.value);
  assert.notEqual(secondEdit.value.edit.value, edit.edit.value);
  assert.notEqual(firstEdit.value.edit.value, secondEdit.value.edit.value);
  const secondEditSnapshot = structuredClone(secondEdit);
  firstEdit.value.edit.value.value = "EUR";
  assert.deepEqual(secondEdit, secondEditSnapshot);
  assert.deepEqual(edit, editInputSnapshot);

  const confirmation = confirmCommand(confirmationCommand(request));
  const confirmationInputSnapshot = structuredClone(confirmation);
  const firstConfirmation = decodeImportMappingReviewCommand(confirmation);
  const secondConfirmation = decodeImportMappingReviewCommand(confirmation);
  assert.equal(firstConfirmation.ok, true); assert.equal(secondConfirmation.ok, true);
  if (!firstConfirmation.ok || !secondConfirmation.ok || firstConfirmation.value.kind !== "confirmation" || secondConfirmation.value.kind !== "confirmation") throw new Error("confirmation decode fixture failed");
  assert.deepEqual(firstConfirmation.value, confirmationInputSnapshot);
  assert.deepEqual(secondConfirmation.value, confirmationInputSnapshot);
  assert.notEqual(firstConfirmation.value, secondConfirmation.value);
  assert.notEqual(firstConfirmation.value.command, secondConfirmation.value.command);
  const secondConfirmationSnapshot = structuredClone(secondConfirmation);
  firstConfirmation.value.command.confirmationRef = "mutated";
  assert.deepEqual(secondConfirmation, secondConfirmationSnapshot);
  assert.deepEqual(confirmation, confirmationInputSnapshot);
});

test("rejects command authority and extra or missing keys", () => {
  const command = editCommand({ version: 1, kind: "set-currency", value: null }) as unknown as Record<string, unknown>;
  for (const key of Object.keys(command)) { const value = { ...command }; delete value[key]; assert.deepEqual(decodeImportMappingReviewCommand(value), { ok: false, code: "workflow-runtime-invalid" }); }
  for (const key of ["origin", "provider", "ownerUid", "accountId", "readiness"]) assert.deepEqual(decodeImportMappingReviewCommand({ ...command, [key]: "x" }), { ok: false, code: "workflow-runtime-invalid" });
});

test("preserves command version and revision failure categories", () => {
  const base = editCommand({ version: 1, kind: "set-currency", value: null });
  assert.deepEqual(decodeImportMappingReviewCommand({ ...base, version: 2 }), { ok: false, code: "workflow-version-unsupported" });
  const missingVersion = { ...base } as Partial<ImportMappingReviewCommand>; delete missingVersion.version;
  assert.deepEqual(decodeImportMappingReviewCommand(missingVersion), { ok: false, code: "workflow-runtime-invalid" });
  for (const version of ["1", undefined, Number.MAX_SAFE_INTEGER + 1]) assert.deepEqual(decodeImportMappingReviewCommand({ ...base, version }), { ok: false, code: "workflow-runtime-invalid" });
  for (const expectedRevision of [0, -1, 1.5, "1", Number.MAX_SAFE_INTEGER + 1]) assert.deepEqual(decodeImportMappingReviewCommand({ ...base, expectedRevision }), { ok: false, code: "workflow-runtime-invalid" });
});

test("command decoding rejects hostile graphs without getters", () => {
  const base = editCommand({ version: 1, kind: "set-currency", value: null });
  let calls = 0; const getter = { ...base }; Object.defineProperty(getter, "edit", { enumerable: true, get() { calls += 1; throw new Error("no"); } });
  const cycle: Record<string, unknown> = { ...base }; cycle.self = cycle;
  const hidden = { ...base }; Object.defineProperty(hidden, "hidden", { value: true });
  for (const value of [getter, cycle, hidden, [1, , 2], { ...base, x: Symbol("x") }, { ...base, x: () => 1 }, { ...base, x: 1n }, new Map(), new Set(), Object.create(base)]) assert.equal(decodeImportMappingReviewCommand(value).ok, false);
  assert.equal(calls, 0);
});

test("command decoding accepts null-prototype records", () => {
  const nested = Object.assign(Object.create(null), { version: 1, kind: "set-currency", value: null });
  const root = Object.assign(Object.create(null), { version: 1, kind: "edit", expectedRevision: 1, edit: nested });
  const decoded = decodeImportMappingReviewCommand(root);
  assert.equal(decoded.ok, true);
  if (decoded.ok) assert.equal(Object.getPrototypeOf(decoded.value), Object.prototype);
});

test("delegates edit and confirmation-command validation", () => {
  const badEdit = { version: 1, kind: "set-currency", value: { source: "magic" } };
  assert.deepEqual(decodeImportMappingReviewCommand({ version: 1, kind: "edit", expectedRevision: 1, edit: badEdit }), { ok: false, code: "workflow-runtime-invalid" });
  const request = evaluated().confirmationRequests[0]!;
  assert.deepEqual(decodeImportMappingReviewCommand(confirmCommand({ ...confirmationCommand(request), mappingRevision: 0 })), { ok: false, code: "workflow-runtime-invalid" });
});

test("command envelopes enforce encoded byte limits", () => {
  const command = { ...editCommand({ version: 1, kind: "set-currency", value: null }), forbidden: "é".repeat(300_001) };
  assert.ok(command.forbidden.length < PHASE_3_WORKFLOW_LIMITS.draftDocumentBytes);
  assert.ok(jsonBytes(command) > PHASE_3_WORKFLOW_LIMITS.draftDocumentBytes);
  assert.deepEqual(decodeImportMappingReviewCommand(command), { ok: false, code: "workflow-resource-limit" });
});

test("reviews valid state without changing its revision", () => {
  const value = evaluated(); const confirmations = confirmationsFrom(value.confirmationRequests).reverse();
  const input = stateInput(completeDraft(), confirmations, 7); const before = structuredClone(input);
  const result = reviewImportMappingReviewState(input); assert.equal(result.ok, true);
  if (result.ok) { assert.equal(result.value.state.draftRevision, 7); assert.deepEqual(result.value.state.confirmations.map((item) => item.confirmationRef), value.confirmationRequests.map((item) => item.confirmationRef)); }
  assert.deepEqual(input, before);
});

test("rejects malformed review envelopes and state metadata", () => {
  const input = stateInput();
  const runtimeInvalid = { ok: false, code: "workflow-runtime-invalid" } as const;
  const unsupported = { ok: false, code: "workflow-version-unsupported" } as const;
  for (const key of ["version", "source", "state"] as const) {
    const candidate = { ...input } as Partial<typeof input>; delete candidate[key];
    assert.deepEqual(reviewImportMappingReviewState(candidate), runtimeInvalid);
  }
  for (const key of ["version", "draftRevision", "structuralSchemaFingerprint", "draft", "confirmations"] as const) {
    const state = { ...input.state } as Partial<typeof input.state>; delete state[key];
    assert.deepEqual(reviewImportMappingReviewState({ ...input, state }), runtimeInvalid);
  }
  assert.deepEqual(reviewImportMappingReviewState({ ...input, extra: true }), runtimeInvalid);
  assert.deepEqual(reviewImportMappingReviewState({ ...input, state: { ...input.state, extra: true } }), runtimeInvalid);
  assert.deepEqual(reviewImportMappingReviewState({ ...input, version: 2 }), unsupported);
  assert.deepEqual(reviewImportMappingReviewState({ ...input, state: { ...input.state, version: 2 } }), unsupported);
  for (const version of [undefined, "1", Number.MAX_SAFE_INTEGER + 1]) {
    assert.deepEqual(reviewImportMappingReviewState({ ...input, version }), runtimeInvalid);
    assert.deepEqual(reviewImportMappingReviewState({ ...input, state: { ...input.state, version } }), runtimeInvalid);
  }
  for (const draftRevision of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, "1"]) {
    assert.deepEqual(reviewImportMappingReviewState({ ...input, state: { ...input.state, draftRevision } }), runtimeInvalid);
  }
  for (const structuralSchemaFingerprint of ["A".repeat(64), "a".repeat(63), 1]) {
    assert.deepEqual(reviewImportMappingReviewState({ ...input, state: { ...input.state, structuralSchemaFingerprint } }), runtimeInvalid);
  }
});

test("review decoding preserves descriptor safety", () => {
  const base = stateInput(); let calls = 0;
  for (const key of Object.keys(base)) {
    const root = { ...base } as Record<string, unknown>;
    Object.defineProperty(root, key, { enumerable: true, get() { calls += 1; throw new Error("no"); } });
    assert.deepEqual(reviewImportMappingReviewState(root), { ok: false, code: "workflow-runtime-invalid" });
  }
  for (const key of Object.keys(base.state)) {
    const state = { ...base.state } as Record<string, unknown>;
    Object.defineProperty(state, key, { enumerable: true, get() { calls += 1; throw new Error("no"); } });
    assert.deepEqual(reviewImportMappingReviewState({ ...base, state }), { ok: false, code: "workflow-runtime-invalid" });
  }
  const hiddenRoot = { ...base }; Object.defineProperty(hiddenRoot, "version", { value: 1, enumerable: false });
  const hiddenState = { ...base.state }; Object.defineProperty(hiddenState, "version", { value: 1, enumerable: false });
  assert.deepEqual(reviewImportMappingReviewState(hiddenRoot), { ok: false, code: "workflow-runtime-invalid" });
  assert.deepEqual(reviewImportMappingReviewState({ ...base, state: hiddenState }), { ok: false, code: "workflow-runtime-invalid" });
  assert.deepEqual(reviewImportMappingReviewState(Object.assign(Object.create({}), base)), { ok: false, code: "workflow-runtime-invalid" });
  assert.deepEqual(reviewImportMappingReviewState({ ...base, state: Object.assign(Object.create({}), base.state) }), { ok: false, code: "workflow-runtime-invalid" });
  const draft = { ...base.state.draft }; Object.defineProperty(draft, "entries", { enumerable: true, get() { calls += 1; throw new Error("no"); } });
  assert.deepEqual(reviewImportMappingReviewState({ ...base, state: { ...base.state, draft } }), { ok: false, code: "workflow-runtime-invalid" });
  const confirmation = {}; Object.defineProperty(confirmation, "version", { enumerable: true, get() { calls += 1; throw new Error("no"); } });
  assert.deepEqual(reviewImportMappingReviewState({ ...base, state: { ...base.state, confirmations: [confirmation] } }), { ok: false, code: "workflow-runtime-invalid" });
  assert.equal(calls, 0);
  const nullState = Object.assign(Object.create(null), base.state);
  const nullRoot = Object.assign(Object.create(null), { ...base, state: nullState });
  assert.equal(reviewImportMappingReviewState(nullRoot).ok, true);
});

test("rejects structural fingerprint mismatch", () => {
  const input = stateInput();
  assert.deepEqual(reviewImportMappingReviewState({ ...input, state: { ...input.state, structuralSchemaFingerprint: "a".repeat(64) } }), { ok: false, code: "workflow-runtime-invalid" });
});

test("rejects stale duplicate mismatched and unrequested confirmations", () => {
  const value = evaluated(); const one = confirmationsFrom([value.confirmationRequests[0]!])[0]!;
  for (const confirmations of [
    [one, { ...one }],
    [{ ...one, mappingRevision: 2 }],
    [{ ...one, confirmationRef: "unrequested" }],
    [{ ...one, acceptedValue: `${one.acceptedValue}:mismatch` }],
  ]) {
    const input = stateInput(completeDraft(), confirmations);
    const snapshot = structuredClone(input);
    assert.deepEqual(reviewImportMappingReviewState(input), { ok: false, code: "workflow-runtime-invalid" });
    assert.deepEqual(input, snapshot);
  }
});

test("enforces confirmation count and UTF-8 bytes before source decoding", () => {
  const base = stateInput();
  const invalidSource = { ...base, source: null, state: { ...base.state, confirmations: Array(1_025).fill(null) } };
  assert.deepEqual(reviewImportMappingReviewState(invalidSource), { ok: false, code: "workflow-resource-limit" });
  const huge = [{ value: "é".repeat(150_001) }];
  assert.deepEqual(reviewImportMappingReviewState({ ...base, source: null, state: { ...base.state, confirmations: huge } }), { ok: false, code: "workflow-resource-limit" });
  let calls = 0; const accessor = {}; Object.defineProperty(accessor, "x", { enumerable: true, get() { calls += 1; return 1; } });
  assert.deepEqual(reviewImportMappingReviewState({ ...base, state: { ...base.state, confirmations: [accessor] } }), { ok: false, code: "workflow-runtime-invalid" }); assert.equal(calls, 0);
});

test("supports retained sources above 256000 cells", () => {
  const headers = Array.from({ length: 128 }, (_, index) => `C${index}`); headers.splice(0, 5, "Timestamp", "Symbol", "Action", "Quantity", "Price");
  const rows = Array.from({ length: 2_048 }, (_, row) => headers.map((_header, col) => col === 0 ? `2026-01-02 03:04:${String(row % 60).padStart(2, "0")}-07:00` : "x").join(","));
  const retained = source(`${headers.join(",")}\n${rows.join("\n")}`); assert.ok(retained.metrics.cells > 256_000);
  const sourceSnapshot = structuredClone(retained);
  const created = createImportMappingReviewState(retained);
  const directCreated = reviewImportMappingConfirmations({ version: 1, source: retained, draft: createEmptyImportMappingDraft(), confirmations: [] });
  assert.equal(created.ok, true); assert.equal(directCreated.ok, true);
  if (!created.ok || !directCreated.ok) throw new Error("large-source creation fixture failed");
  assert.equal(created.value.state.draftRevision, 1);
  assert.deepEqual(created.value.state.confirmations, []);
  assert.deepEqual(created.value.review, directCreated.value);
  assert.deepEqual(created.value.state.draft, createEmptyImportMappingDraft());
  assert.equal(created.value.state.structuralSchemaFingerprint, directCreated.value.evaluation.structuralSchemaFingerprint);
  const createdStateInput = { version: 1, source: retained, state: created.value.state };
  const createdStateInputSnapshot = structuredClone(createdStateInput);
  const reviewedCreatedState = reviewImportMappingReviewState(createdStateInput);
  assert.equal(reviewedCreatedState.ok, true);
  if (!reviewedCreatedState.ok) throw new Error("large-source created-state review fixture failed");
  assert.deepEqual(reviewedCreatedState.value, created.value);
  assert.deepEqual(createdStateInput, createdStateInputSnapshot);
  assert.deepEqual(retained, sourceSnapshot);

  const draft = completeDraft({ entries: completeDraft().entries.map((entry) => entry.input.kind === "column" ? { ...entry, input: { ...entry.input, header: headers[entry.input.ordinal]! } } : entry) });
  const input = stateInput(draft, [], 1, retained);
  const inputSnapshot = structuredClone(input);
  const reviewed = reviewImportMappingReviewState(input);
  const repeated = reviewImportMappingReviewState(input);
  const directReviewed = reviewImportMappingConfirmations({ version: 1, source: retained, draft, confirmations: [] });
  assert.equal(reviewed.ok, true); assert.equal(repeated.ok, true); assert.equal(directReviewed.ok, true);
  if (!reviewed.ok || !repeated.ok || !directReviewed.ok) throw new Error("large-source complete review fixture failed");
  assert.deepEqual(reviewed.value, repeated.value);
  assert.deepEqual(reviewed.value.review, directReviewed.value);
  assert.deepEqual(reviewed.value.state.draft, draft);
  assert.deepEqual(input, inputSnapshot);
  assert.deepEqual(retained, sourceSnapshot);
});

test("rejects stale revisions before applying operations", () => {
  const input = stateInput(); const before = structuredClone(input); const request = evaluated().confirmationRequests[0]!;
  for (const command of [editCommand({ version: 1, kind: "set-currency", value: null }, 2), confirmCommand(confirmationCommand(request), 2)]) assert.deepEqual(applyImportMappingReviewCommand(input, command, null), { ok: false, code: "stale-revision", currentRevision: 1 });
  assert.deepEqual(input, before);
});

test("changed edits clear confirmations and increment once", () => {
  const value = evaluated(); const confirmations = confirmationsFrom(value.confirmationRequests); const input = stateInput(completeDraft(), confirmations, 4);
  const result = applyImportMappingReviewCommand(input, editCommand({ version: 1, kind: "set-currency", value: { source: "file", value: "CAD", allowMixed: false } }, 4), null);
  assert.equal(result.ok, true); if (!result.ok) return;
  assert.equal(result.value.changed, true); assert.equal(result.value.report.state.draftRevision, 5); assert.deepEqual(result.value.report.state.confirmations, []);
  assert.deepEqual(result.value.invalidatedConfirmationRefs, value.confirmationRequests.map((item) => item.confirmationRef));
  const direct = reviewImportMappingConfirmations({ version: 1, source: input.source, draft: result.value.report.state.draft, confirmations: [] }); assert.equal(direct.ok, true); if (direct.ok) assert.deepEqual(result.value.report.review, direct.value);
});

test("all ten edit kinds delegate and reevaluate", () => {
  const editFactories: Array<(draft: ImportMappingDraft) => ImportMappingDraftEdit> = [
    () => ({ version: 1, kind: "set-entry", entry: column("external.executionId", 5, true) }),
    () => ({ version: 1, kind: "remove-entry", target: "price" }),
    () => ({ version: 1, kind: "set-ignored-columns", ordinals: [5] }),
    () => ({ version: 1, kind: "set-action", value: { mappings: [{ sourceValue: "Buy", side: "buy", positionEffect: "open" }], quantitySign: "unsigned" } }),
    () => ({ version: 1, kind: "set-time", value: { format: "yyyy-MM-dd HH:mm:ssXXX", timezone: { kind: "from-source" }, dstFold: "earlier" } }),
    () => ({ version: 1, kind: "set-currency", value: { source: "file", value: "CAD", allowMixed: false } }),
    () => ({ version: 1, kind: "set-fee-semantics", value: { sign: "cost-negative", includes: "commission" } }),
    () => ({ version: 1, kind: "set-external-identifier", identifier: "execution", value: { issuer: "broker", scope: "account" } }),
    () => ({ version: 1, kind: "set-financial-semantics", value: [{ target: "financial.commission", scope: "execution", basis: "source-reported", authority: "advisory", completeness: "complete" }] }),
    (draft) => ({ version: 1, kind: "set-workflow-context", value: { ...draft.workflowContext!, sourcePrecision: { pricesAreExact: false, priceScale: 2 } } }),
  ];
  const coveredKinds = new Set<ImportMappingDraftEdit["kind"]>();
  for (const makeEdit of editFactories) {
    const retained = source();
    const draft = completeDraft();
    const edit = makeEdit(draft);
    coveredKinds.add(edit.kind);
    const initialEvaluation = evaluated(draft, retained);
    const confirmations = confirmationsFrom(initialEvaluation.confirmationRequests);
    assert.ok(confirmations.length > 0);
    const input = stateInput(draft, confirmations, 7, retained);
    const command = editCommand(edit, 7);
    const inputSnapshot = structuredClone(input);
    const commandSnapshot = structuredClone(command);

    const directDraft = applyImportMappingDraftEdit(draft, edit);
    assert.equal(directDraft.ok, true);
    if (!directDraft.ok) throw new Error(`${edit.kind} direct Slice 5 application failed`);
    const directReview = reviewImportMappingConfirmations({ version: 1, source: retained, draft: directDraft.value, confirmations: [] });
    assert.equal(directReview.ok, true);
    if (!directReview.ok) throw new Error(`${edit.kind} direct Slice 6 review failed`);

    const result = applyImportMappingReviewCommand(input, command, null);
    assert.equal(result.ok, true);
    if (!result.ok) throw new Error(`${edit.kind} Slice 7 transition failed`);
    assert.equal(result.value.changed, true);
    assert.equal(result.value.report.state.draftRevision, 8);
    assert.deepEqual(result.value.report.state.draft, directDraft.value);
    assert.deepEqual(result.value.report.state.confirmations, []);
    assert.deepEqual(result.value.report.review.confirmations, []);
    assert.deepEqual(result.value.invalidatedConfirmationRefs, confirmations.map((item) => item.confirmationRef));
    assert.deepEqual(result.value.report.review, directReview.value);
    assert.deepEqual(input, inputSnapshot);
    assert.deepEqual(command, commandSnapshot);
  }
  assert.deepEqual([...coveredKinds].sort(), ["remove-entry", "set-action", "set-currency", "set-entry", "set-external-identifier", "set-fee-semantics", "set-financial-semantics", "set-ignored-columns", "set-time", "set-workflow-context"]);
});

test("no-op edits preserve revision confirmations and timestamps", () => {
  const value = evaluated(); const confirmations = confirmationsFrom(value.confirmationRequests); const input = stateInput(completeDraft(), confirmations, 9);
  const edits: ImportMappingDraftEdit[] = [{ version: 1, kind: "set-currency", value: completeDraft().currency }, { version: 1, kind: "remove-entry", target: "financial.commission" }];
  for (const edit of edits) { const result = applyImportMappingReviewCommand(input, editCommand(edit, 9), null); assert.equal(result.ok, true); if (result.ok) { assert.equal(result.value.changed, false); assert.equal(result.value.report.state.draftRevision, 9); assert.deepEqual(result.value.report.state.confirmations, confirmations); assert.deepEqual(result.value.invalidatedConfirmationRefs, []); } }
});

test("draft equality ignores record insertion order and preserves array order", () => {
  const reorderedCurrency = Object.assign(Object.create(null), { allowMixed: false, value: "USD", source: "file" });
  const noOp = applyImportMappingReviewCommand(stateInput(), editCommand({ version: 1, kind: "set-currency", value: reorderedCurrency }), null); assert.equal(noOp.ok, true); if (noOp.ok) assert.equal(noOp.value.changed, false);
  const mappings = [
    { sourceValue: "Buy", side: "buy" as const, positionEffect: "open" as const },
    { sourceValue: "Sell", side: "sell" as const, positionEffect: "close" as const },
  ];
  const draft = completeDraft({ action: { mappings, quantitySign: "unsigned" } });
  const changed = applyImportMappingReviewCommand(stateInput(draft), editCommand({ version: 1, kind: "set-action", value: { mappings: [...mappings].reverse(), quantitySign: "unsigned" } }), null);
  assert.equal(changed.ok, true);
  if (changed.ok) {
    assert.equal(changed.value.changed, true);
    assert.deepEqual(changed.value.report.state.draft.action?.mappings, [...mappings].reverse());
  }
});

test("workflow-context edits invalidate confirmations", () => {
  const draft = completeDraft(); const value = evaluated(draft); const confirmations = confirmationsFrom(value.confirmationRequests);
  const result = applyImportMappingReviewCommand(stateInput(draft, confirmations), editCommand({ version: 1, kind: "set-workflow-context", value: { ...draft.workflowContext!, sourcePrecision: { pricesAreExact: false, priceScale: 2 } } }), null);
  assert.equal(result.ok, true); if (result.ok) { assert.equal(result.value.changed, true); assert.deepEqual(result.value.report.state.confirmations, []); assert.equal(result.value.report.review.evaluation.mappingDigest, value.mappingDigest); }
});

test("incomplete and blocked edited drafts remain reviewable", () => {
  const incomplete = applyImportMappingReviewCommand(stateInput(), editCommand({ version: 1, kind: "set-workflow-context", value: null }), null);
  assert.equal(incomplete.ok, true); if (incomplete.ok) assert.equal(incomplete.value.report.review.evaluation.readiness, "semantically-unresolved");
  const blocked = applyImportMappingReviewCommand(stateInput(), editCommand({
    version: 1,
    kind: "set-action",
    value: {
      mappings: [
        { sourceValue: "Buy", side: "buy", positionEffect: "unspecified" },
        { sourceValue: " buy ", side: "sell", positionEffect: "unspecified" },
      ],
      quantitySign: "unsigned",
    },
  }), null);
  assert.equal(blocked.ok, true); if (blocked.ok) assert.equal(blocked.value.report.review.evaluation.readiness, "blocked");
});

test("acceptance adds one confirmation and increments review revision", () => {
  const value = evaluated(); const existing = confirmationsFrom([value.confirmationRequests[0]!])[0]!; const selected = value.confirmationRequests[1]!;
  const result = applyImportMappingReviewCommand(stateInput(completeDraft(), [existing], 3), confirmCommand(confirmationCommand(selected), 3), CONFIRMED_AT);
  assert.equal(result.ok, true); if (!result.ok) return;
  assert.equal(result.value.changed, true); assert.equal(result.value.report.state.draftRevision, 4); assert.deepEqual(result.value.report.state.confirmations, [existing, { ...selected, confirmedAt: CONFIRMED_AT }]); assert.deepEqual(result.value.invalidatedConfirmationRefs, []); assert.equal(result.value.report.review.evaluation.mappingRevision, value.mappingRevision);
});

test("acceptance replay preserves timestamp and revision", () => {
  const request = evaluated().confirmationRequests[0]!; const existing = confirmationsFrom([request], CONFIRMED_AT)[0]!;
  const result = applyImportMappingReviewCommand(stateInput(completeDraft(), [existing], 5), confirmCommand(confirmationCommand(request), 5), "2020-01-01T00:00:00Z");
  assert.equal(result.ok, true); if (result.ok) { assert.equal(result.value.changed, false); assert.equal(result.value.report.state.draftRevision, 5); assert.equal(result.value.report.state.confirmations[0]?.confirmedAt, CONFIRMED_AT); }
});

test("revocation removes only its selected confirmation", () => {
  const requests = evaluated().confirmationRequests; const confirmations = confirmationsFrom(requests.slice(0, 2));
  const changed = applyImportMappingReviewCommand(stateInput(completeDraft(), confirmations, 6), confirmCommand(confirmationCommand(requests[0]!, "revoke"), 6), null);
  assert.equal(changed.ok, true); if (changed.ok) { assert.equal(changed.value.changed, true); assert.equal(changed.value.report.state.draftRevision, 7); assert.deepEqual(changed.value.report.state.confirmations, [confirmations[1]]); assert.deepEqual(changed.value.invalidatedConfirmationRefs, []); }
  const noOp = applyImportMappingReviewCommand(stateInput(completeDraft(), [], 6), confirmCommand(confirmationCommand(requests[0]!, "revoke"), 6), null); assert.equal(noOp.ok, true); if (noOp.ok) { assert.equal(noOp.value.changed, false); assert.equal(noOp.value.report.state.draftRevision, 6); }
});

test("timestamp and stale binding failures propagate", () => {
  const request = evaluated().confirmationRequests[0]!;
  assert.deepEqual(applyImportMappingReviewCommand(stateInput(), editCommand({ version: 1, kind: "set-currency", value: null }), CONFIRMED_AT), { ok: false, code: "workflow-runtime-invalid" });
  assert.deepEqual(applyImportMappingReviewCommand(stateInput(), confirmCommand(confirmationCommand(request)), null), { ok: false, code: "workflow-runtime-invalid" });
  assert.deepEqual(applyImportMappingReviewCommand(stateInput(), confirmCommand(confirmationCommand(request)), "2026-10-03T12:00:00+00:00"), { ok: false, code: "workflow-runtime-invalid" });
  assert.deepEqual(applyImportMappingReviewCommand(stateInput(), confirmCommand(confirmationCommand(request, "revoke")), CONFIRMED_AT), { ok: false, code: "workflow-runtime-invalid" });
  assert.deepEqual(applyImportMappingReviewCommand(stateInput(), confirmCommand({ ...confirmationCommand(request), mappingRevision: 2 }), CONFIRMED_AT), { ok: false, code: "workflow-runtime-invalid" });
});

test("revision overflow rejects changes but allows no-ops", () => {
  const request = evaluated().confirmationRequests[0]!; const confirmation = confirmationsFrom([request])[0]!; const max = Number.MAX_SAFE_INTEGER;
  assert.deepEqual(applyImportMappingReviewCommand(stateInput(completeDraft(), [], max), editCommand({ version: 1, kind: "set-currency", value: { source: "file", value: "CAD", allowMixed: false } }, max), null), { ok: false, code: "workflow-resource-limit" });
  assert.deepEqual(applyImportMappingReviewCommand(stateInput(completeDraft(), [], max), confirmCommand(confirmationCommand(request), max), CONFIRMED_AT), { ok: false, code: "workflow-resource-limit" });
  assert.deepEqual(applyImportMappingReviewCommand(stateInput(completeDraft(), [confirmation], max), confirmCommand(confirmationCommand(request, "revoke"), max), null), { ok: false, code: "workflow-resource-limit" });
  const noOp = applyImportMappingReviewCommand(stateInput(completeDraft(), [], max), editCommand({ version: 1, kind: "set-currency", value: completeDraft().currency }, max), null); assert.equal(noOp.ok, true);
  const replay = applyImportMappingReviewCommand(stateInput(completeDraft(), [confirmation], max), confirmCommand(confirmationCommand(request), max), "2020-01-01T00:00:00Z"); assert.equal(replay.ok, true);
});

test("complete output bounds never return oversized success", () => {
  const created = createImportMappingReviewState(source()); assert.equal(created.ok, true); if (created.ok) assert.ok(jsonBytes(created.value) <= PHASE_3_WORKFLOW_LIMITS.jobReviewBytes);
  const reviewed = reviewImportMappingReviewState(stateInput()); assert.equal(reviewed.ok, true); if (reviewed.ok) assert.ok(jsonBytes(reviewed.value) <= PHASE_3_WORKFLOW_LIMITS.jobReviewBytes);
  const transitioned = applyImportMappingReviewCommand(stateInput(), editCommand({ version: 1, kind: "set-currency", value: { source: "file", value: "CAD", allowMixed: false } }), null); assert.equal(transitioned.ok, true); if (transitioned.ok) assert.ok(jsonBytes(transitioned.value) <= PHASE_3_WORKFLOW_LIMITS.jobReviewBytes);

  const headers = Array.from({ length: 128 }, (_value, index) => `H${String(index).padStart(3, "0")}-${"漢".repeat(238)}`);
  const retained = source(`${headers.join(",")}\n${headers.map(() => "x").join(",")}`);
  const entries: MappingEntry[] = Array.from({ length: 96 }, (_value, index) => ({
    target: "instrument.venue",
    input: {
      kind: "compose",
      operation: "join",
      inputs: Array.from({ length: 8 }, (_partValue, part) => {
        const ordinal = (index * 8 + part) % headers.length;
        return { ordinal, header: headers[ordinal]! };
      }),
      separator: "/",
    },
    transforms: Array.from({ length: 8 }, () => ({ kind: "trim" as const })),
    optional: true,
  }));
  const largeDraft: ImportMappingDraft = {
    ...createEmptyImportMappingDraft(),
    entries,
    externalIdentifiers: {
      execution: { issuer: "漢".repeat(100), scope: "漢".repeat(100) },
      order: null,
      "provider-account": null,
    },
  };
  const largeEvaluation = evaluated(largeDraft, retained);
  const largeConfirmations = confirmationsFrom(largeEvaluation.confirmationRequests);
  assert.deepEqual(largeConfirmations, []);
  assert.equal(entries.every((entry) => entry.input.kind === "compose" && entry.input.operation === "join" && entry.input.inputs.length === 8), true);
  assert.equal(entries.every((entry) => entry.input.kind === "compose" && entry.input.inputs.every((part) => headers[part.ordinal] === part.header)), true);
  const direct = reviewImportMappingConfirmations({ version: 1, source: retained, draft: largeDraft, confirmations: largeConfirmations });
  assert.equal(direct.ok, true); if (!direct.ok) return;
  const largeState = stateInput(largeDraft, largeConfirmations, 1, retained);
  assert.ok(jsonBytes(largeState.state) <= PHASE_3_WORKFLOW_LIMITS.draftDocumentBytes);
  assert.ok(jsonBytes(largeConfirmations) <= PHASE_3_WORKFLOW_LIMITS.confirmationBytes);
  assert.ok(jsonBytes({ version: 1, state: largeState.state, review: direct.value }) > PHASE_3_WORKFLOW_LIMITS.jobReviewBytes);
  assert.deepEqual(reviewImportMappingReviewState(largeState), { ok: false, code: "workflow-resource-limit" });
});

test("all successful paths are deeply detached and immutable", () => {
  const requests = evaluated().confirmationRequests; const confirmed = confirmationsFrom(requests.slice(0, 2));
  type SuccessfulCall = () => ReturnType<typeof applyImportMappingReviewCommand>
    | ReturnType<typeof createImportMappingReviewState>
    | ReturnType<typeof reviewImportMappingReviewState>;
  const cases: Array<{ callerValues: unknown[]; run: SuccessfulCall }> = [];
  const retained = source();
  cases.push({ callerValues: [retained], run: () => createImportMappingReviewState(retained) });
  const reviewedInput = stateInput(completeDraft(), confirmed);
  cases.push({ callerValues: [reviewedInput], run: () => reviewImportMappingReviewState(reviewedInput) });
  const addApplyCase = (input: ReturnType<typeof stateInput>, command: ImportMappingReviewCommand, confirmedAt: unknown) => {
    cases.push({
      callerValues: [input, command],
      run: () => applyImportMappingReviewCommand(input, command, confirmedAt),
    });
  };
  addApplyCase(stateInput(completeDraft(), confirmed), editCommand({ version: 1, kind: "set-currency", value: { source: "file", value: "CAD", allowMixed: false } }), null);
  addApplyCase(stateInput(completeDraft(), confirmed), editCommand({ version: 1, kind: "set-currency", value: completeDraft().currency }), null);
  addApplyCase(stateInput(completeDraft(), confirmed.slice(0, 1)), confirmCommand(confirmationCommand(requests[1]!)), CONFIRMED_AT);
  addApplyCase(stateInput(completeDraft(), confirmed.slice(0, 1)), confirmCommand(confirmationCommand(requests[0]!)), "2020-01-01T00:00:00Z");
  addApplyCase(stateInput(completeDraft(), confirmed), confirmCommand(confirmationCommand(requests[0]!, "revoke")), null);

  for (const { callerValues, run } of cases) {
    const callerSnapshot = structuredClone(callerValues);
    const first = run(); const second = run();
    assert.equal(first.ok, true); assert.equal(second.ok, true);
    if (!first.ok || !second.ok) throw new Error("detachment fixture unexpectedly failed");
    const snapshot = structuredClone(second); assert.notEqual(first.value, second.value);
    const firstReport = "report" in first.value ? first.value.report : first.value;
    const secondReport = "report" in second.value ? second.value.report : second.value;
    assert.notEqual(firstReport, secondReport);
    assert.notEqual(firstReport.state, secondReport.state);
    assert.notEqual(firstReport.state.draft, secondReport.state.draft);
    assert.notEqual(firstReport.state.draft.entries, secondReport.state.draft.entries);
    for (let index = 0; index < firstReport.state.draft.entries.length; index += 1) {
      assert.notEqual(firstReport.state.draft.entries[index], secondReport.state.draft.entries[index]);
      assert.notEqual(firstReport.state.draft.entries[index]?.input, secondReport.state.draft.entries[index]?.input);
      assert.notEqual(firstReport.state.draft.entries[index]?.transforms, secondReport.state.draft.entries[index]?.transforms);
    }
    assert.notEqual(firstReport.review, secondReport.review);
    assert.notEqual(firstReport.review.evaluation, secondReport.review.evaluation);
    assert.notEqual(firstReport.review.evaluation.confirmationRequests, secondReport.review.evaluation.confirmationRequests);
    for (let index = 0; index < firstReport.review.evaluation.confirmationRequests.length; index += 1) {
      assert.notEqual(firstReport.review.evaluation.confirmationRequests[index], secondReport.review.evaluation.confirmationRequests[index]);
    }
    const firstSpecification = firstReport.review.evaluation.specification;
    const secondSpecification = secondReport.review.evaluation.specification;
    assert.equal(firstSpecification === null, secondSpecification === null);
    if (firstSpecification && secondSpecification) {
      assert.notEqual(firstSpecification, secondSpecification);
      assert.notEqual(firstSpecification.entries, secondSpecification.entries);
      for (let index = 0; index < firstSpecification.entries.length; index += 1) {
        assert.notEqual(firstSpecification.entries[index], secondSpecification.entries[index]);
        assert.notEqual(firstSpecification.entries[index]?.input, secondSpecification.entries[index]?.input);
        assert.notEqual(firstSpecification.entries[index]?.transforms, secondSpecification.entries[index]?.transforms);
      }
    }
    assert.notEqual(firstReport.state.confirmations, secondReport.state.confirmations);
    assert.notEqual(firstReport.review.confirmations, secondReport.review.confirmations);
    assert.notEqual(firstReport.state.confirmations, firstReport.review.confirmations);
    for (let index = 0; index < firstReport.state.confirmations.length; index += 1) {
      assert.notEqual(firstReport.state.confirmations[index], secondReport.state.confirmations[index]);
      assert.notEqual(firstReport.review.confirmations[index], secondReport.review.confirmations[index]);
      assert.notEqual(firstReport.state.confirmations[index], firstReport.review.confirmations[index]);
    }
    (firstReport.state.draft.entries as MappingEntry[]).pop();
    const stateConfirmation = firstReport.state.confirmations[0];
    if (stateConfirmation) (stateConfirmation as { confirmedAt: string }).confirmedAt = "2030-01-01T00:00:00Z";
    const request = firstReport.review.evaluation.confirmationRequests[0];
    if (request) (request as { acceptedValue: string }).acceptedValue = "mutated";
    if (firstSpecification?.entries[0]) (firstSpecification.entries[0] as { optional: boolean }).optional = !firstSpecification.entries[0].optional;
    assert.deepEqual(second, snapshot);
    assert.deepEqual(callerValues, callerSnapshot);
  }
});

test("preserves semantic evidence and phase boundaries", () => {
  const draft = completeDraft({
    entries: [...completeDraft().entries, constant("financial.commission", "0"), { target: "financial.executionFee", input: { kind: "unavailable", state: "unknown", reason: "not reported" }, transforms: [], optional: true }, column("external.executionId", 5)],
    financialSemantics: [{ target: "financial.commission", scope: "execution", basis: "source-reported", authority: "authoritative", completeness: "complete" }],
    externalIdentifiers: { execution: { issuer: "broker", scope: "account" }, order: null, "provider-account": null },
  });
  const result = reviewImportMappingReviewState(stateInput(draft)); assert.equal(result.ok, true); if (!result.ok) return;
  assert.equal(result.value.review.evaluation.specification?.origin.kind, "generic"); assert.equal(result.value.review.evaluation.specification?.currency.fx, "none");
  assert.deepEqual(result.value.review.evaluation.specification?.entries.slice(-3).map((entry) => entry.input.kind), ["constant", "unavailable", "column"]);
  assert.deepEqual(result.value.review.evaluation.specification?.externalIdentifiers?.execution, { issuer: "broker", scope: "account", confirmationRef: "draft:external-execution" });
  assert.deepEqual(Object.keys(result.value.state), ["version", "draftRevision", "structuralSchemaFingerprint", "draft", "confirmations"]);
});
