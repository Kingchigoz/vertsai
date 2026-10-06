import assert from "node:assert/strict";
import test from "node:test";

import { PHASE_2_RUNTIME_LIMITS } from "../lib/trading/import/contract-runtime.ts";
import { createEmptyImportMappingDraft, type ImportMappingDraft } from "../lib/trading/import/mapping-draft.ts";
import * as confirmationModule from "../lib/trading/import/mapping-confirmations.ts";
import {
  applyImportConfirmationCommand,
  decodeImportConfirmationCommand,
  reviewImportMappingConfirmations,
  type ImportConfirmationCommand,
} from "../lib/trading/import/mapping-confirmations.ts";
import type { MappingEntry } from "../lib/trading/import/mapping-spec.ts";
import {
  evaluateImportMappingDraft,
  type ImportMappingConfirmationRequest,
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
  return { target, input: { kind: "constant", value, confirmationRef: "caller:ignored" }, transforms: [], optional };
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

function input(
  draft: unknown = completeDraft(),
  confirmations: unknown = [],
  retained: unknown = source(),
) {
  return { version: 1, source: retained, draft, confirmations };
}

function evaluation(draft: unknown = completeDraft(), confirmations: unknown = [], retained: unknown = source()) {
  const result = evaluateImportMappingDraft(input(draft, confirmations, retained));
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

function commandFor(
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

function initialRequest(draft: ImportMappingDraft = completeDraft(), retained: RetainedImportSource = source()) {
  const value = evaluation(draft, [], retained);
  assert.ok(value.confirmationRequests[0]);
  return { value, request: value.confirmationRequests[0]! };
}

function exactByteConfirmations(targetBytes: number): MappingConfirmation[] {
  const encoder = new TextEncoder();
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
    confirmedAt: CONFIRMED_AT,
  }));
  let remaining = targetBytes - encoder.encode(JSON.stringify(confirmations)).byteLength;
  assert.ok(remaining >= 0);
  for (const confirmation of confirmations) {
    if (remaining === 0) break;
    const ascii = remaining % 2;
    const multi = Math.min(512 - ascii, Math.floor(remaining / 2));
    confirmation.acceptedValue = `${"é".repeat(multi)}${ascii ? "x" : ""}`;
    remaining -= multi * 2 + ascii;
  }
  assert.equal(remaining, 0);
  assert.equal(encoder.encode(JSON.stringify(confirmations)).byteLength, targetBytes);
  return confirmations;
}

test("decodes valid accept and revoke commands into detached exact DTOs", () => {
  const request = initialRequest().request;
  for (const kind of ["accept", "revoke"] as const) {
    const command = commandFor(request, kind);
    const decoded = decodeImportConfirmationCommand(command);
    assert.deepEqual(decoded, { ok: true, value: command });
    assert.notEqual(decoded.ok && decoded.value, command);
    assert.deepEqual(Object.keys(decoded.ok ? decoded.value : {}), ["version", "kind", "confirmationRef", "schemaFingerprint", "mappingDigest", "mappingRevision"]);
  }
});

test("command fields are required and authority or timestamp fields are forbidden", () => {
  const command = commandFor(initialRequest().request) as unknown as Record<string, unknown>;
  for (const key of Object.keys(command)) {
    const candidate = { ...command }; delete candidate[key];
    assert.deepEqual(decodeImportConfirmationCommand(candidate), { ok: false, code: "workflow-runtime-invalid" });
  }
  for (const key of ["confirmedAt", "acceptedValue", "target", "context", "origin", "presetId", "ownerUid", "accountId"]) {
    assert.deepEqual(decodeImportConfirmationCommand({ ...command, [key]: "x" }), { ok: false, code: "workflow-runtime-invalid" });
  }
});

test("command version and kind failures preserve exact categories", () => {
  const command = commandFor(initialRequest().request);
  assert.deepEqual(decodeImportConfirmationCommand({ ...command, version: 2 }), { ok: false, code: "workflow-version-unsupported" });
  assert.deepEqual(decodeImportConfirmationCommand({ ...command, version: "1" }), { ok: false, code: "workflow-runtime-invalid" });
  assert.deepEqual(decodeImportConfirmationCommand({ ...command, kind: "approve" }), { ok: false, code: "workflow-runtime-invalid" });
});

test("command references digests and revisions use exact grammars", () => {
  const command = commandFor(initialRequest().request);
  for (const patch of [
    { confirmationRef: "bad ref" }, { confirmationRef: "x".repeat(161) },
    { schemaFingerprint: "A".repeat(64) }, { mappingDigest: "a".repeat(63) },
    { mappingRevision: 0 }, { mappingRevision: 1.5 }, { mappingRevision: Number.MAX_SAFE_INTEGER + 1 },
  ]) assert.deepEqual(decodeImportConfirmationCommand({ ...command, ...patch }), { ok: false, code: "workflow-runtime-invalid" });
});

test("null-prototype command and review roots produce ordinary detached outputs", () => {
  const request = initialRequest().request;
  const command = Object.assign(Object.create(null), commandFor(request));
  const decoded = decodeImportConfirmationCommand(command);
  assert.equal(decoded.ok, true);
  if (decoded.ok) assert.equal(Object.getPrototypeOf(decoded.value), Object.prototype);
  const root = Object.assign(Object.create(null), input());
  const reviewed = reviewImportMappingConfirmations(root);
  assert.equal(reviewed.ok, true);
  if (reviewed.ok) assert.equal(Object.getPrototypeOf(reviewed.value), Object.prototype);
});

test("command and review root getters are rejected without invocation", () => {
  const command = commandFor(initialRequest().request) as unknown as Record<string, unknown>;
  for (const key of Object.keys(command)) {
    let calls = 0; const candidate = { ...command };
    Object.defineProperty(candidate, key, { enumerable: true, get() { calls += 1; throw new Error("no"); } });
    assert.deepEqual(decodeImportConfirmationCommand(candidate), { ok: false, code: "workflow-runtime-invalid" });
    assert.equal(calls, 0);
  }
  const root = input() as Record<string, unknown>;
  for (const key of Object.keys(root)) {
    let calls = 0; const candidate = { ...root };
    Object.defineProperty(candidate, key, { enumerable: true, get() { calls += 1; throw new Error("no"); } });
    assert.deepEqual(reviewImportMappingConfirmations(candidate), { ok: false, code: "workflow-runtime-invalid" });
    assert.equal(calls, 0);
  }
});

test("hostile command and review structures fail closed", () => {
  const command = commandFor(initialRequest().request);
  const cycle: Record<string, unknown> = { ...command }; cycle.self = cycle;
  const protoExtra = { ...command } as Record<string, unknown>; Object.defineProperty(protoExtra, "__proto__", { value: null, enumerable: true });
  const hidden = { ...command }; Object.defineProperty(hidden, "hidden", { value: true });
  const hostile: unknown[] = [Object.create({}), [1, , 2], cycle, { ...command, x: Symbol("x") }, { ...command, x: () => 1 }, { ...command, x: 1n }, new Map(), new Set(), protoExtra, hidden];
  for (const value of hostile) assert.equal(decodeImportConfirmationCommand(value).ok, false);
  assert.equal(reviewImportMappingConfirmations({ ...input(), extra: true }).ok, false);
  assert.equal(reviewImportMappingConfirmations(Object.create(input())).ok, false);
});

test("command JSON exceeding 300000 UTF-8 bytes is a resource failure", () => {
  const candidate = { ...commandFor(initialRequest().request), forbidden: "é".repeat(150_001) };
  assert.ok(new TextEncoder().encode(JSON.stringify(candidate)).byteLength > PHASE_3_WORKFLOW_LIMITS.confirmationBytes);
  assert.deepEqual(decodeImportConfirmationCommand(candidate), { ok: false, code: "workflow-resource-limit" });
});

test("empty draft review matches Slice 5 incomplete evaluation", () => {
  const draft = createEmptyImportMappingDraft();
  const expected = evaluation(draft);
  const reviewed = reviewImportMappingConfirmations(input(draft));
  assert.deepEqual(reviewed, { ok: true, value: { version: 1, evaluation: expected, confirmations: [] } });
});

test("complete unconfirmed review preserves unresolved evaluation and request order", () => {
  const expected = evaluation();
  const reviewed = reviewImportMappingConfirmations(input());
  assert.equal(reviewed.ok, true);
  if (reviewed.ok) {
    assert.deepEqual(reviewed.value.evaluation, expected);
    assert.equal(reviewed.value.evaluation.readiness, "semantically-unresolved");
    assert.deepEqual(reviewed.value.confirmations, []);
  }
});

test("retained sources above 256000 cells remain reviewable", () => {
  const headers = Array.from({ length: 128 }, (_, index) => `C${index}`);
  headers.splice(0, 5, "Timestamp", "Symbol", "Action", "Quantity", "Price");
  const rows = Array.from({ length: 2_048 }, (_, row) => headers.map((_header, col) => col === 0 ? `2026-01-02 03:04:${String(row % 60).padStart(2, "0")}-07:00` : "x").join(","));
  const retained = source(`${headers.join(",")}\n${rows.join("\n")}`);
  assert.ok(retained.metrics.cells > 256_000);
  const draft = completeDraft({ entries: completeDraft().entries.map((entry) => entry.input.kind === "column" ? { ...entry, input: { ...entry.input, header: headers[entry.input.ordinal]! } } : entry) });
  assert.equal(reviewImportMappingConfirmations(input(draft, [], retained)).ok, true);
});

test("source failures propagate unchanged", () => {
  assert.deepEqual(reviewImportMappingConfirmations(input(completeDraft(), [], null)), { ok: false, code: "source-runtime-invalid" });
});

test("confirmation count failure precedes source decoding", () => {
  assert.deepEqual(reviewImportMappingConfirmations(input(completeDraft(), Array(1_025).fill(null), null)), { ok: false, code: "workflow-resource-limit" });
});

test("confirmation JSON exact byte limits preserve strict review", () => {
  const at = exactByteConfirmations(300_000); const above = exactByteConfirmations(300_001);
  assert.deepEqual(reviewImportMappingConfirmations(input(completeDraft(), at)), { ok: false, code: "workflow-runtime-invalid" });
  assert.deepEqual(reviewImportMappingConfirmations(input(completeDraft(), above)), { ok: false, code: "workflow-resource-limit" });
});

test("fully bound confirmations produce executable strict review", () => {
  const first = evaluation(); const confirmations = confirmationsFrom(first.confirmationRequests);
  const reviewed = reviewImportMappingConfirmations(input(completeDraft(), confirmations));
  assert.equal(reviewed.ok, true);
  if (reviewed.ok) {
    assert.equal(reviewed.value.evaluation.readiness, "executable-mapping");
    assert.deepEqual(reviewed.value.confirmations, confirmations);
  }
});

test("strict review orders confirmations by current request order", () => {
  const requests = evaluation().confirmationRequests; const confirmations = confirmationsFrom(requests).reverse();
  const reviewed = reviewImportMappingConfirmations(input(completeDraft(), confirmations));
  assert.equal(reviewed.ok, true);
  if (reviewed.ok) {
    assert.deepEqual(reviewed.value.confirmations.map((item) => item.confirmationRef), requests.map((item) => item.confirmationRef));
    assert.ok(reviewed.value.confirmations.every((item) => item.confirmedAt === CONFIRMED_AT));
  }
});

test("duplicate confirmation references fail without deduplication", () => {
  const one = confirmationsFrom([initialRequest().request])[0]!;
  assert.deepEqual(reviewImportMappingConfirmations(input(completeDraft(), [one, { ...one }])), { ok: false, code: "workflow-runtime-invalid" });
});

test("stale schema mapping and revision bindings fail without rebinding", () => {
  const one = confirmationsFrom([initialRequest().request])[0]!;
  for (const patch of [{ schemaFingerprint: "a".repeat(64) }, { mappingDigest: "b".repeat(64) }, { mappingRevision: 2 }]) {
    assert.deepEqual(reviewImportMappingConfirmations(input(completeDraft(), [{ ...one, ...patch }])), { ok: false, code: "workflow-runtime-invalid" });
  }
});

test("confirmation semantic fields must match the current request", () => {
  const one = confirmationsFrom([initialRequest().request])[0]!;
  for (const patch of [{ kind: "currency" }, { target: "currency" }, { context: "x" }, { acceptedValue: "wrong" }]) {
    assert.deepEqual(reviewImportMappingConfirmations(input(completeDraft(), [{ ...one, ...patch }])), { ok: false, code: "workflow-runtime-invalid" });
  }
});

test("current bindings cannot authorize an unrequested reference", () => {
  const one = confirmationsFrom([initialRequest().request])[0]!;
  assert.deepEqual(reviewImportMappingConfirmations(input(completeDraft(), [{ ...one, confirmationRef: "unrequested" }])), { ok: false, code: "workflow-runtime-invalid" });
});

test("accept adds exactly one fully bound confirmation", () => {
  const { request } = initialRequest();
  const result = applyImportConfirmationCommand(input(), commandFor(request), CONFIRMED_AT);
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.value.changed, true);
    assert.deepEqual(result.value.review.confirmations, [{ ...request, confirmedAt: CONFIRMED_AT }]);
  }
});

test("sequential acceptance becomes executable only through Slice 5", () => {
  let state = input();
  for (const request of evaluation().confirmationRequests) {
    const result = applyImportConfirmationCommand(state, commandFor(request), CONFIRMED_AT);
    assert.equal(result.ok, true); if (!result.ok) return;
    state = input(completeDraft(), result.value.review.confirmations);
  }
  const final = reviewImportMappingConfirmations(state);
  assert.equal(final.ok, true); if (final.ok) assert.equal(final.value.evaluation.readiness, "executable-mapping");
});

test("identical accept replay preserves original timestamp", () => {
  const { request } = initialRequest();
  const first = applyImportConfirmationCommand(input(), commandFor(request), CONFIRMED_AT);
  assert.equal(first.ok, true); if (!first.ok) return;
  const replay = applyImportConfirmationCommand(input(completeDraft(), first.value.review.confirmations), commandFor(request), "2020-01-01T00:00:00Z");
  assert.equal(replay.ok, true);
  if (replay.ok) {
    assert.equal(replay.value.changed, false);
    assert.equal(replay.value.review.confirmations[0]?.confirmedAt, CONFIRMED_AT);
  }
});

test("accept and revoke timestamps follow the exact authority boundary", () => {
  const { request } = initialRequest();
  for (const value of [null, "", "2026-10-03T12:00:00+00:00", "x".repeat(PHASE_2_RUNTIME_LIMITS.scalarLength + 1)]) {
    assert.deepEqual(applyImportConfirmationCommand(input(), commandFor(request), value), { ok: false, code: "workflow-runtime-invalid" });
  }
  assert.deepEqual(applyImportConfirmationCommand(input(), commandFor(request, "revoke"), CONFIRMED_AT), { ok: false, code: "workflow-runtime-invalid" });
});

test("revoking a present confirmation removes only it and reevaluates readiness", () => {
  const value = evaluation(); const confirmations = confirmationsFrom(value.confirmationRequests);
  const selected = value.confirmationRequests[1]!;
  const result = applyImportConfirmationCommand(input(completeDraft(), confirmations), commandFor(selected, "revoke"), null);
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.value.changed, true);
    assert.equal(result.value.review.evaluation.readiness, "semantically-unresolved");
    assert.deepEqual(result.value.review.confirmations, confirmations.filter((item) => item.confirmationRef !== selected.confirmationRef));
  }
});

test("revoking an absent current confirmation is unchanged", () => {
  const { request } = initialRequest();
  const result = applyImportConfirmationCommand(input(), commandFor(request, "revoke"), null);
  assert.equal(result.ok, true);
  if (result.ok) { assert.equal(result.value.changed, false); assert.deepEqual(result.value.review.confirmations, []); }
});

test("unknown and stale commands fail without mutating inputs", () => {
  const { request } = initialRequest(); const root = input(); const before = structuredClone(root);
  const cases = [
    { ...commandFor(request), confirmationRef: "unknown" },
    { ...commandFor(request), schemaFingerprint: "a".repeat(64) },
    { ...commandFor(request), mappingDigest: "b".repeat(64) },
    { ...commandFor(request), mappingRevision: 2 },
  ];
  for (const command of cases) assert.deepEqual(applyImportConfirmationCommand(root, command, CONFIRMED_AT), { ok: false, code: "workflow-runtime-invalid" });
  assert.deepEqual(root, before);
});

test("accept rejects blocked and structurally incomplete drafts", () => {
  const request = initialRequest().request;
  const incomplete = { ...createEmptyImportMappingDraft(), entries: [column("price", 4)] };
  assert.deepEqual(applyImportConfirmationCommand(input(incomplete), commandFor(request), CONFIRMED_AT), { ok: false, code: "workflow-runtime-invalid" });
  const blocked = completeDraft({ entries: [...completeDraft().entries, column("price", 4)] });
  const blockedEvaluation = evaluation(blocked);
  assert.equal(blockedEvaluation.readiness, "blocked");
  assert.deepEqual(applyImportConfirmationCommand(input(blocked), commandFor(blockedEvaluation.confirmationRequests[0]!), CONFIRMED_AT), { ok: false, code: "workflow-runtime-invalid" });
});

test("revocation remains available while a mapping conflict stays blocked", () => {
  const draft = completeDraft({ entries: [...completeDraft().entries, column("price", 4)] });
  const value = evaluation(draft); assert.equal(value.readiness, "blocked");
  const selected = value.confirmationRequests[0]!;
  const confirmation = confirmationsFrom([selected]);
  const reviewed = reviewImportMappingConfirmations(input(draft, confirmation));
  assert.equal(reviewed.ok, true); if (!reviewed.ok) return;
  assert.equal(reviewed.value.evaluation.readiness, "blocked");
  const revoked = applyImportConfirmationCommand(input(draft, confirmation), commandFor(selected, "revoke"), null);
  assert.equal(revoked.ok, true);
  if (revoked.ok) { assert.equal(revoked.value.changed, true); assert.equal(revoked.value.review.evaluation.readiness, "blocked"); }
});

test("accepted unsupported format stays unresolved and row currency invents no request", () => {
  const unsupported = completeDraft({ time: { format: "unsupportedXXX", timezone: { kind: "from-source" }, dstFold: "require-per-value" } });
  const value = evaluation(unsupported); assert.equal(value.readiness, "semantically-unresolved");
  const format = value.confirmationRequests.find((item) => item.kind === "date-format")!;
  const accepted = applyImportConfirmationCommand(input(unsupported), commandFor(format), CONFIRMED_AT);
  assert.equal(accepted.ok, true); if (accepted.ok) assert.equal(accepted.value.review.evaluation.readiness, "semantically-unresolved");
  const rowCurrency = completeDraft({ currency: { source: "row", value: null, allowMixed: true }, entries: [...completeDraft().entries, constant("currency", "USD")] });
  assert.equal(evaluation(rowCurrency).confirmationRequests.some((item) => item.kind === "currency"), false);
});

test("successful command and review outputs are deeply detached", () => {
  type SuccessfulReview = Extract<ReturnType<typeof reviewImportMappingConfirmations>, { ok: true }>["value"];

  const assertDetachedReview = (
    firstResult: object,
    secondResult: object,
    firstReview: SuccessfulReview,
    secondReview: SuccessfulReview,
  ) => {
    assert.notEqual(firstResult, secondResult);
    assert.notEqual(firstReview, secondReview);
    assert.notEqual(firstReview.evaluation, secondReview.evaluation);
    const firstSpecification = firstReview.evaluation.specification;
    const secondSpecification = secondReview.evaluation.specification;
    assert.ok(firstSpecification);
    assert.ok(secondSpecification);
    assert.notEqual(firstSpecification, secondSpecification);
    assert.notEqual(firstSpecification.entries, secondSpecification.entries);
    assert.equal(firstSpecification.entries.length, secondSpecification.entries.length);
    for (let index = 0; index < firstSpecification.entries.length; index += 1) {
      const firstEntry = firstSpecification.entries[index]!;
      const secondEntry = secondSpecification.entries[index]!;
      assert.notEqual(firstEntry, secondEntry);
      assert.notEqual(firstEntry.input, secondEntry.input);
      assert.notEqual(firstEntry.transforms, secondEntry.transforms);
    }
    assert.notEqual(firstReview.evaluation.confirmationRequests, secondReview.evaluation.confirmationRequests);
    assert.equal(firstReview.evaluation.confirmationRequests.length, secondReview.evaluation.confirmationRequests.length);
    for (let index = 0; index < firstReview.evaluation.confirmationRequests.length; index += 1) {
      assert.notEqual(
        firstReview.evaluation.confirmationRequests[index],
        secondReview.evaluation.confirmationRequests[index],
      );
    }
    assert.notEqual(firstReview.confirmations, secondReview.confirmations);
    assert.equal(firstReview.confirmations.length, secondReview.confirmations.length);
    for (let index = 0; index < firstReview.confirmations.length; index += 1) {
      assert.notEqual(firstReview.confirmations[index], secondReview.confirmations[index]);
    }
  };

  const mutateFirstReview = (review: SuccessfulReview) => {
    const confirmation = review.confirmations[0];
    const request = review.evaluation.confirmationRequests[0];
    const specification = review.evaluation.specification;
    assert.ok(confirmation);
    assert.ok(request);
    assert.ok(specification);
    (confirmation as { confirmedAt: string }).confirmedAt = "2030-01-01T00:00:00Z";
    (request as { acceptedValue: string }).acceptedValue = "mutated-request";
    const entry = specification.entries[0];
    assert.ok(entry);
    (entry as { optional: boolean }).optional = !entry.optional;
    const columnEntry = specification.entries.find((candidate) => candidate.input.kind === "column");
    assert.ok(columnEntry);
    assert.equal(columnEntry.input.kind, "column");
    (columnEntry.input as { header: string }).header = "Mutated Header";
    (specification.entries as MappingEntry[]).pop();
    (review.confirmations as MappingConfirmation[]).pop();
  };

  {
    const current = evaluation();
    const callerInput = input(completeDraft(), confirmationsFrom(current.confirmationRequests));
    const inputSnapshot = structuredClone(callerInput);
    const first = reviewImportMappingConfirmations(callerInput);
    const second = reviewImportMappingConfirmations(callerInput);
    assert.equal(first.ok, true);
    assert.equal(second.ok, true);
    if (!first.ok || !second.ok) throw new Error("direct review detachment fixture failed");
    assert.deepEqual(first, second);
    assert.deepEqual(first.value.confirmations, inputSnapshot.confirmations);
    const secondSnapshot = structuredClone(second);
    assertDetachedReview(first, second, first.value, second.value);
    mutateFirstReview(first.value);
    assert.deepEqual(second, secondSnapshot);
    assert.deepEqual(callerInput, inputSnapshot);
  }

  {
    const current = evaluation();
    const existing = confirmationsFrom([current.confirmationRequests[0]!], "2026-10-02T12:00:00Z")[0]!;
    const selected = current.confirmationRequests[1]!;
    const callerInput = input(completeDraft(), [existing]);
    const command = commandFor(selected);
    const inputSnapshot = structuredClone(callerInput);
    const commandSnapshot = structuredClone(command);
    const first = applyImportConfirmationCommand(callerInput, command, CONFIRMED_AT);
    const second = applyImportConfirmationCommand(callerInput, command, CONFIRMED_AT);
    assert.equal(first.ok, true);
    assert.equal(second.ok, true);
    if (!first.ok || !second.ok) throw new Error("accept detachment fixture failed");
    assert.deepEqual(first, second);
    assert.equal(first.value.changed, true);
    assert.deepEqual(first.value.review.confirmations, [existing, { ...selected, confirmedAt: CONFIRMED_AT }]);
    const secondSnapshot = structuredClone(second);
    assert.notEqual(first.value, second.value);
    assertDetachedReview(first, second, first.value.review, second.value.review);
    mutateFirstReview(first.value.review);
    assert.deepEqual(second, secondSnapshot);
    assert.deepEqual(callerInput, inputSnapshot);
    assert.deepEqual(command, commandSnapshot);
  }

  {
    const current = evaluation();
    const selected = current.confirmationRequests[0]!;
    const originalTimestamp = "2026-10-02T12:00:00Z";
    const existing = confirmationsFrom([selected], originalTimestamp)[0]!;
    const callerInput = input(completeDraft(), [existing]);
    const command = commandFor(selected);
    const inputSnapshot = structuredClone(callerInput);
    const commandSnapshot = structuredClone(command);
    const first = applyImportConfirmationCommand(callerInput, command, "2020-01-01T00:00:00Z");
    const second = applyImportConfirmationCommand(callerInput, command, "2020-01-01T00:00:00Z");
    assert.equal(first.ok, true);
    assert.equal(second.ok, true);
    if (!first.ok || !second.ok) throw new Error("replay detachment fixture failed");
    assert.deepEqual(first, second);
    assert.equal(first.value.changed, false);
    assert.equal(first.value.review.confirmations[0]?.confirmedAt, originalTimestamp);
    assert.deepEqual(first.value.review.confirmations, [existing]);
    const secondSnapshot = structuredClone(second);
    assert.notEqual(first.value, second.value);
    assertDetachedReview(first, second, first.value.review, second.value.review);
    mutateFirstReview(first.value.review);
    assert.deepEqual(second, secondSnapshot);
    assert.deepEqual(callerInput, inputSnapshot);
    assert.deepEqual(command, commandSnapshot);
  }

  {
    const current = evaluation();
    const selected = current.confirmationRequests[0]!;
    const retained = current.confirmationRequests[1]!;
    const confirmations = confirmationsFrom([selected, retained]);
    const callerInput = input(completeDraft(), confirmations);
    const command = commandFor(selected, "revoke");
    const inputSnapshot = structuredClone(callerInput);
    const commandSnapshot = structuredClone(command);
    const first = applyImportConfirmationCommand(callerInput, command, null);
    const second = applyImportConfirmationCommand(callerInput, command, null);
    assert.equal(first.ok, true);
    assert.equal(second.ok, true);
    if (!first.ok || !second.ok) throw new Error("revoke detachment fixture failed");
    assert.deepEqual(first, second);
    assert.equal(first.value.changed, true);
    assert.deepEqual(first.value.review.confirmations, [confirmations[1]]);
    assert.equal(first.value.review.confirmations.some((item) => item.confirmationRef === selected.confirmationRef), false);
    assert.equal(first.value.review.confirmations[0]?.confirmationRef, retained.confirmationRef);
    const secondSnapshot = structuredClone(second);
    assert.notEqual(first.value, second.value);
    assertDetachedReview(first, second, first.value.review, second.value.review);
    mutateFirstReview(first.value.review);
    assert.deepEqual(second, secondSnapshot);
    assert.deepEqual(callerInput, inputSnapshot);
    assert.deepEqual(command, commandSnapshot);
  }
});

test("result shapes bounds exports and semantic evidence remain exact", () => {
  assert.deepEqual(Object.keys(confirmationModule).sort(), ["applyImportConfirmationCommand", "decodeImportConfirmationCommand", "reviewImportMappingConfirmations"]);
  const draft = completeDraft({
    entries: [...completeDraft().entries,
      constant("financial.commission", "0"),
      { target: "financial.executionFee", input: { kind: "unavailable", state: "unknown", reason: "not reported" }, transforms: [], optional: true },
      column("external.executionId", 5)],
    financialSemantics: [
      { target: "financial.commission", scope: "execution", basis: "source-reported", authority: "authoritative", completeness: "complete" },
      { target: "financial.executionFee", scope: "execution", basis: "source-reported", authority: "advisory", completeness: "unknown" },
    ],
    externalIdentifiers: { execution: { issuer: "broker", scope: "account" }, order: null, "provider-account": null },
  });
  const value = evaluation(draft);
  assert.equal(value.specification?.currency.fx, "none");
  assert.deepEqual(value.specification?.entries.slice(-3).map((entry) => entry.input.kind), ["constant", "unavailable", "column"]);
  assert.deepEqual(value.specification?.externalIdentifiers?.execution, { issuer: "broker", scope: "account", confirmationRef: "draft:external-execution" });
  const review = reviewImportMappingConfirmations(input(draft));
  assert.equal(review.ok, true);
  if (review.ok) {
    assert.deepEqual(Object.keys(review.value), ["version", "evaluation", "confirmations"]);
    assert.ok(new TextEncoder().encode(JSON.stringify(review.value)).byteLength <= PHASE_3_WORKFLOW_LIMITS.jobReviewBytes);
  }
  const request = value.confirmationRequests[0]!;
  const outcome = applyImportConfirmationCommand(input(draft), commandFor(request), CONFIRMED_AT);
  assert.equal(outcome.ok, true);
  if (outcome.ok) {
    assert.deepEqual(Object.keys(outcome.value), ["version", "changed", "review"]);
    assert.ok(new TextEncoder().encode(JSON.stringify(outcome.value)).byteLength <= PHASE_3_WORKFLOW_LIMITS.jobReviewBytes);
  }
});
