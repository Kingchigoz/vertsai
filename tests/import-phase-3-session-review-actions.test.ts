import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";
import { runInThisContext } from "node:vm";
import ts from "typescript";

import { importHarness } from "./helpers/import-firestore.ts";
import { createEmptyImportMappingDraft, type ImportMappingDraft } from "../lib/trading/import/mapping-draft.ts";
import { applyImportMappingReviewCommand } from "../lib/trading/import/mapping-review-state.ts";
import type { ImportMappingConfirmationRequest, ImportMappingDraftEdit } from "../lib/trading/import/mapping-workflow.ts";
import type { MappingEntry } from "../lib/trading/import/mapping-spec.ts";
import { parseRetainedImportSource, shardRetainedImportSource } from "../lib/trading/import/retained-source.ts";
import * as actionContractModule from "../lib/trading/import/session-review-action-contract.ts";
import type { ImportSessionResult } from "../lib/trading/import/session-contract.ts";
import type { ImportSessionRecord } from "../lib/trading/import/workflow-contract.ts";

type Harness = ReturnType<typeof importHarness>;
const uid = "owner", accountId = "account";
const requestId = (n: number) => `90000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const root = (id: string, owner = uid) => `users/${owner}/importSessions/${id}`;
const draftPath = (id: string, owner = uid) => `${root(id, owner)}/state/draft`;
const ref = (session: { accountId: string; sessionId: string }) => ({ accountId: session.accountId, sessionId: session.sessionId });

function value<T>(result: ImportSessionResult<T>): T {
  if (!result.ok) assert.fail(JSON.stringify(result));
  return result.value;
}
function ok<T>(result: { ok: true; value: T } | { ok: false }): T {
  assert.equal(result.ok, true);
  if (!result.ok) throw new Error("expected success");
  return result.value;
}
function failure(result: unknown, expected: unknown) { assert.deepEqual(result, expected); }
function snapshot(h: Harness) { return structuredClone([...h.store.entries()]); }
function sourceBundle(text = "Timestamp,Symbol,Action,Quantity,Price,Execution ID\n2026-01-02 03:04:05-07:00,AAPL,Buy,2,100.25,exec-1") {
  return value(shardRetainedImportSource(value(parseRetainedImportSource({ text, filename: "trades.csv", delimiter: "," }))));
}
function form(text = "Timestamp,Symbol,Action,Quantity,Price,Execution ID\n2026-01-02 03:04:05-07:00,AAPL,Buy,2,100.25,exec-1") {
  const data = new FormData();
  data.set("file", new File([text], "trades.csv"));
  data.set("delimiter", ",");
  data.set("headerConfirmed", "true");
  return data;
}
function harness() { const h = importHarness(); h.seed(); return h; }
async function accepted(h: Harness, n = 1, text?: string) {
  const session = value(await h.sessions.beginImportSession(uid, { accountId, requestId: requestId(n) }));
  return value(await h.sessions.acceptImportSessionSource(uid, ref(session), sourceBundle(text)));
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
  h.put(draftPath(session.sessionId), { ...h.store.get(draftPath(session.sessionId))!, draftRevision: revision, draft, confirmations: [] });
  h.put(root(session.sessionId), { ...h.store.get(root(session.sessionId))!, draftRevision: revision });
}
function editCommand(edit: ImportMappingDraftEdit, expectedRevision: number) {
  return { version: 1 as const, kind: "edit" as const, expectedRevision, edit };
}
function confirmationCommand(kind: "accept" | "revoke", request: ImportMappingConfirmationRequest, expectedRevision: number) {
  return { version: 1 as const, kind: "confirmation" as const, expectedRevision, command: { version: 1 as const, kind, confirmationRef: request.confirmationRef, schemaFingerprint: request.schemaFingerprint, mappingDigest: request.mappingDigest, mappingRevision: request.mappingRevision } };
}
function setup() {
  const h = harness();
  let user: { uid: string } | null = { uid };
  const calls: string[] = [];
  const workflow = h.workflow;
  const service = Object.fromEntries(Object.entries(workflow).map(([key, fn]) => [key, (...args: unknown[]) => {
    calls.push(key);
    return (fn as (...values: unknown[]) => unknown)(...args);
  }]));
  const exports = {};
  const code = ts.transpileModule(readFileSync("app/app/trades/import/workflow-actions.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const bindings = { "@/lib/auth/session": { getSessionUser: async () => user }, "@/lib/billing/access": {requirePaidAccess:async()=>{},paidAccessRefusal:async()=>null}, "@/lib/server/import-workflow": service };
  runInThisContext(`(function(exports, require) {${code}\n})`)(exports, (key: string) => {
    assert.ok(Object.hasOwn(bindings, key), key);
    return bindings[key as keyof typeof bindings];
  });
  return { h, workflow, actions: exports as typeof import("../app/app/trades/import/workflow-actions.ts"), calls, setUser(next: typeof user) { user = next; } };
}
async function complete(t: ReturnType<typeof setup>, n = 1) {
  const session = await accepted(t.h, n); installDraft(t.h, session);
  const view = ok(await t.actions.getImportSessionReviewAction(accountId, session.sessionId));
  return { session: view.session, view };
}
const compactSessionKeys = ["version", "sessionId", "accountId", "state", "mode", "createdAt", "updatedAt", "draftRevision", "reservationExpiresAt", "filename", "originalBytes", "rowCount", "columnCount", "artifactDigest", "structuralSchemaFingerprint"].sort();

it("1 public surface is exact and the action contract has no runtime exports", () => {
  assert.deepEqual(Object.keys(actionContractModule).filter((key) => key !== "default"), []);
  assert.deepEqual(Object.keys((actionContractModule as unknown as { default?: object }).default ?? {}), []);
  assert.deepEqual(Object.keys(harness().workflow).sort(), ["acceptImportUploadForUser", "applyImportSessionReviewForUser", "beginImportSessionForUser", "getImportSessionForUser", "getImportSessionReviewForUser", "listImportSessionsForUser", "removeImportSessionForUser"].sort());
  assert.deepEqual(Object.keys(setup().actions).sort(), ["acceptImportUploadAction", "applyImportSessionReviewAction", "beginImportSessionAction", "getImportSessionAction", "getImportSessionReviewAction", "listImportSessionsAction", "removeImportSessionAction"].sort());
});

it("2 unauthenticated review reads never invoke a service or write", async () => {
  const t = setup(); t.setUser(null); const before = snapshot(t.h), writes = t.h.writes.length;
  failure(await t.actions.getImportSessionReviewAction(accountId, "a".repeat(64)), { ok: false, code: "unauthenticated" });
  assert.deepEqual(t.calls, []); assert.deepEqual(snapshot(t.h), before); assert.equal(t.h.writes.length, writes);
});

it("3 unauthenticated review mutations do not inspect commands, invoke services, or write", async () => {
  const t = setup(); t.setUser(null); let reads = 0; const command = {};
  Object.defineProperty(command, "version", { enumerable: true, get() { reads++; throw Error("must not inspect"); } });
  const before = snapshot(t.h), writes = t.h.writes.length;
  failure(await t.actions.applyImportSessionReviewAction(accountId, "a".repeat(64), command), { ok: false, code: "unauthenticated" });
  assert.equal(reads, 0); assert.deepEqual(t.calls, []); assert.deepEqual(snapshot(t.h), before); assert.equal(t.h.writes.length, writes);
});

it("4 malformed review identifiers return exact failures without writes", async () => {
  const t = setup(); const command = editCommand({ version: 1, kind: "set-currency", value: null }, 1);
  for (const work of [() => t.actions.getImportSessionReviewAction("a/b", "a".repeat(64)), () => t.actions.applyImportSessionReviewAction(accountId, "bad", command)]) {
    const before = snapshot(t.h), writes = t.h.writes.length;
    failure(await work(), { ok: false, code: "session-request-invalid" });
    assert.deepEqual(snapshot(t.h), before); assert.equal(t.h.writes.length, writes);
  }
});

it("5 authentication UID is authoritative across users", async () => {
  const t = setup(); const session = await accepted(t.h); t.h.seed("other"); t.setUser({ uid: "other" });
  let before = snapshot(t.h), writes = t.h.writes.length;
  failure(await t.actions.getImportSessionReviewAction(accountId, session.sessionId), { ok: false, code: "session-not-found" });
  assert.deepEqual(snapshot(t.h), before); assert.equal(t.h.writes.length, writes);
  before = snapshot(t.h); writes = t.h.writes.length;
  failure(await t.actions.applyImportSessionReviewAction(accountId, session.sessionId, editCommand({ version: 1, kind: "set-currency", value: null }, 1)), { ok: false, code: "session-not-found" });
  assert.deepEqual(snapshot(t.h), before); assert.equal(t.h.writes.length, writes);
});

it("6 initial review is compact, browser-safe, and equal to the direct repository report", async () => {
  const t = setup(); const session = await accepted(t.h); const direct = ok(await t.h.sessions.readImportSessionReview(uid, ref(session)));
  const result = ok(await t.actions.getImportSessionReviewAction(accountId, session.sessionId));
  assert.deepEqual(result.report, direct.report); assert.deepEqual(Object.keys(result).sort(), ["version", "session", "report"].sort());
  assert.deepEqual(Object.keys(result.session).sort(), compactSessionKeys); assert.equal(result.session.draftRevision, 1);
  const json = JSON.stringify(result); for (const forbidden of ["ownerUid", "sourceShards", "retainedSource", "rawCsv", "rows\"", "cells\""]) assert.equal(json.includes(forbidden), false, forbidden);
  assert.equal(Object.hasOwn(result.session, "source"), false); assert.equal(Object.hasOwn(result.session, "draft"), false);
});

it("7 upload-once review reopens from identifiers after browser file globals disappear", async () => {
  const t = setup(); const reserved = value(await t.actions.beginImportSessionAction(accountId, requestId(1)));
  const published = value(await t.actions.acceptImportUploadAction(accountId, reserved.sessionId, form())); const writes = t.h.writes.length;
  const NativeFile = globalThis.File, NativeFormData = globalThis.FormData;
  try {
    Object.defineProperty(globalThis, "File", { configurable: true, value: undefined });
    Object.defineProperty(globalThis, "FormData", { configurable: true, value: undefined });
    const reopened = ok(await t.actions.getImportSessionReviewAction(accountId, published.sessionId));
    assert.equal(reopened.session.sessionId, published.sessionId); assert.equal(reopened.session.filename, "trades.csv");
  } finally {
    Object.defineProperty(globalThis, "File", { configurable: true, value: NativeFile });
    Object.defineProperty(globalThis, "FormData", { configurable: true, value: NativeFormData });
  }
  assert.equal(t.h.writes.length, writes);
});

it("8 a changed edit persists one revision atomically and returns only the compact DTO", async () => {
  const t = setup(); const session = await accepted(t.h); const beforeWrites = t.h.writes.length;
  const result = ok(await t.actions.applyImportSessionReviewAction(accountId, session.sessionId, editCommand({ version: 1, kind: "set-currency", value: { source: "file", value: "CAD", allowMixed: false } }, 1)));
  assert.equal(result.changed, true); assert.equal(result.session.draftRevision, 2); assert.equal(result.report.state.draftRevision, 2);
  assert.deepEqual(Object.keys(result.session).sort(), compactSessionKeys); assert.equal(Object.hasOwn(result.session, "ownerUid"), false); assert.equal(Object.hasOwn(result.session, "source"), false);
  assert.equal(t.h.writes.length - beforeWrites, 2); assert.equal(t.h.store.get(root(session.sessionId))!.draftRevision, 2); assert.equal(t.h.store.get(draftPath(session.sessionId))!.draftRevision, 2);
});

it("9 all ten edit kinds match direct Slice 7 results on fresh sessions", async () => {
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
    const t = setup(); const session = await accepted(t.h, index + 1); const loaded = value(await t.h.sessions.readImportSession(uid, ref(session)));
    const direct = ok(applyImportMappingReviewCommand({ version: 1, source: loaded.source, state: { version: 1, draftRevision: loaded.draft!.draftRevision, structuralSchemaFingerprint: loaded.draft!.structuralSchemaFingerprint, draft: loaded.draft!.draft, confirmations: loaded.draft!.confirmations } }, editCommand(edit, 1), null));
    const result = ok(await t.actions.applyImportSessionReviewAction(accountId, session.sessionId, editCommand(edit, 1)));
    assert.deepEqual(result.report, direct.report); assert.deepEqual(result.report.state.draft, direct.report.state.draft);
  }
});

it("10 no-op mutations preserve the full store, writes, revision, timestamps, and confirmations", async () => {
  const t = setup(); const session = await accepted(t.h); const before = snapshot(t.h), writes = t.h.writes.length;
  const result = ok(await t.actions.applyImportSessionReviewAction(accountId, session.sessionId, editCommand({ version: 1, kind: "set-currency", value: null }, 1)));
  assert.equal(result.changed, false); assert.equal(result.session.draftRevision, 1); assert.equal(result.session.updatedAt, session.updatedAt); assert.deepEqual(result.report.state.confirmations, []);
  assert.deepEqual(snapshot(t.h), before); assert.equal(t.h.writes.length, writes);
});

it("11 changed edits invalidate real confirmations in request order in both response locations", async () => {
  const t = setup(); const { session, view } = await complete(t); const requests = view.report.review.evaluation.confirmationRequests.slice(0, 2);
  let revision = 1; for (const request of requests) { ok(await t.actions.applyImportSessionReviewAction(accountId, session.sessionId, confirmationCommand("accept", request, revision))); revision++; }
  const changed = ok(await t.actions.applyImportSessionReviewAction(accountId, session.sessionId, editCommand({ version: 1, kind: "set-currency", value: { source: "file", value: "CAD", allowMixed: false } }, revision)));
  assert.deepEqual(changed.invalidatedConfirmationRefs, requests.map((request) => request.confirmationRef)); assert.deepEqual(changed.report.state.confirmations, []); assert.deepEqual(changed.report.review.confirmations, []);
});

it("12 accepting a real request uses the repository server timestamp and increments once", async () => {
  const t = setup(); const { session, view } = await complete(t); const request = view.report.review.evaluation.confirmationRequests[0]!; const command = confirmationCommand("accept", request, 1);
  assert.equal(Object.hasOwn(command.command, "confirmedAt"), false); const now = "2099-10-04T12:00:00.000Z", NativeDate = Date;
  class FixedDate extends NativeDate { constructor(...args: [] | [string]) { super(args.length ? args[0]! : now); } } globalThis.Date = FixedDate as DateConstructor;
  try {
    const result = ok(await t.actions.applyImportSessionReviewAction(accountId, session.sessionId, command));
    assert.equal(result.session.draftRevision, 2); assert.equal(result.report.state.confirmations[0]!.confirmedAt, now); assert.equal(t.h.store.get(draftPath(session.sessionId))!.updatedAt, now);
  } finally { globalThis.Date = NativeDate; }
});

it("13 confirmation replay is unchanged, preserves confirmedAt, and writes nothing", async () => {
  const t = setup(); const { session, view } = await complete(t); const request = view.report.review.evaluation.confirmationRequests[0]!;
  const first = ok(await t.actions.applyImportSessionReviewAction(accountId, session.sessionId, confirmationCommand("accept", request, 1))); const before = snapshot(t.h), writes = t.h.writes.length;
  const replay = ok(await t.actions.applyImportSessionReviewAction(accountId, session.sessionId, confirmationCommand("accept", request, 2)));
  assert.equal(replay.changed, false); assert.equal(replay.report.state.confirmations[0]!.confirmedAt, first.report.state.confirmations[0]!.confirmedAt); assert.deepEqual(snapshot(t.h), before); assert.equal(t.h.writes.length, writes);
});

it("14 revoking one of two real confirmations preserves the other unchanged", async () => {
  const t = setup(); const { session, view } = await complete(t); const [a, b] = view.report.review.evaluation.confirmationRequests;
  ok(await t.actions.applyImportSessionReviewAction(accountId, session.sessionId, confirmationCommand("accept", a!, 1)));
  const second = ok(await t.actions.applyImportSessionReviewAction(accountId, session.sessionId, confirmationCommand("accept", b!, 2))); const saved = structuredClone(second.report.state.confirmations[1]);
  const revoked = ok(await t.actions.applyImportSessionReviewAction(accountId, session.sessionId, confirmationCommand("revoke", a!, 3)));
  assert.deepEqual(revoked.report.state.confirmations, [saved]); assert.deepEqual(revoked.report.review.confirmations, [saved]);
});

it("15 stale mutations return the exact current revision and write nothing", async () => {
  const t = setup(); const session = await accepted(t.h); ok(await t.actions.applyImportSessionReviewAction(accountId, session.sessionId, editCommand({ version: 1, kind: "set-currency", value: { source: "file", value: "CAD", allowMixed: false } }, 1)));
  const before = snapshot(t.h), writes = t.h.writes.length;
  failure(await t.actions.applyImportSessionReviewAction(accountId, session.sessionId, editCommand({ version: 1, kind: "set-currency", value: null }, 1)), { ok: false, code: "stale-revision", currentRevision: 2 });
  assert.deepEqual(snapshot(t.h), before); assert.equal(t.h.writes.length, writes);
});

it("16 semantic confirmation mismatches pass through exactly without writes", async () => {
  const t = setup(); const { session, view } = await complete(t); const request = view.report.review.evaluation.confirmationRequests[0]!;
  const changed = structuredClone(confirmationCommand("accept", request, 1)) as unknown as { command: Record<string, unknown> }; changed.command.acceptedValue = `${request.acceptedValue}-changed`;
  for (const command of [changed, confirmationCommand("accept", { ...request, confirmationRef: "unrequested" }, 1)]) {
    const before = snapshot(t.h), writes = t.h.writes.length;
    failure(await t.actions.applyImportSessionReviewAction(accountId, session.sessionId, command), { ok: false, code: "workflow-runtime-invalid" });
    assert.deepEqual(snapshot(t.h), before); assert.equal(t.h.writes.length, writes);
  }

  const persisted = setup(); const current = await complete(persisted);
  const currentRequest = current.view.report.review.evaluation.confirmationRequests[0];
  assert.ok(currentRequest);
  const acceptedResult = ok(await persisted.actions.applyImportSessionReviewAction(accountId, current.session.sessionId, confirmationCommand("accept", currentRequest, current.session.draftRevision)));
  const path = draftPath(current.session.sessionId);
  const document = structuredClone(persisted.h.store.get(path)!);
  const confirmations = document.confirmations as typeof acceptedResult.report.state.confirmations;
  assert.equal(confirmations.length, 1);
  const original = confirmations[0]!;
  const altered = structuredClone(original);
  altered.acceptedValue = `${original.acceptedValue}:mismatch`;
  assert.deepEqual(altered, { ...original, acceptedValue: `${original.acceptedValue}:mismatch` });
  persisted.h.put(path, { ...document, confirmations: [altered] });

  let before = snapshot(persisted.h), writes = persisted.h.writes.length;
  failure(await persisted.actions.getImportSessionReviewAction(accountId, current.session.sessionId), { ok: false, code: "session-record-invalid" });
  assert.deepEqual(snapshot(persisted.h), before); assert.equal(persisted.h.writes.length, writes);
  before = snapshot(persisted.h); writes = persisted.h.writes.length;
  failure(await persisted.actions.applyImportSessionReviewAction(accountId, current.session.sessionId, confirmationCommand("accept", currentRequest, acceptedResult.session.draftRevision)), { ok: false, code: "session-record-invalid" });
  assert.deepEqual(snapshot(persisted.h), before); assert.equal(persisted.h.writes.length, writes);
});

it("17 archived sessions remain readable while mutation is account-inactive and write-free", async () => {
  const t = setup(); const session = await accepted(t.h); t.h.put(`users/${uid}/accounts/${accountId}`, { ...t.h.store.get(`users/${uid}/accounts/${accountId}`)!, status: "archived" });
  ok(await t.actions.getImportSessionReviewAction(accountId, session.sessionId)); const before = snapshot(t.h), writes = t.h.writes.length;
  failure(await t.actions.applyImportSessionReviewAction(accountId, session.sessionId, editCommand({ version: 1, kind: "set-currency", value: null }, 1)), { ok: false, code: "account-inactive" });
  assert.deepEqual(snapshot(t.h), before); assert.equal(t.h.writes.length, writes);
});

it("18 concurrent same-revision changes produce one success, one stale result, and one atomic commit", async () => {
  const t = setup(); const session = await accepted(t.h); const writes = t.h.writes.length;
  const results = await Promise.all(["USD", "CAD"].map((currency) => t.actions.applyImportSessionReviewAction(accountId, session.sessionId, editCommand({ version: 1, kind: "set-currency", value: { source: "file", value: currency, allowMixed: false } }, 1))));
  assert.equal(results.filter((result) => result.ok).length, 1); assert.deepEqual(results.find((result) => !result.ok), { ok: false, code: "stale-revision", currentRevision: 2 });
  assert.equal(t.h.writes.length - writes, 2); assert.equal(t.h.store.get(root(session.sessionId))!.draftRevision, 2); assert.equal(t.h.store.get(draftPath(session.sessionId))!.draftRevision, 2); assert.ok(t.h.conflicts() > 0);
});

it("19 transaction retries reuse one captured timestamp in both documents and the response", async () => {
  const t = setup(); const session = await accepted(t.h); const times: string[] = [], NativeDate = Date; let count = 0;
  class CountingDate extends NativeDate { constructor(...args: [] | [string]) { const text = args.length ? args[0]! : `2099-10-04T12:00:0${count++}.000Z`; super(text); if (!args.length) times.push(text); } } globalThis.Date = CountingDate as DateConstructor;
  t.h.beforeCommit(() => t.h.put(`users/${uid}/accounts/${accountId}`, { ...t.h.store.get(`users/${uid}/accounts/${accountId}`)! }));
  try {
    const result = ok(await t.actions.applyImportSessionReviewAction(accountId, session.sessionId, editCommand({ version: 1, kind: "set-currency", value: { source: "file", value: "CAD", allowMixed: false } }, 1)));
    assert.equal(times.length, 1); assert.equal(result.session.updatedAt, times[0]); assert.equal(t.h.store.get(root(session.sessionId))!.updatedAt, times[0]); assert.equal(t.h.store.get(draftPath(session.sessionId))!.updatedAt, times[0]);
  } finally { globalThis.Date = NativeDate; }
});

it("20 injected storage secrets map only to session-storage-unavailable", async () => {
  const t = setup(); const session = await accepted(t.h); const before = snapshot(t.h), writes = t.h.writes.length;
  t.h.failure(() => { throw Error("secret retained CSV account credentials"); });
  failure(await t.actions.applyImportSessionReviewAction(accountId, session.sessionId, editCommand({ version: 1, kind: "set-currency", value: { source: "file", value: "CAD", allowMixed: false } }, 1)), { ok: false, code: "session-storage-unavailable" });
  assert.deepEqual(snapshot(t.h), before); assert.equal(t.h.writes.length, writes);
});

it("21 oversized commands and repository responses preserve exact resource failures without mutation writes", async () => {
  const t = setup(); const session = await accepted(t.h); const before = snapshot(t.h), writes = t.h.writes.length;
  const huge = "é".repeat(300_001);
  failure(await t.actions.applyImportSessionReviewAction(accountId, session.sessionId, editCommand({ version: 1, kind: "set-entry", entry: constant("instrument.market", huge) }, 1)), { ok: false, code: "workflow-resource-limit" });
  assert.deepEqual(snapshot(t.h), before); assert.equal(t.h.writes.length, writes);
  const longHeader = "x".repeat(512); const entry: MappingEntry = { target: "price", input: { kind: "compose", operation: "join", inputs: Array.from({ length: 8 }, (_, ordinal) => ({ ordinal: ordinal % 6, header: longHeader })), separator: "-" }, transforms: [], optional: false };
  installDraft(t.h, session, { ...createEmptyImportMappingDraft(), entries: Array.from({ length: 128 }, () => entry), action: { mappings: Array.from({ length: 128 }, (_, index) => ({ sourceValue: `${index}${"x".repeat(191)}`.slice(0, 191), side: "buy", positionEffect: "open" })), quantitySign: "unsigned" } });
  const responseBefore = snapshot(t.h), responseWrites = t.h.writes.length;
  failure(await t.actions.getImportSessionReviewAction(accountId, session.sessionId), { ok: false, code: "session-resource-limit" });
  assert.deepEqual(snapshot(t.h), responseBefore); assert.equal(t.h.writes.length, responseWrites);
});

it("22 retained sources above 256000 cells support review reads and edits", async () => {
  const t = setup(); const headers = ["Timestamp", "Symbol", "Action", "Quantity", "Price", "Execution ID", "A", "B", "C", "D", "E", "F", "G"];
  const row = "2026-01-02 03:04:05-07:00,AAPL,Buy,2,1,x,x,x,x,x,x,x,x";
  const text = `${headers.join(",")}\n${Array.from({ length: 20_000 }, () => row).join("\n")}`;
  const session = await accepted(t.h, 1, text); const loaded = value(await t.h.sessions.readImportSession(uid, ref(session))); assert.ok(loaded.source!.metrics.cells > 256_000);
  ok(await t.actions.getImportSessionReviewAction(accountId, session.sessionId));
  const result = ok(await t.actions.applyImportSessionReviewAction(accountId, session.sessionId, editCommand({ version: 1, kind: "set-currency", value: { source: "file", value: "CAD", allowMixed: false } }, 1)));
  assert.equal(result.changed, true); assert.equal(result.session.draftRevision, 2);
});

it("23 repeated reads and no-ops are deeply detached, cloneable, and input-safe", async () => {
  const t = setup(); const { session, view } = await complete(t); const request = view.report.review.evaluation.confirmationRequests[0]!;
  const acceptedOne = ok(await t.actions.applyImportSessionReviewAction(accountId, session.sessionId, confirmationCommand("accept", request, 1)));
  const inputOne = confirmationCommand("accept", request, 2), inputTwo = structuredClone(inputOne);
  const inputOneSnapshot = structuredClone(inputOne), inputTwoSnapshot = structuredClone(inputTwo);
  const storeBefore = snapshot(t.h), writes = t.h.writes.length;
  const readResultOne = await t.actions.getImportSessionReviewAction(accountId, session.sessionId);
  const readResultTwo = await t.actions.getImportSessionReviewAction(accountId, session.sessionId);
  assert.equal(readResultOne.ok, true); assert.equal(readResultTwo.ok, true);
  const readOne = ok(readResultOne), readTwo = ok(readResultTwo);
  const noopResultOne = await t.actions.applyImportSessionReviewAction(accountId, session.sessionId, inputOne);
  const noopResultTwo = await t.actions.applyImportSessionReviewAction(accountId, session.sessionId, inputTwo);
  assert.equal(noopResultOne.ok, true); assert.equal(noopResultTwo.ok, true);
  const noopOne = ok(noopResultOne), noopTwo = ok(noopResultTwo);
  assert.equal(noopOne.changed, false); assert.equal(noopTwo.changed, false);
  structuredClone(readOne); structuredClone(readTwo); structuredClone(noopOne); structuredClone(noopTwo);

  for (const [first, second] of [[readOne, readTwo], [noopOne, noopTwo]]) {
    assert.deepEqual(first, second);
    const secondSnapshot = structuredClone(second);
    const firstDraft = first.report.state.draft, secondDraft = second.report.state.draft;
    const firstEntry = firstDraft.entries.find((entry) => entry.input.kind === "column");
    assert.ok(firstEntry); assert.equal(firstEntry.input.kind, "column");
    const secondEntry = secondDraft.entries.find((entry) => entry.input.kind === "column" && entry.target === firstEntry.target);
    assert.ok(secondEntry);
    const firstSpec = first.report.review.evaluation.specification, secondSpec = second.report.review.evaluation.specification;
    assert.ok(firstSpec); assert.ok(secondSpec);
    const firstSpecEntry = firstSpec.entries.find((entry) => entry.input.kind === "column");
    assert.ok(firstSpecEntry);
    const secondSpecEntry = secondSpec.entries.find((entry) => entry.input.kind === "column" && entry.target === firstSpecEntry.target);
    assert.ok(secondSpecEntry);
    const firstRequests = first.report.review.evaluation.confirmationRequests, secondRequests = second.report.review.evaluation.confirmationRequests;
    const firstRequest = firstRequests.find((item) => item.confirmationRef === request.confirmationRef);
    const secondRequest = secondRequests.find((item) => item.confirmationRef === request.confirmationRef);
    assert.ok(firstRequest); assert.ok(secondRequest);
    const firstConfirmation = first.report.state.confirmations.find((item) => item.confirmationRef === request.confirmationRef);
    const secondConfirmation = second.report.state.confirmations.find((item) => item.confirmationRef === request.confirmationRef);
    assert.ok(firstConfirmation); assert.ok(secondConfirmation);
    const firstReviewConfirmation = first.report.review.confirmations.find((item) => item.confirmationRef === request.confirmationRef);
    const secondReviewConfirmation = second.report.review.confirmations.find((item) => item.confirmationRef === request.confirmationRef);
    assert.ok(firstReviewConfirmation); assert.ok(secondReviewConfirmation);

    assert.notEqual(first, second);
    assert.notEqual(first.session, second.session);
    assert.notEqual(first.report, second.report);
    assert.notEqual(first.report.state, second.report.state);
    assert.notEqual(firstDraft, secondDraft);
    assert.notEqual(firstDraft.entries, secondDraft.entries);
    assert.notEqual(firstEntry, secondEntry);
    assert.notEqual(firstEntry.input, secondEntry.input);
    assert.notEqual(firstEntry.transforms, secondEntry.transforms);
    assert.notEqual(first.report.state.confirmations, second.report.state.confirmations);
    assert.notEqual(firstConfirmation, secondConfirmation);
    assert.notEqual(first.report.review, second.report.review);
    assert.notEqual(first.report.review.evaluation, second.report.review.evaluation);
    assert.notEqual(firstSpec, secondSpec);
    assert.notEqual(firstSpec.entries, secondSpec.entries);
    assert.notEqual(firstSpecEntry, secondSpecEntry);
    assert.notEqual(firstSpecEntry.input, secondSpecEntry.input);
    assert.notEqual(firstSpecEntry.transforms, secondSpecEntry.transforms);
    assert.notEqual(firstRequests, secondRequests);
    assert.notEqual(firstRequest, secondRequest);
    assert.notEqual(first.report.review.confirmations, second.report.review.confirmations);
    assert.notEqual(firstReviewConfirmation, secondReviewConfirmation);

    first.session.accountId = "changed";
    assert.ok(firstEntry.input.kind === "column");
    firstEntry.input.header = "changed";
    firstSpecEntry.optional = !firstSpecEntry.optional;
    firstRequest.acceptedValue = "changed";
    firstConfirmation.confirmedAt = "2099-01-01T00:00:00.000Z";
    (firstDraft.entries as MappingEntry[]).splice(firstDraft.entries.indexOf(firstEntry), 1);
    (first.report.state.confirmations as Array<typeof firstConfirmation>).splice(first.report.state.confirmations.indexOf(firstConfirmation), 1);

    assert.deepEqual(second, secondSnapshot);
    assert.deepEqual(inputOne, inputOneSnapshot); assert.deepEqual(inputTwo, inputTwoSnapshot);
    assert.deepEqual(snapshot(t.h), storeBefore); assert.equal(t.h.writes.length, writes);
  }
  assert.equal(acceptedOne.changed, true);
});

it("24 real mutations change only session and draft persistence and never expose source or ownership", async () => {
  const t = setup(); const session = await accepted(t.h); const source = structuredClone([...t.h.store].filter(([path]) => path.startsWith(`${root(session.sessionId)}/source/`)));
  const account = structuredClone(t.h.store.get(`users/${uid}/accounts/${accountId}`)), quota = structuredClone(t.h.store.get(`users/${uid}/importWorkflowMeta/limits`));
  const sessionBefore = structuredClone(t.h.store.get(root(session.sessionId))), draftBefore = structuredClone(t.h.store.get(draftPath(session.sessionId)));
  const result = ok(await t.actions.applyImportSessionReviewAction(accountId, session.sessionId, editCommand({ version: 1, kind: "set-currency", value: { source: "file", value: "CAD", allowMixed: false } }, 1)));
  assert.notDeepEqual(t.h.store.get(root(session.sessionId)), sessionBefore); assert.notDeepEqual(t.h.store.get(draftPath(session.sessionId)), draftBefore);
  assert.deepEqual([...t.h.store].filter(([path]) => path.startsWith(`${root(session.sessionId)}/source/`)), source); assert.deepEqual(t.h.store.get(`users/${uid}/accounts/${accountId}`), account); assert.deepEqual(t.h.store.get(`users/${uid}/importWorkflowMeta/limits`), quota);
  const json = JSON.stringify(result); for (const forbidden of ["ownerUid", "sourceShards", "retainedSource", "rawCsv", "rows\"", "cells\""]) assert.equal(json.includes(forbidden), false, forbidden);
  assert.equal(Object.hasOwn(result.session, "source"), false); assert.deepEqual(Object.keys(result.session).sort(), compactSessionKeys);
});
