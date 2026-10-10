import assert from "node:assert/strict";
import { it } from "node:test";

import { importHarness } from "./helpers/import-firestore.ts";
import { PHASE_2_RUNTIME_LIMITS } from "../lib/trading/import/contract-runtime.ts";
import { createEmptyImportMappingDraft, type ImportMappingDraft } from "../lib/trading/import/mapping-draft.ts";
import * as reviewContractModule from "../lib/trading/import/session-review-contract.ts";
import { decodeApplyImportSessionReviewRequest } from "../lib/trading/import/session-review-contract.ts";
import { applyImportMappingReviewCommand, createImportMappingReviewState, reviewImportMappingReviewState } from "../lib/trading/import/mapping-review-state.ts";
import type { ImportMappingConfirmationRequest, ImportMappingDraftEdit } from "../lib/trading/import/mapping-workflow.ts";
import type { MappingEntry } from "../lib/trading/import/mapping-spec.ts";
import { parseRetainedImportSource, shardRetainedImportSource } from "../lib/trading/import/retained-source.ts";
import type { ImportSessionResult } from "../lib/trading/import/session-contract.ts";
import { PHASE_3_WORKFLOW_LIMITS as L, type ImportSessionRecord } from "../lib/trading/import/workflow-contract.ts";

type Harness = ReturnType<typeof importHarness>;
const uid = "owner", accountId = "account";
const requestId = (n: number) => `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const root = (id: string) => `users/${uid}/importSessions/${id}`;
const draftPath = (id: string) => `${root(id)}/state/draft`;
const ref = (session: ImportSessionRecord) => ({ accountId: session.accountId, sessionId: session.sessionId });

function value<T>(result: ImportSessionResult<T>): T {
  if (!result.ok) assert.fail(JSON.stringify(result));
  return result.value;
}
function ok<T>(result: { ok: true; value: T } | { ok: false }): T {
  assert.equal(result.ok, true);
  if (!result.ok) throw new Error("expected success");
  return result.value;
}
function code(result: { ok: boolean; code?: string; currentRevision?: number }, expected: string, revision?: number) {
  assert.deepEqual(
    result,
    revision === undefined
      ? { ok: false, code: expected }
      : { ok: false, code: expected, currentRevision: revision },
  );
}
function sourceBundle(text = "Timestamp,Symbol,Action,Quantity,Price,Execution ID\n2026-01-02 03:04:05-07:00,AAPL,Buy,2,100.25,exec-1") {
  return value(shardRetainedImportSource(value(parseRetainedImportSource({ text, filename: "trades.csv", delimiter: "," }))));
}
function harness() { const h = importHarness(); h.seed(); return h; }
async function accepted(h: Harness, n = 1) {
  const session = value(await h.sessions.beginImportSession(uid, { accountId, requestId: requestId(n) }));
  return value(await h.sessions.acceptImportSessionSource(uid, ref(session), sourceBundle()));
}
function column(target: MappingEntry["target"], ordinal: number): MappingEntry {
  const headers = ["Timestamp", "Symbol", "Action", "Quantity", "Price", "Execution ID"];
  return { target, input: { kind: "column", ordinal, header: headers[ordinal]! }, transforms: [], optional: false };
}
function constant(target: MappingEntry["target"], text: string): MappingEntry {
  return { target, input: { kind: "constant", value: text, confirmationRef: "caller-ignored" }, transforms: [], optional: false };
}
function completeDraft(overrides: Partial<ImportMappingDraft> = {}): ImportMappingDraft {
  return {
    ...createEmptyImportMappingDraft(),
    entries: [column("timestamp", 0), constant("instrument.market", "stocks"), column("instrument.symbol", 1), column("action", 2), column("quantity", 3), constant("quantityUnit", "shares"), column("price", 4)],
    action: { mappings: [{ sourceValue: "Buy", side: "buy", positionEffect: "unspecified" }], quantitySign: "unsigned" },
    time: { format: "yyyy-MM-dd HH:mm:ssXXX", timezone: { kind: "from-source" }, dstFold: "require-per-value" },
    currency: { source: "file", value: "USD", allowMixed: false },
    feeSemantics: { sign: "cost-positive", includes: "commission" },
    workflowContext: { version: 1, rowGranularity: "execution", sourcePrecision: { pricesAreExact: true, priceScale: 0 }, reportedPnlSplit: "unavailable" },
    ...overrides,
  };
}
function installDraft(h: Harness, session: ImportSessionRecord, draft = completeDraft(), revision = 1) {
  const path = draftPath(session.sessionId); const old = h.store.get(path)!;
  h.put(path, { ...old, draftRevision: revision, draft, confirmations: [] });
  h.put(root(session.sessionId), { ...h.store.get(root(session.sessionId))!, draftRevision: revision });
}
function editRequest(session: ImportSessionRecord, edit: ImportMappingDraftEdit, expectedRevision = session.draftRevision) {
  return { accountId, sessionId: session.sessionId, command: { version: 1 as const, kind: "edit" as const, expectedRevision, edit } };
}
function acceptRequest(session: ImportSessionRecord, request: ImportMappingConfirmationRequest, expectedRevision: number) {
  return { accountId, sessionId: session.sessionId, command: { version: 1 as const, kind: "confirmation" as const, expectedRevision, command: { version: 1 as const, kind: "accept" as const, confirmationRef: request.confirmationRef, schemaFingerprint: request.schemaFingerprint, mappingDigest: request.mappingDigest, mappingRevision: request.mappingRevision } } };
}
function revokeRequest(session: ImportSessionRecord, request: ImportMappingConfirmationRequest, expectedRevision: number) {
  return { accountId, sessionId: session.sessionId, command: { version: 1 as const, kind: "confirmation" as const, expectedRevision, command: { version: 1 as const, kind: "revoke" as const, confirmationRef: request.confirmationRef, schemaFingerprint: request.schemaFingerprint, mappingDigest: request.mappingDigest, mappingRevision: request.mappingRevision } } };
}
async function complete(h: Harness, n = 1) {
  const session = await accepted(h, n); installDraft(h, session);
  const view = ok(await h.sessions.readImportSessionReview(uid, ref(session)));
  return { session: view.session, view };
}
function storeSnapshot(h: Harness) { return structuredClone([...h.store.entries()]); }

it("1 public surface is exact", () => {
  assert.deepEqual(Object.keys(reviewContractModule), ["decodeApplyImportSessionReviewRequest"]);
  const keys = Object.keys(harness().sessions).sort();
  assert.deepEqual(keys, ["HandoffRefusal", "linkedHandoffEvidence", "readLinkedJobWorkerContext", "acceptImportSessionSource", "applyImportSessionReview", "beginImportSession", "listImportSessions", "readImportSession", "readImportSessionReview", "removeImportSession", "buildImportSessionPreview", "readImportSessionPreview", "readImportSessionPreviewPage", "returnImportSessionToReview", "approveImportSessionPreview", "readImportSessionHandoff"].sort());
});

it("2 valid edit and confirmation requests decode detached from ordinary and null prototypes", async () => {
  const h = harness(); const { session, view } = await complete(h); const edit = editRequest(session, { version: 1, kind: "set-currency", value: { source: "file", value: "CAD", allowMixed: false } }, 1);
  const editInput = structuredClone(edit); const first = ok(decodeApplyImportSessionReviewRequest(edit)); const second = ok(decodeApplyImportSessionReviewRequest(edit)); const secondEdit = structuredClone(second);
  assert.deepEqual(first, second); assert.notEqual(first, second); assert.notEqual(first.command, second.command);
  if (first.command.kind !== "edit" || second.command.kind !== "edit" || first.command.edit.kind !== "set-currency") assert.fail("edit fixture");
  assert.notEqual(first.command.edit, second.command.edit); first.command.edit.value!.value = "EUR";
  assert.deepEqual(second, secondEdit); assert.deepEqual(edit, editInput);
  const confirmation = acceptRequest(session, view.report.review.evaluation.confirmationRequests[0]!, 1);
  const rootless = Object.assign(Object.create(null), confirmation); const confirmationInput = structuredClone(confirmation);
  const firstConfirmation = ok(decodeApplyImportSessionReviewRequest(rootless)); const secondConfirmation = ok(decodeApplyImportSessionReviewRequest(rootless)); const secondConfirmationSnapshot = structuredClone(secondConfirmation);
  assert.notEqual(firstConfirmation, secondConfirmation); assert.notEqual(firstConfirmation.command, secondConfirmation.command);
  if (firstConfirmation.command.kind !== "confirmation" || secondConfirmation.command.kind !== "confirmation") assert.fail("confirmation fixture");
  assert.notEqual(firstConfirmation.command.command, secondConfirmation.command.command); firstConfirmation.command.command.confirmationRef = "mutated";
  assert.deepEqual(secondConfirmation, secondConfirmationSnapshot); assert.deepEqual(confirmation, confirmationInput);
});

it("3 missing and extra authority fields are invalid", () => {
  const base = { accountId, sessionId: "a".repeat(64), command: { version: 1, kind: "edit", expectedRevision: 1, edit: { version: 1, kind: "set-currency", value: null } } };
  for (const key of Object.keys(base)) { const item = { ...base }; delete item[key as keyof typeof item]; code(decodeApplyImportSessionReviewRequest(item), "session-request-invalid"); }
  for (const key of ["uid", "ownerUid", "timestamp", "source", "origin", "provider"]) code(decodeApplyImportSessionReviewRequest({ ...base, [key]: "x" }), "session-request-invalid");
});

it("4 hostile graphs are rejected without getter invocation", () => {
  const base = editRequest({ sessionId: "a".repeat(64), draftRevision: 1 } as ImportSessionRecord, { version: 1, kind: "set-currency", value: null }, 1); let calls = 0;
  const getter = { ...base }; Object.defineProperty(getter, "command", { enumerable: true, get() { calls++; throw Error("no"); } });
  const cycle: Record<string, unknown> = { ...base }; cycle.x = cycle;
  const hidden = { ...base }; Object.defineProperty(hidden, "x", { value: true });
  const exotic = Object.assign(Object.create({ inherited: true }), base);
  for (const bad of [getter, cycle, hidden, exotic, new Map(), new Set(), [1, , 2], { ...base, x: Symbol() }, { ...base, x: () => 1 }, { ...base, x: 1n }]) assert.equal(decodeApplyImportSessionReviewRequest(bad).ok, false);
  assert.equal(calls, 0);
});

it("5 invalid identifiers fail before database access", async () => {
  const h = harness(); const command = { version: 1, kind: "edit", expectedRevision: 1, edit: { version: 1, kind: "set-currency", value: null } };
  for (const item of [{ accountId: "a/b", sessionId: "a".repeat(64), command }, { accountId, sessionId: "x", command }]) {
    const before = storeSnapshot(h), writes = h.writes.length;
    code(await h.sessions.applyImportSessionReview(uid, item), "session-request-invalid");
    assert.deepEqual(storeSnapshot(h), before); assert.equal(h.writes.length, writes);
  }
  assert.equal(h.reads.length, 0);
});

it("6 nested command failures propagate unchanged", () => {
  const base = { accountId, sessionId: "a".repeat(64) };
  code(decodeApplyImportSessionReviewRequest({ ...base, command: { version: 2, kind: "edit", expectedRevision: 1, edit: { version: 1, kind: "set-currency", value: null } } }), "workflow-version-unsupported");
  code(decodeApplyImportSessionReviewRequest({ ...base, command: { version: 1, kind: "edit", expectedRevision: 0, edit: { version: 1, kind: "set-currency", value: null } } }), "workflow-runtime-invalid");
  code(decodeApplyImportSessionReviewRequest({ ...base, command: { version: 1, kind: "edit", expectedRevision: 1, edit: { version: 1, kind: "set-currency", value: { source: "invented" } } } }), "workflow-runtime-invalid");
  code(decodeApplyImportSessionReviewRequest({ ...base, command: { version: 1, kind: "confirmation", expectedRevision: 1, command: { version: 1, kind: "accept" } } }), "workflow-runtime-invalid");
});

it("7 request UTF-8 resources fail before database access", async () => {
  const h = harness(); const text = "é".repeat(300_001); const request = { accountId, sessionId: "a".repeat(64), command: { version: 1, kind: "edit", expectedRevision: 1, edit: { version: 1, kind: "set-entry", entry: constant("instrument.market", text) } } };
  assert.equal(text.length, 300_001); assert.equal(new TextEncoder().encode(text).byteLength, 600_002); assert.ok(new TextEncoder().encode(JSON.stringify(request.command)).byteLength > L.draftDocumentBytes);
  code(await h.sessions.applyImportSessionReview(uid, request), "workflow-resource-limit"); assert.equal(h.reads.length, 0);
});

it("8 initial durable review equals direct Slice 7 creation", async () => {
  const h = harness(); const session = await accepted(h); const persisted = ok(await h.sessions.readImportSessionReview(uid, ref(session)));
  const loaded = value(await h.sessions.readImportSession(uid, ref(session))); const direct = ok(createImportMappingReviewState(loaded.source));
  assert.deepEqual(persisted.report, direct); assert.equal(persisted.report.state.draftRevision, 1);
});

it("9 review reopen needs identifiers only and performs no writes", async () => {
  const h = harness(); const session = await accepted(h); const count = h.writes.length;
  assert.deepEqual(ok(await h.sessions.readImportSessionReview(uid, ref(session))), ok(await h.sessions.readImportSessionReview(uid, ref(session)))); assert.equal(h.writes.length, count);
});

it("10 all ten edit kinds match direct Slice 7 and reopen", async () => {
  const edits: ImportMappingDraftEdit[] = [
    { version: 1, kind: "set-entry", entry: { ...column("price", 4), optional: true } }, { version: 1, kind: "remove-entry", target: "price" },
    { version: 1, kind: "set-ignored-columns", ordinals: [5] }, { version: 1, kind: "set-action", value: { mappings: [], quantitySign: "unsigned" } },
    { version: 1, kind: "set-time", value: { format: "yyyy", timezone: { kind: "from-source" }, dstFold: "require-per-value" } },
    { version: 1, kind: "set-currency", value: { source: "file", value: "CAD", allowMixed: false } },
    { version: 1, kind: "set-fee-semantics", value: { sign: "cost-negative", includes: "commission" } },
    { version: 1, kind: "set-external-identifier", identifier: "execution", value: { issuer: "broker", scope: null } },
    { version: 1, kind: "set-financial-semantics", value: [{ target: "financial.commission", scope: "execution", basis: "source-reported", authority: "authoritative", completeness: "complete" }] },
    { version: 1, kind: "set-workflow-context", value: { version: 1, rowGranularity: "execution", sourcePrecision: { pricesAreExact: true, priceScale: 2 }, reportedPnlSplit: "unavailable" } },
  ];
  for (const [index, edit] of edits.entries()) {
    const h = harness(); const fixture = await complete(h, index + 1); const loaded = value(await h.sessions.readImportSession(uid, ref(fixture.session)));
    const direct = ok(applyImportMappingReviewCommand({ version: 1, source: loaded.source, state: fixture.view.report.state }, editRequest(fixture.session, edit, 1).command, null));
    const applied = ok(await h.sessions.applyImportSessionReview(uid, editRequest(fixture.session, edit, 1)));
    assert.equal(applied.changed, true); assert.equal(applied.session.draftRevision, 2); assert.deepEqual(applied.report, direct.report); assert.deepEqual(ok(await h.sessions.readImportSessionReview(uid, ref(fixture.session))).report, direct.report);
  }
});

it("11 no-op edits preserve store revision timestamps and write count", async () => {
  const h = harness(); const session = await accepted(h); const before = storeSnapshot(h), writes = h.writes.length;
  const result = ok(await h.sessions.applyImportSessionReview(uid, editRequest(session, { version: 1, kind: "set-currency", value: null }, 1)));
  assert.equal(result.changed, false); assert.deepEqual(storeSnapshot(h), before); assert.equal(h.writes.length, writes);
});

it("12 object key order equality is a no-op", async () => {
  const h = harness(); const session = await accepted(h); const first = ok(await h.sessions.applyImportSessionReview(uid, editRequest(session, { version: 1, kind: "set-action", value: { mappings: [{ sourceValue: "Buy", side: "buy", positionEffect: "open" }], quantitySign: "unsigned" } }, 1)));
  const before = storeSnapshot(h), writes = h.writes.length;
  const valueReordered = { quantitySign: "unsigned" as const, mappings: [{ positionEffect: "open" as const, side: "buy" as const, sourceValue: "Buy" }] };
  const second = ok(await h.sessions.applyImportSessionReview(uid, editRequest(first.session, { version: 1, kind: "set-action", value: valueReordered }, 2)));
  assert.equal(second.changed, false); assert.deepEqual(storeSnapshot(h), before); assert.equal(h.writes.length, writes);
});

it("13 meaningful array order changes persist", async () => {
  const h = harness(); const session = await accepted(h); const a = ok(await h.sessions.applyImportSessionReview(uid, editRequest(session, { version: 1, kind: "set-ignored-columns", ordinals: [1, 2] }, 1)));
  const b = ok(await h.sessions.applyImportSessionReview(uid, editRequest(a.session, { version: 1, kind: "set-ignored-columns", ordinals: [2, 1] }, 2)));
  assert.equal(b.changed, true); assert.equal(b.session.draftRevision, 3);
});

it("14 changed edits clear confirmations in request order", async () => {
  const h = harness(); const { session, view } = await complete(h); const requests = view.report.review.evaluation.confirmationRequests.slice(0, 2); let current = session;
  for (const request of requests) current = ok(await h.sessions.applyImportSessionReview(uid, acceptRequest(current, request, current.draftRevision))).session;
  const changed = ok(await h.sessions.applyImportSessionReview(uid, editRequest(current, { version: 1, kind: "set-currency", value: { source: "file", value: "CAD", allowMixed: false } }, current.draftRevision)));
  assert.deepEqual(changed.invalidatedConfirmationRefs, requests.map((item) => item.confirmationRef)); assert.deepEqual(changed.report.state.confirmations, []);
  assert.deepEqual(ok(await h.sessions.readImportSessionReview(uid, ref(session))).report, changed.report);
});

it("15 first accepted confirmation stores server time and increments revision", async () => {
  const h = harness(); const { session, view } = await complete(h); const now = "2099-10-04T12:00:00.000Z", NativeDate = Date;
  class FixedDate extends NativeDate { constructor(...args: [] | [string]) { super(args.length ? args[0]! : now); } }
  globalThis.Date = FixedDate as DateConstructor;
  try {
    const result = ok(await h.sessions.applyImportSessionReview(uid, acceptRequest(session, view.report.review.evaluation.confirmationRequests[0]!, 1)));
    assert.equal(result.session.draftRevision, 2); assert.equal(result.report.state.confirmations[0]!.confirmedAt, now);
    assert.equal(h.store.get(draftPath(session.sessionId))!.updatedAt, now); assert.equal((h.store.get(draftPath(session.sessionId))!.confirmations as Array<{ confirmedAt: string }>)[0]!.confirmedAt, now);
    assert.deepEqual(ok(await h.sessions.readImportSessionReview(uid, ref(session))).report, result.report);
  } finally { globalThis.Date = NativeDate; }
});

it("16 second confirmation preserves the first timestamp", async () => {
  const h = harness(); const { session, view } = await complete(h); const requests = view.report.review.evaluation.confirmationRequests;
  const first = ok(await h.sessions.applyImportSessionReview(uid, acceptRequest(session, requests[0]!, 1))); const firstTime = first.report.state.confirmations[0]!.confirmedAt;
  const second = ok(await h.sessions.applyImportSessionReview(uid, acceptRequest(first.session, requests[1]!, 2)));
  assert.equal(second.report.state.confirmations[0]!.confirmedAt, firstTime); assert.equal(second.report.state.confirmations.length, 2);
  const persisted = h.store.get(draftPath(session.sessionId))!.confirmations as Array<{ confirmedAt: string }>;
  assert.equal(persisted[0]!.confirmedAt, firstTime); assert.deepEqual(ok(await h.sessions.readImportSessionReview(uid, ref(session))).report, second.report);
});

it("17 current confirmation replay is an unchanged no-op", async () => {
  const h = harness(); const { session, view } = await complete(h); const request = view.report.review.evaluation.confirmationRequests[0]!;
  const first = ok(await h.sessions.applyImportSessionReview(uid, acceptRequest(session, request, 1))); const before = storeSnapshot(h), writes = h.writes.length;
  const replay = ok(await h.sessions.applyImportSessionReview(uid, acceptRequest(first.session, request, 2)));
  assert.equal(replay.changed, false); assert.deepEqual(storeSnapshot(h), before); assert.equal(h.writes.length, writes);
});

it("18 revoke removes one confirmation and preserves another", async () => {
  const h = harness(); const { session, view } = await complete(h); const [a, b] = view.report.review.evaluation.confirmationRequests;
  const first = ok(await h.sessions.applyImportSessionReview(uid, acceptRequest(session, a!, 1))); const second = ok(await h.sessions.applyImportSessionReview(uid, acceptRequest(first.session, b!, 2)));
  const revoked = ok(await h.sessions.applyImportSessionReview(uid, revokeRequest(second.session, a!, 3)));
  assert.deepEqual(revoked.report.state.confirmations.map((item) => item.confirmationRef), [b!.confirmationRef]); assert.equal(revoked.session.draftRevision, 4);
  assert.deepEqual(ok(await h.sessions.readImportSessionReview(uid, ref(session))).report, revoked.report);
});

it("19 stale edits and confirmations return exact current revision without writes", async () => {
  const h = harness(); const { session, view } = await complete(h); const changed = ok(await h.sessions.applyImportSessionReview(uid, editRequest(session, { version: 1, kind: "set-currency", value: { source: "file", value: "CAD", allowMixed: false } }, 1))); let before = storeSnapshot(h), writes = h.writes.length;
  code(await h.sessions.applyImportSessionReview(uid, editRequest(session, { version: 1, kind: "set-currency", value: null }, 1)), "stale-revision", 2);
  assert.deepEqual(storeSnapshot(h), before); assert.equal(h.writes.length, writes);
  before = storeSnapshot(h); writes = h.writes.length;
  code(await h.sessions.applyImportSessionReview(uid, acceptRequest(session, view.report.review.evaluation.confirmationRequests[0]!, 1)), "stale-revision", 2);
  assert.deepEqual(storeSnapshot(h), before); assert.equal(h.writes.length, writes); assert.equal(changed.session.draftRevision, 2);
});

it("20 mismatched and unrequested confirmations fail without writes", async () => {
  const h = harness(); const { session, view } = await complete(h); const request = view.report.review.evaluation.confirmationRequests[0]!; const writes = h.writes.length, before = storeSnapshot(h);
  const stale = [{ ...request, schemaFingerprint: "0".repeat(64) }, { ...request, mappingDigest: "0".repeat(64) }, { ...request, mappingRevision: request.mappingRevision + 1 }];
  for (const bad of stale) code(await h.sessions.applyImportSessionReview(uid, acceptRequest(session, bad, 1)), "workflow-runtime-invalid");
  const semantic = acceptRequest(session, request, 1) as unknown as { accountId: string; sessionId: string; command: { command: Record<string, unknown> } };
  semantic.command.command.acceptedValue = `${request.acceptedValue}-changed`;
  code(await h.sessions.applyImportSessionReview(uid, semantic), "workflow-runtime-invalid");
  code(await h.sessions.applyImportSessionReview(uid, acceptRequest(session, { ...request, confirmationRef: "missing" }, 1)), "workflow-runtime-invalid");
  assert.equal(h.writes.length, writes); assert.deepEqual(storeSnapshot(h), before);
});

it("21 maximum revision rejects real changes but permits no-ops", async () => {
  const h = harness(); const session = await accepted(h); installDraft(h, session, createEmptyImportMappingDraft(), Number.MAX_SAFE_INTEGER); const current = { ...session, draftRevision: Number.MAX_SAFE_INTEGER };
  const failureBefore = storeSnapshot(h), failureWrites = h.writes.length;
  code(await h.sessions.applyImportSessionReview(uid, editRequest(current, { version: 1, kind: "set-currency", value: { source: "file", value: "USD", allowMixed: false } }, Number.MAX_SAFE_INTEGER)), "workflow-resource-limit");
  assert.deepEqual(storeSnapshot(h), failureBefore); assert.equal(h.writes.length, failureWrites);
  const noOpBefore = storeSnapshot(h), noOpWrites = h.writes.length;
  assert.equal(ok(await h.sessions.applyImportSessionReview(uid, editRequest(current, { version: 1, kind: "set-currency", value: null }, Number.MAX_SAFE_INTEGER))).changed, false);
  assert.deepEqual(storeSnapshot(h), noOpBefore); assert.equal(h.writes.length, noOpWrites);
});

it("22 backward clock rejects real mutations without changes", async () => {
  const h = harness(); const session = await accepted(h); const before = storeSnapshot(h), writes = h.writes.length, NativeDate = Date; const old = new Date(Date.parse(session.updatedAt) - 1).toISOString();
  class FixedDate extends NativeDate { constructor(...args: [] | [string]) { super(args.length ? args[0]! : old); } } globalThis.Date = FixedDate as DateConstructor;
  try { code(await h.sessions.applyImportSessionReview(uid, editRequest(session, { version: 1, kind: "set-currency", value: { source: "file", value: "USD", allowMixed: false } }, 1)), "session-record-invalid"); } finally { globalThis.Date = NativeDate; }
  assert.deepEqual(storeSnapshot(h), before); assert.equal(h.writes.length, writes);
});

it("23 equal and later clocks update both documents and preserve creation", async () => {
  for (const offset of [0, 1000]) { const h = harness(); const session = await accepted(h, offset + 1); const now = new Date(Date.parse(session.updatedAt) + offset).toISOString(), NativeDate = Date;
    class FixedDate extends NativeDate { constructor(...args: [] | [string]) { super(args.length ? args[0]! : now); } } globalThis.Date = FixedDate as DateConstructor;
    try { const result = ok(await h.sessions.applyImportSessionReview(uid, editRequest(session, { version: 1, kind: "set-currency", value: { source: "file", value: "USD", allowMixed: false } }, 1))); assert.equal(result.session.createdAt, session.createdAt); assert.equal(result.session.updatedAt, now); assert.equal(h.store.get(draftPath(session.sessionId))!.updatedAt, now); } finally { globalThis.Date = NativeDate; }
  }
});

it("24 backward clock permits no-op edit and accept replay", async () => {
  const h = harness(); const { session, view } = await complete(h); const request = view.report.review.evaluation.confirmationRequests[0]!; const first = ok(await h.sessions.applyImportSessionReview(uid, acceptRequest(session, request, 1))); const before = storeSnapshot(h), NativeDate = Date;
  const writes = h.writes.length, sessionTime = first.session.updatedAt, draftTime = h.store.get(draftPath(session.sessionId))!.updatedAt;
  class FixedDate extends NativeDate { constructor(...args: [] | [string]) { super(args.length ? args[0]! : "2000-01-01T00:00:00.000Z"); } } globalThis.Date = FixedDate as DateConstructor;
  try {
    assert.equal(ok(await h.sessions.applyImportSessionReview(uid, editRequest(first.session, { version: 1, kind: "set-currency", value: { source: "file", value: "USD", allowMixed: false } }, 2))).changed, false);
    assert.equal(ok(await h.sessions.applyImportSessionReview(uid, acceptRequest(first.session, request, 2))).changed, false);
  } finally { globalThis.Date = NativeDate; }
  assert.deepEqual(storeSnapshot(h), before); assert.equal(h.writes.length, writes); assert.equal(h.store.get(root(session.sessionId))!.updatedAt, sessionTime); assert.equal(h.store.get(draftPath(session.sessionId))!.updatedAt, draftTime);
});

it("25 transaction retries reuse the one captured timestamp", async () => {
  const h = harness(); const session = await accepted(h); const times: string[] = [], NativeDate = Date; let n = 0;
  class CountingDate extends NativeDate { constructor(...args: [] | [string]) { const text = args.length ? args[0]! : `2099-10-04T12:00:0${n++}.000Z`; super(text); if (!args.length) times.push(text); } } globalThis.Date = CountingDate as DateConstructor;
  h.beforeCommit(() => h.put(`users/${uid}/accounts/${accountId}`, { ...h.store.get(`users/${uid}/accounts/${accountId}`)! }));
  try { const result = ok(await h.sessions.applyImportSessionReview(uid, editRequest(session, { version: 1, kind: "set-currency", value: { source: "file", value: "USD", allowMixed: false } }, 1))); assert.equal(result.session.updatedAt, times[0]); assert.equal(times.length, 1); } finally { globalThis.Date = NativeDate; }
});

it("26 concurrent same-revision changes yield one commit and one stale result", async () => {
  const h = harness(); const session = await accepted(h); const results = await Promise.all(["USD", "CAD"].map((currency) => h.sessions.applyImportSessionReview(uid, editRequest(session, { version: 1, kind: "set-currency", value: { source: "file", value: currency, allowMixed: false } }, 1))));
  assert.equal(results.filter((item) => item.ok).length, 1); const failed = results.find((item) => !item.ok)!; code(failed, "stale-revision", 2); assert.ok(h.conflicts() > 0);
});

it("27 injected precommit failure is atomic and safe", async () => {
  const h = harness(); const session = await accepted(h); const before = storeSnapshot(h), writes = h.writes.length; h.failure(() => { throw Error("secret"); });
  code(await h.sessions.applyImportSessionReview(uid, editRequest(session, { version: 1, kind: "set-currency", value: { source: "file", value: "USD", allowMixed: false } }, 1)), "session-storage-unavailable"); assert.deepEqual(storeSnapshot(h), before); assert.equal(h.writes.length, writes);
});

it("28 wrong uid account and stored owner fail without writes", async () => {
  const h = harness(); const session = await accepted(h), request = editRequest(session, { version: 1, kind: "set-currency", value: null }, 1); h.seed("other"); h.seed(uid, "second");
  let before = storeSnapshot(h), writes = h.writes.length;
  code(await h.sessions.applyImportSessionReview("other", request), "session-not-found"); assert.deepEqual(storeSnapshot(h), before); assert.equal(h.writes.length, writes);
  before = storeSnapshot(h); writes = h.writes.length;
  code(await h.sessions.applyImportSessionReview(uid, { ...request, accountId: "second" }), "session-not-found"); assert.deepEqual(storeSnapshot(h), before); assert.equal(h.writes.length, writes);
  h.put(root(session.sessionId), { ...h.store.get(root(session.sessionId))!, ownerUid: "other" }); before = storeSnapshot(h); writes = h.writes.length;
  code(await h.sessions.applyImportSessionReview(uid, request), "session-record-invalid"); assert.deepEqual(storeSnapshot(h), before); assert.equal(h.writes.length, writes);
});

it("29 missing account fails while archived accounts remain readable but immutable", async () => {
  const h = harness(); const session = await accepted(h), accountPath = `users/${uid}/accounts/${accountId}`; h.put(accountPath, { ...h.store.get(accountPath)!, status: "archived" });
  ok(await h.sessions.readImportSessionReview(uid, ref(session))); let before = storeSnapshot(h), writes = h.writes.length;
  code(await h.sessions.applyImportSessionReview(uid, editRequest(session, { version: 1, kind: "set-currency", value: null }, 1)), "account-inactive"); assert.deepEqual(storeSnapshot(h), before); assert.equal(h.writes.length, writes);
  h.put(accountPath, undefined); before = storeSnapshot(h); writes = h.writes.length;
  code(await h.sessions.readImportSessionReview(uid, ref(session)), "account-not-found"); assert.deepEqual(storeSnapshot(h), before); assert.equal(h.writes.length, writes);
});

it("30 archive during transaction retry refuses the mutation", async () => {
  const h = harness(); const session = await accepted(h), accountPath = `users/${uid}/accounts/${accountId}`; const sessionBefore = structuredClone(h.store.get(root(session.sessionId))), draftBefore = structuredClone(h.store.get(draftPath(session.sessionId))), writes = h.writes.length;
  h.beforeCommit(() => h.put(accountPath, { ...h.store.get(accountPath)!, status: "archived" }));
  code(await h.sessions.applyImportSessionReview(uid, editRequest(session, { version: 1, kind: "set-currency", value: { source: "file", value: "USD", allowMixed: false } }, 1)), "account-inactive");
  assert.equal(h.store.get(accountPath)!.status, "archived"); assert.deepEqual(h.store.get(root(session.sessionId)), sessionBefore); assert.deepEqual(h.store.get(draftPath(session.sessionId)), draftBefore); assert.equal(h.writes.length, writes);
});

it("31 awaiting and future states conflict while missing sessions stay not found", async () => {
  const h = harness(); const awaiting = value(await h.sessions.beginImportSession(uid, { accountId, requestId: requestId(1) })); let before = storeSnapshot(h), writes = h.writes.length;
  code(await h.sessions.readImportSessionReview(uid, ref(awaiting)), "session-state-conflict"); assert.deepEqual(storeSnapshot(h), before); assert.equal(h.writes.length, writes);
  before = storeSnapshot(h); writes = h.writes.length;
  code(await h.sessions.readImportSessionReview(uid, { accountId, sessionId: "f".repeat(64) }), "session-not-found"); assert.deepEqual(storeSnapshot(h), before); assert.equal(h.writes.length, writes);
  const session = await accepted(h, 2); h.put(root(session.sessionId), { ...h.store.get(root(session.sessionId))!, state: "preview-ready", previewDigest: "a".repeat(64) }); before = storeSnapshot(h); writes = h.writes.length;
  code(await h.sessions.readImportSessionReview(uid, ref(session)), "session-state-conflict"); assert.deepEqual(storeSnapshot(h), before); assert.equal(h.writes.length, writes);
});

it("32 malformed persisted draft metadata fails closed", async () => {
  const fields: Record<string, unknown>[] = [{ extra: true }, { ownerUid: "other" }, { version: 2 }, { draftRevision: 2 }, { updatedAt: "bad" }];
  for (const [index, fieldsValue] of fields.entries()) {
    const h = harness(); const session = await accepted(h, index + 1); h.put(draftPath(session.sessionId), { ...h.store.get(draftPath(session.sessionId))!, ...fieldsValue }); const before = storeSnapshot(h), writes = h.writes.length;
    code(await h.sessions.readImportSessionReview(uid, ref(session)), fieldsValue.version === 2 ? "session-version-unsupported" : "session-record-invalid"); assert.deepEqual(storeSnapshot(h), before); assert.equal(h.writes.length, writes);
  }
});

it("33 malformed persisted confirmations are rejected without repair", async () => {
  const h = harness(); const { session, view } = await complete(h); const request = view.report.review.evaluation.confirmationRequests[0]!; const acceptedOne = ok(await h.sessions.applyImportSessionReview(uid, acceptRequest(session, request, 1))); const path = draftPath(session.sessionId), saved = structuredClone(h.store.get(path)!);
  const confirmation = acceptedOne.report.state.confirmations[0]!;
  const cases = [
    [confirmation, confirmation],
    [{ ...confirmation, mappingDigest: "0".repeat(64) }],
    [{ ...confirmation, acceptedValue: `${confirmation.acceptedValue}-changed` }],
    [{ ...confirmation, confirmationRef: "unrequested" }],
  ];
  for (const confirmations of cases) {
    h.put(path, { ...saved, confirmations }); const before = storeSnapshot(h), writes = h.writes.length;
    code(await h.sessions.readImportSessionReview(uid, ref(session)), "session-record-invalid"); assert.deepEqual(storeSnapshot(h), before); assert.equal(h.writes.length, writes);
  }
});

it("34 cached specification acknowledgment and template fields remain forbidden", async () => {
  for (const [index, field] of ["assembledSpecification", "workflowAcknowledgment", "selectedTemplate"].entries()) {
    const h = harness(); const session = await accepted(h, index + 1), path = draftPath(session.sessionId); h.put(path, { ...h.store.get(path)!, [field]: {} }); const before = storeSnapshot(h), writes = h.writes.length;
    code(await h.sessions.readImportSessionReview(uid, ref(session)), "session-record-invalid"); assert.deepEqual(storeSnapshot(h), before); assert.equal(h.writes.length, writes);
  }
});

it("35 corrupt missing reordered and extra shards block mutation", async () => {
  const large = `H\n${Array.from({ length: 24 }, () => "x".repeat(32_000)).join("\n")}`;
  const cases: Array<{ code: string; mutate(h: Harness, id: string): void }> = [
    { code: "source-integrity-invalid", mutate(h, id) { const path = `${root(id)}/source/00`; h.put(path, { ...h.store.get(path)!, payload: "corrupt" }); } },
    { code: "source-integrity-invalid", mutate(h, id) { h.put(`${root(id)}/source/00`, undefined); } },
    { code: "source-integrity-invalid", mutate(h, id) { const a = `${root(id)}/source/00`, b = `${root(id)}/source/01`, left = h.store.get(a)!, right = h.store.get(b)!; h.put(a, right); h.put(b, left); } },
    { code: "session-record-invalid", mutate(h, id) { h.put(`${root(id)}/source/99`, h.store.get(`${root(id)}/source/00`)!); } },
  ];
  for (const [index, item] of cases.entries()) {
    const h = harness(); const reservation = value(await h.sessions.beginImportSession(uid, { accountId, requestId: requestId(index + 1) })); const session = value(await h.sessions.acceptImportSessionSource(uid, ref(reservation), sourceBundle(large)));
    assert.ok(h.store.has(`${root(session.sessionId)}/source/01`)); item.mutate(h, session.sessionId); const before = storeSnapshot(h), writes = h.writes.length;
    code(await h.sessions.applyImportSessionReview(uid, editRequest(session, { version: 1, kind: "set-currency", value: null }, 1)), item.code);
    assert.deepEqual(storeSnapshot(h), before); assert.equal(h.writes.length, writes);
  }
});

it("36 large accepted sources review edit and reopen without raw input", async () => {
  const h = harness(); const headers = Array.from({ length: 128 }, (_, index) => `H${index}`).join(","), rows = Array.from({ length: 2100 }, () => Array(128).fill("x").join(",")).join("\n");
  const reservation = value(await h.sessions.beginImportSession(uid, { accountId, requestId: requestId(1) })); const session = value(await h.sessions.acceptImportSessionSource(uid, ref(reservation), sourceBundle(`${headers}\n${rows}`)));
  ok(await h.sessions.readImportSessionReview(uid, ref(session))); ok(await h.sessions.applyImportSessionReview(uid, editRequest(session, { version: 1, kind: "set-currency", value: { source: "file", value: "USD", allowMixed: false } }, 1))); ok(await h.sessions.readImportSessionReview(uid, ref(session)));
});

it("37 persisted draft and confirmation byte ceilings fail without truncation", async () => {
  assert.equal(L.draftDocumentBytes, 600_000); assert.equal(L.confirmationBytes, 300_000);
  assert.equal(PHASE_2_RUNTIME_LIMITS.confirmations, 1_024);
  const h = harness(); const { session, view } = await complete(h); const durable = value(await h.sessions.readImportSession(uid, ref(session))), path = draftPath(session.sessionId), saved = structuredClone(h.store.get(path)!);
  const longHeader = "x".repeat(512), entry: MappingEntry = { target: "price", input: { kind: "compose", operation: "join", inputs: Array.from({ length: 8 }, (_, ordinal) => ({ ordinal: ordinal % 6, header: longHeader })), separator: "-" }, transforms: [], optional: false };
  const oversizedDocumentDraft: ImportMappingDraft = { ...createEmptyImportMappingDraft(), entries: Array.from({ length: 128 }, () => entry), action: { mappings: Array.from({ length: 128 }, (_, index) => ({ sourceValue: `${index}${"x".repeat(200)}`.slice(0, 200), side: "buy", positionEffect: "open" })), quantitySign: "unsigned" } };
  const oversizedDocument = { ...saved, draft: oversizedDocumentDraft, confirmations: [] }; const draftBytes = new TextEncoder().encode(JSON.stringify(oversizedDocumentDraft)).byteLength, documentBytes = new TextEncoder().encode(JSON.stringify(oversizedDocument)).byteLength;
  assert.ok(draftBytes <= L.draftDocumentBytes); assert.ok(documentBytes > L.draftDocumentBytes); h.put(path, oversizedDocument); let before = storeSnapshot(h), writes = h.writes.length;
  code(await h.sessions.readImportSessionReview(uid, ref(session)), "session-resource-limit"); assert.deepEqual(storeSnapshot(h), before); assert.equal(h.writes.length, writes);

  const request = view.report.review.evaluation.confirmationRequests[0]!;
  const base = { ...request, confirmedAt: "2026-10-04T12:00:00.000Z" };
  const byteOverflow = Array.from({ length: 512 }, (_, index) => ({ ...base, confirmationRef: `draft:oversized:${index}`, acceptedValue: "é".repeat(256) }));
  const confirmationBytes = new TextEncoder().encode(JSON.stringify(byteOverflow)).byteLength; assert.ok(byteOverflow.length <= 1_024); assert.ok(confirmationBytes > L.confirmationBytes);
  h.put(path, { ...saved, confirmations: byteOverflow }); before = storeSnapshot(h); writes = h.writes.length;
  const domainBytes = reviewImportMappingReviewState({ version: 1, source: durable.source, state: { version: 1, draftRevision: 1, structuralSchemaFingerprint: durable.draft!.structuralSchemaFingerprint, draft: durable.draft!.draft, confirmations: byteOverflow } });
  code(domainBytes, "workflow-resource-limit"); code(await h.sessions.readImportSessionReview(uid, ref(session)), "session-resource-limit"); assert.deepEqual(storeSnapshot(h), before); assert.equal(h.writes.length, writes);

  const countOverflow = Array.from({ length: 1_025 }, (_, index) => ({ ...base, confirmationRef: `draft:count:${index}` })); assert.equal(countOverflow.length, PHASE_2_RUNTIME_LIMITS.confirmations + 1);
  h.put(path, { ...saved, confirmations: countOverflow }); before = storeSnapshot(h); writes = h.writes.length;
  code(await h.sessions.readImportSessionReview(uid, ref(session)), "session-resource-limit"); assert.deepEqual(storeSnapshot(h), before); assert.equal(h.writes.length, writes);
});

it("38 successful domain values are bounded by the repository response ceiling", async () => {
  const h = harness(); const session = await accepted(h); const loaded = value(await h.sessions.readImportSession(uid, ref(session)));
  const longHeader = "x".repeat(512);
  const entry: MappingEntry = { target: "price", input: { kind: "compose", operation: "join", inputs: Array.from({ length: 8 }, (_, ordinal) => ({ ordinal: ordinal % 6, header: longHeader })), separator: "-" }, transforms: [], optional: false };
  const draft: ImportMappingDraft = { ...createEmptyImportMappingDraft(), entries: Array.from({ length: 128 }, () => entry), action: { mappings: Array.from({ length: 128 }, (_, index) => ({ sourceValue: `${index}${"x".repeat(191)}`.slice(0, 191), side: "buy", positionEffect: "open" })), quantitySign: "unsigned" } };
  installDraft(h, session, draft);
  const direct = reviewImportMappingReviewState({ version: 1, source: loaded.source, state: { version: 1, draftRevision: 1, structuralSchemaFingerprint: loaded.draft!.structuralSchemaFingerprint, draft, confirmations: [] } });
  assert.equal(direct.ok, true); if (!direct.ok) return;
  const encoder = new TextEncoder(), reportBytes = encoder.encode(JSON.stringify(direct.value)).byteLength, replyBytes = encoder.encode(JSON.stringify({ version: 1, session, report: direct.value })).byteLength;
  assert.ok(reportBytes <= L.jobReviewBytes, String(reportBytes)); assert.ok(replyBytes > L.jobReviewBytes, String(replyBytes));
  const before = storeSnapshot(h), writes = h.writes.length;
  code(await h.sessions.readImportSessionReview(uid, ref(session)), "session-resource-limit");
  assert.deepEqual(storeSnapshot(h), before); assert.equal(h.writes.length, writes);

  const mutationHarness = harness(); const mutationSession = await accepted(mutationHarness, 2);
  const initialDraft: ImportMappingDraft = { ...createEmptyImportMappingDraft(), entries: Array.from({ length: 128 }, () => entry), action: { mappings: Array.from({ length: 128 }, (_, index) => ({ sourceValue: `${index}${"x".repeat(189)}`.slice(0, 189), side: "buy", positionEffect: "open" })), quantitySign: "unsigned" } };
  installDraft(mutationHarness, mutationSession, initialDraft, 1);
  const persisted = value(await mutationHarness.sessions.readImportSession(uid, ref(mutationSession)));
  const mutationRequest = editRequest(mutationSession, { version: 1, kind: "set-action", value: { mappings: Array.from({ length: 128 }, (_, index) => ({ sourceValue: `${index}${"x".repeat(190)}`.slice(0, 190), side: "buy", positionEffect: "open" })), quantitySign: "unsigned" } }, 1);
  const now = "2099-10-04T12:00:00.000Z", NativeDate = Date;
  class FixedDate extends NativeDate { constructor(...args: [] | [string]) { super(args.length ? args[0]! : now); } }
  globalThis.Date = FixedDate as DateConstructor;
  try {
    const transition = applyImportMappingReviewCommand({ version: 1, source: persisted.source, state: { version: 1, draftRevision: persisted.draft!.draftRevision, structuralSchemaFingerprint: persisted.draft!.structuralSchemaFingerprint, draft: persisted.draft!.draft, confirmations: persisted.draft!.confirmations } }, mutationRequest.command, null);
    assert.equal(transition.ok, true); if (!transition.ok) return;
    assert.equal(transition.value.changed, true);
    const transitionBytes = encoder.encode(JSON.stringify(transition.value)).byteLength;
    assert.ok(transitionBytes <= L.jobReviewBytes, String(transitionBytes));
    const expectedMutation = { version: 1, changed: true, invalidatedConfirmationRefs: transition.value.invalidatedConfirmationRefs, session: { ...persisted.session, draftRevision: 2, updatedAt: now }, report: transition.value.report };
    assert.equal(expectedMutation.session.draftRevision, transition.value.report.state.draftRevision);
    const mutationBytes = encoder.encode(JSON.stringify(expectedMutation)).byteLength;
    assert.ok(mutationBytes > L.jobReviewBytes, String(mutationBytes));
    const mutationBefore = storeSnapshot(mutationHarness), mutationWrites = mutationHarness.writes.length, requestBefore = structuredClone(mutationRequest);
    code(await mutationHarness.sessions.applyImportSessionReview(uid, mutationRequest), "session-resource-limit");
    assert.deepEqual(storeSnapshot(mutationHarness), mutationBefore); assert.equal(mutationHarness.writes.length, mutationWrites); assert.deepEqual(mutationRequest, requestBefore);
  } finally { globalThis.Date = NativeDate; }
});

it("39 reads and no-op responses are deeply detached", async () => {
  const h = harness(); const { session, view } = await complete(h); const request = view.report.review.evaluation.confirmationRequests[0]!; const accepted = ok(await h.sessions.applyImportSessionReview(uid, acceptRequest(session, request, 1)));
  const readOne = ok(await h.sessions.readImportSessionReview(uid, ref(session))), readTwo = ok(await h.sessions.readImportSessionReview(uid, ref(session)));
  const inputOne = acceptRequest(accepted.session, request, 2), inputTwo = structuredClone(inputOne), inputOneSnapshot = structuredClone(inputOne), inputTwoSnapshot = structuredClone(inputTwo);
  const noopOne = ok(await h.sessions.applyImportSessionReview(uid, inputOne)), noopTwo = ok(await h.sessions.applyImportSessionReview(uid, inputTwo));
  const readTwoSnapshot = structuredClone(readTwo), noopTwoSnapshot = structuredClone(noopTwo), storeBefore = storeSnapshot(h), writes = h.writes.length;
  assert.equal(noopOne.changed, false); assert.equal(noopTwo.changed, false);
  assert.notEqual(readOne, readTwo); assert.notEqual(readOne.session, readTwo.session); assert.notEqual(readOne.report, readTwo.report); assert.notEqual(readOne.report.state, readTwo.report.state); assert.notEqual(readOne.report.review, readTwo.report.review); assert.notEqual(readOne.report.review.evaluation, readTwo.report.review.evaluation);
  assert.notEqual(readOne.report.state.draft, readTwo.report.state.draft); assert.notEqual(readOne.report.state.draft.entries, readTwo.report.state.draft.entries); assert.notEqual(readOne.report.state.draft.entries[0], readTwo.report.state.draft.entries[0]); assert.notEqual(readOne.report.state.draft.entries[0]!.input, readTwo.report.state.draft.entries[0]!.input); assert.notEqual(readOne.report.state.draft.entries[0]!.transforms, readTwo.report.state.draft.entries[0]!.transforms);
  assert.ok(readOne.report.review.evaluation.specification); assert.ok(readTwo.report.review.evaluation.specification); assert.notEqual(readOne.report.review.evaluation.specification, readTwo.report.review.evaluation.specification); assert.notEqual(readOne.report.review.evaluation.specification!.entries, readTwo.report.review.evaluation.specification!.entries); assert.notEqual(readOne.report.review.evaluation.specification!.entries[0], readTwo.report.review.evaluation.specification!.entries[0]); assert.notEqual(readOne.report.review.evaluation.specification!.entries[0]!.input, readTwo.report.review.evaluation.specification!.entries[0]!.input); assert.notEqual(readOne.report.review.evaluation.specification!.entries[0]!.transforms, readTwo.report.review.evaluation.specification!.entries[0]!.transforms);
  assert.notEqual(readOne.report.review.evaluation.confirmationRequests, readTwo.report.review.evaluation.confirmationRequests); assert.notEqual(readOne.report.review.evaluation.confirmationRequests[0], readTwo.report.review.evaluation.confirmationRequests[0]); assert.notEqual(readOne.report.state.confirmations, readTwo.report.state.confirmations); assert.notEqual(readOne.report.state.confirmations[0], readTwo.report.state.confirmations[0]);
  assert.notEqual(noopOne, noopTwo); assert.notEqual(noopOne.session, noopTwo.session); assert.notEqual(noopOne.report, noopTwo.report); assert.notEqual(noopOne.report.state, noopTwo.report.state); assert.notEqual(noopOne.report.review, noopTwo.report.review); assert.notEqual(noopOne.report.review.evaluation, noopTwo.report.review.evaluation);
  assert.ok(noopOne.report.review.evaluation.specification); assert.ok(noopTwo.report.review.evaluation.specification); assert.notEqual(noopOne.report.review.evaluation.specification, noopTwo.report.review.evaluation.specification); assert.notEqual(noopOne.report.review.evaluation.specification!.entries, noopTwo.report.review.evaluation.specification!.entries); assert.notEqual(noopOne.report.review.evaluation.specification!.entries[0], noopTwo.report.review.evaluation.specification!.entries[0]); assert.notEqual(noopOne.report.review.evaluation.specification!.entries[0]!.input, noopTwo.report.review.evaluation.specification!.entries[0]!.input); assert.notEqual(noopOne.report.review.evaluation.specification!.entries[0]!.transforms, noopTwo.report.review.evaluation.specification!.entries[0]!.transforms);
  assert.notEqual(noopOne.report.review.evaluation.confirmationRequests, noopTwo.report.review.evaluation.confirmationRequests); assert.notEqual(noopOne.report.review.evaluation.confirmationRequests[0], noopTwo.report.review.evaluation.confirmationRequests[0]); assert.notEqual(noopOne.report.state.draft.entries, noopTwo.report.state.draft.entries); assert.notEqual(noopOne.report.state.draft.entries[0], noopTwo.report.state.draft.entries[0]); assert.notEqual(noopOne.report.state.draft.entries[0]!.input, noopTwo.report.state.draft.entries[0]!.input); assert.notEqual(noopOne.report.state.draft.entries[0]!.transforms, noopTwo.report.state.draft.entries[0]!.transforms); assert.notEqual(noopOne.report.state.confirmations, noopTwo.report.state.confirmations); assert.notEqual(noopOne.report.state.confirmations[0], noopTwo.report.state.confirmations[0]); assert.notEqual(inputOne, inputTwo); assert.notEqual(inputOne.command, inputTwo.command); assert.notEqual(inputOne.command.command, inputTwo.command.command);
  readOne.session.accountId = "changed"; (readOne.report.state.draft.entries as MappingEntry[]).push(column("price", 4)); (readOne.report.state.confirmations[0] as { acceptedValue: string }).acceptedValue = "changed"; readOne.report.review.evaluation.confirmationRequests[0]!.acceptedValue = "changed";
  noopOne.session.ownerUid = "changed"; (noopOne.report.state.draft.entries[0]!.transforms as unknown[]).push({}); (noopOne.report.state.confirmations[0] as { confirmationRef: string }).confirmationRef = "changed"; noopOne.report.review.evaluation.confirmationRequests[0]!.confirmationRef = "changed";
  assert.deepEqual(readTwo, readTwoSnapshot); assert.deepEqual(noopTwo, noopTwoSnapshot); assert.deepEqual(inputOne, inputOneSnapshot); assert.deepEqual(inputTwo, inputTwoSnapshot); assert.deepEqual(storeSnapshot(h), storeBefore); assert.equal(h.writes.length, writes);
});

it("40 lifecycle APIs preserve edited review source and quota semantics", async () => {
  const h = harness(); const { session } = await complete(h), quota = structuredClone(h.store.get(`users/${uid}/importWorkflowMeta/limits`)), shards = [...h.store].filter(([path]) => path.startsWith(`${root(session.sessionId)}/source/`));
  const edited = ok(await h.sessions.applyImportSessionReview(uid, editRequest(session, { version: 1, kind: "set-currency", value: { source: "file", value: "CAD", allowMixed: false } }, 1)));
  assert.deepEqual(h.store.get(`users/${uid}/importWorkflowMeta/limits`), quota); assert.deepEqual([...h.store].filter(([path]) => path.startsWith(`${root(session.sessionId)}/source/`)), shards);
  const afterEdit = ok(await h.sessions.readImportSessionReview(uid, ref(session))), currentRequest = afterEdit.report.review.evaluation.confirmationRequests[0]!;
  const confirmed = ok(await h.sessions.applyImportSessionReview(uid, acceptRequest(edited.session, currentRequest, 2)));
  assert.equal(confirmed.session.draftRevision, 3); assert.equal(confirmed.report.state.confirmations.length, 1); assert.deepEqual(h.store.get(`users/${uid}/importWorkflowMeta/limits`), quota); assert.deepEqual([...h.store].filter(([path]) => path.startsWith(`${root(session.sessionId)}/source/`)), shards);
  value(await h.sessions.readImportSession(uid, ref(session))); assert.deepEqual(value(await h.sessions.listImportSessions(uid, { accountId })), [confirmed.session]); assert.deepEqual(value(await h.sessions.beginImportSession(uid, { accountId, requestId: requestId(1) })), confirmed.session);
  assert.deepEqual(value(await h.sessions.acceptImportSessionSource(uid, ref(session), sourceBundle())), confirmed.session);
  const reopened = ok(await h.sessions.readImportSessionReview(uid, ref(session))); assert.deepEqual(reopened.report, confirmed.report); assert.equal(reopened.report.state.draft.currency!.value, "CAD"); assert.equal(reopened.report.state.confirmations.length, 1);
  assert.deepEqual(h.store.get(`users/${uid}/importWorkflowMeta/limits`), quota); assert.deepEqual([...h.store].filter(([path]) => path.startsWith(`${root(session.sessionId)}/source/`)), shards);
  await assert.rejects(h.accounts.deleteAccount(uid, accountId), /import sessions/); assert.ok(h.store.has(`users/${uid}/accounts/${accountId}`));
  code(await h.sessions.removeImportSession(uid, { ...ref(session), expectedRevision: 2 }), "stale-revision", 3); assert.equal(value(await h.sessions.removeImportSession(uid, { ...ref(session), expectedRevision: confirmed.session.draftRevision })).removed, true); assert.equal(h.store.get(`users/${uid}/importWorkflowMeta/limits`)!.sessionCount, 0);
});
