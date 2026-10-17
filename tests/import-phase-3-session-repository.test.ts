import assert from "node:assert/strict";
import { currentPhase6Hash } from "./helpers/import-phase-5.ts";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { it } from "node:test";
import { importHarness } from "./helpers/import-firestore.ts";
import { digest } from "../lib/trading/import/event-identity.ts";
import { savedMappingIdentity } from "../lib/trading/import/saved-mapping-contract.ts";
import { createEmptyImportMappingDraft, decodeImportMappingDraft } from "../lib/trading/import/mapping-draft.ts";
import { parseRetainedImportSource, shardRetainedImportSource, type RetainedImportSource } from "../lib/trading/import/retained-source.ts";
import {
  decodeBeginImportSessionRequest, decodeImportSessionRequest, decodeListImportSessionsRequest,
  decodeRemoveImportSessionRequest, decodeImportSessionQuota, type ImportSessionResult,
} from "../lib/trading/import/session-contract.ts";
import { PHASE_3_WORKFLOW_LIMITS as L, type ImportSessionRecord } from "../lib/trading/import/workflow-contract.ts";

type Harness = ReturnType<typeof importHarness>;
const uid = "owner", accountId = "account";
const quotaPath = `users/${uid}/importWorkflowMeta/limits`;
const root = (id: string) => `users/${uid}/importSessions/${id}`;
const requestId = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ref = (session: ImportSessionRecord) => ({ accountId: session.accountId, sessionId: session.sessionId });
function value<T>(result: ImportSessionResult<T>): T { if (!result.ok) assert.fail(JSON.stringify(result)); return result.value; }
function bundle(text = "A,B\n1,2") { return value(shardRetainedImportSource(value(parseRetainedImportSource({ text, filename: "input.csv", delimiter: "," })))); }
function harness() { const h = importHarness(); h.seed(); return h; }
async function begin(h: Harness, n = 1, id = accountId, owner = uid) { return value(await h.sessions.beginImportSession(owner, { accountId: id, requestId: requestId(n) })); }
async function accepted(h: Harness, n = 1) { const session = await begin(h, n); return value(await h.sessions.acceptImportSessionSource(uid, ref(session), bundle())); }
function assertCode(result: ImportSessionResult<unknown>, code: string) { assert.equal(result.ok, false); if (!result.ok) assert.equal(result.code, code); }
function changed(h: Harness, path: string, fields: Record<string, unknown>) { h.put(path, { ...h.store.get(path)!, ...fields }); }

it("1-3 exact reservation shapes, deterministic owner/account-scoped retry", async () => {
  const h = harness(); const first = await begin(h); const writes = h.writes.length;
  assert.deepEqual(await begin(h), first); assert.equal(h.writes.length, writes);
  assert.deepEqual(first, { version: 1, sessionId: digest(["vertsai.import.session-reservation", 1, uid, accountId, requestId(1)]), ownerUid: uid, accountId,
    state: "awaiting-upload", mode: "generic", createdAt: first.createdAt, updatedAt: first.createdAt, source: null, draftRevision: 0,
    previewDigest: null, approvedJobId: null, safeFailureCode: null });
  assert.deepEqual(h.store.get(quotaPath), { version: 1, sessionCount: 1, sessionCountsByAccount: { [digest(["vertsai.import.session-account-quota", 1, accountId])]: 1 }, savedMappingCount: 0 });
  h.seed(uid, "second"); h.seed("other");
  assert.notEqual((await begin(h, 1, "second")).sessionId, first.sessionId);
  assert.notEqual((await begin(h, 1, accountId, "other")).sessionId, first.sessionId);
});

it("4-6 request decoders reject hostile shapes without invoking accessors and detach null-prototype inputs", async () => {
  const h = harness(); let reads = 0;
  const good = { accountId, requestId: requestId(1) };
  const getter = { ...good }; Object.defineProperty(getter, "accountId", { enumerable: true, get() { reads++; return accountId; } });
  const hidden = { ...good }; Object.defineProperty(hidden, "accountId", { value: accountId, enumerable: false });
  const cycle: Record<string, unknown> = { ...good }; cycle.accountId = cycle;
  for (const bad of [null, [], new Map(), new Set(), 1n, Symbol(), () => {}, getter, hidden, cycle,
    Object.assign(Object.create({}), good), { ...good, [Symbol()]: true }, { ...good, extra: true }, { accountId },
    ...["", ".", "..", "a/b", "a\0b", "\ud800", "x".repeat(257), 3].map((id) => ({ ...good, accountId: id })),
    { ...good, requestId: requestId(1).toUpperCase().replace("4000", "5000") }]) {
    assertCode(await h.sessions.beginImportSession(uid, bad), "session-request-invalid");
  }
  assert.equal(reads, 0); assert.equal(h.writes.length, 0);
  const input = Object.assign(Object.create(null), good);
  const decoded = value(decodeBeginImportSessionRequest(input)); input.accountId = "changed";
  assert.equal(decoded.accountId, accountId); assert.notEqual(decoded, input);
  assertCode(decodeImportSessionRequest({ accountId, sessionId: "G".repeat(64) }), "session-request-invalid");
  assertCode(decodeListImportSessionsRequest({ accountId, uid }), "session-request-invalid");
  for (const expectedRevision of [-1, 0.5, NaN, Infinity, "0"]) assertCode(decodeRemoveImportSessionRequest({ accountId, sessionId: "a".repeat(64), expectedRevision }), "session-request-invalid");
  assertCode(decodeBeginImportSessionRequest({ ...good, accountId: "x".repeat(17 * 1024 * 1024) }), "session-resource-limit");
});

it("7 begin and acceptance require an existing active owned account", async () => {
  const h = harness(); const session = await begin(h);
  changed(h, `users/${uid}/accounts/${accountId}`, { status: "archived" });
  assertCode(await h.sessions.beginImportSession(uid, { accountId, requestId: requestId(2) }), "account-inactive");
  assertCode(await h.sessions.acceptImportSessionSource(uid, ref(session), bundle()), "account-inactive");
  h.put(`users/${uid}/accounts/${accountId}`, undefined);
  assertCode(await h.sessions.acceptImportSessionSource(uid, ref(session), bundle()), "account-not-found");
});

it("8-10 exact account and UID quotas survive competing transactions", async () => {
  const h = harness();
  for (let n = 1; n <= 9; n++) await begin(h, n);
  const last = await Promise.all([10, 11].map((n) => h.sessions.beginImportSession(uid, { accountId, requestId: requestId(n) })));
  assert.equal(last.filter((r) => r.ok).length, 1); assertCode(last.find((r) => !r.ok)!, "session-quota-exceeded");
  assert.ok(h.conflicts() > 0); assert.equal(h.store.get(quotaPath)!.sessionCount, 10);
  h.seed(uid, "second"); for (let n = 1; n <= 10; n++) await begin(h, n, "second");
  h.seed(uid, "third"); assertCode(await h.sessions.beginImportSession(uid, { accountId: "third", requestId: requestId(1) }), "session-quota-exceeded");
  assert.equal(h.store.get(quotaPath)!.sessionCount, 20);
});

it("11-12 quota corruption is refused without repair", async () => {
  const h = harness(); await begin(h); const saved = structuredClone(h.store.get(quotaPath)!);
  const variants: Array<Record<string, unknown> | undefined> = [undefined, { ...saved, sessionCount: 0 }, { ...saved, sessionCountsByAccount: {} }, { ...saved, version: 2 }];
  for (const bad of variants) {
    h.put(quotaPath, bad); const before = h.writes.length;
    assertCode(await h.sessions.beginImportSession(uid, { accountId, requestId: requestId(2) }), bad?.version === 2 ? "session-version-unsupported" : "session-record-invalid");
    assert.equal(h.writes.length, before);
  }
  let reads = 0; const hostile = { ...saved }; Object.defineProperty(hostile, "sessionCount", { enumerable: true, get() { reads++; return 1; } });
  assertCode(decodeImportSessionQuota(hostile), "session-record-invalid"); assert.equal(reads, 0);
  for (const map of [[], new Map(), { ["a".repeat(64)]: 0 }, { ["a".repeat(64)]: 11 }, JSON.parse('{"__proto__":1}')]) {
    assertCode(decodeImportSessionQuota({ ...saved, sessionCountsByAccount: map }), "session-record-invalid");
  }
});

it("13-15 only empty unaccepted reservations expire at the exact 24-hour boundary", async () => {
  const h = harness(); const a = await begin(h); const b = await begin(h, 2); const c = await accepted(h, 3);
  const now = Date.now(); const oldDate = new Date(now - L.unacceptedReservationLifetimeMs).toISOString();
  changed(h, root(a.sessionId), { createdAt: oldDate, updatedAt: oldDate });
  changed(h, root(b.sessionId), { createdAt: new Date(now - L.unacceptedReservationLifetimeMs + 1).toISOString() });
  changed(h, root(c.sessionId), { createdAt: oldDate });
  const originalNow = Date.now;
  // Pin the Date constructor used by production timestamp capture, not a limit override.
  const NativeDate = Date;
  class FixedDate extends NativeDate { constructor(...args: [] | [string]) { super(args.length ? args[0]! : now); } }
  globalThis.Date = FixedDate as DateConstructor;
  try {
    assertCode(await h.sessions.readImportSession(uid, ref(a)), "session-expired");
    value(await h.sessions.readImportSession(uid, ref(b)));
    await begin(h, 4);
  } finally { globalThis.Date = NativeDate; assert.equal(Date.now, originalNow); }
  assert.equal(h.store.has(root(a.sessionId)), false); assert.equal(h.store.has(root(b.sessionId)), true); assert.equal(h.store.has(root(c.sessionId)), true);
  const bad = await begin(h, 5); changed(h, root(bad.sessionId), { createdAt: oldDate, updatedAt: oldDate });
  h.put(`${root(bad.sessionId)}/state/unexpected`, { private: true });
  assertCode(await h.sessions.beginImportSession(uid, { accountId, requestId: requestId(6) }), "session-record-invalid");
  assert.ok(h.store.has(`${root(bad.sessionId)}/state/unexpected`));
});

it("16-20 atomic publication, failure recovery, lost response, exact retry and source conflict", async () => {
  const h = harness(); const session = await begin(h); const data = bundle("Unfamiliar,Other\nraw,UNKNOWN");
  const before = structuredClone(h.store);
  h.failure(() => { throw Error("sensitive failure"); });
  assertCode(await h.sessions.acceptImportSessionSource(uid, ref(session), data), "session-storage-unavailable");
  assert.deepEqual(h.store, before); h.failure(null);
  const published = value(await h.sessions.acceptImportSessionSource(uid, ref(session), data));
  assert.equal(published.state, "reviewing"); assert.equal(published.draftRevision, 1);
  const reopened = value(await h.sessions.readImportSession(uid, ref(session)));
  assert.deepEqual(reopened.source!.rows[0].cells, ["raw", "UNKNOWN"]);
  assert.deepEqual(reopened.draft, { version: 1, ownerUid: uid, accountId, sessionId: session.sessionId, draftRevision: 1,
    structuralSchemaFingerprint: published.source!.fingerprint.structural, draft: createEmptyImportMappingDraft(), assembledSpecification: null,
    confirmations: [], workflowAcknowledgment: null, selectedTemplate: null, updatedAt: published.updatedAt });
  const writes = h.writes.length;
  assert.deepEqual(value(await h.sessions.acceptImportSessionSource(uid, ref(session), data)), published);
  assert.equal(h.writes.length, writes);
  assertCode(await h.sessions.acceptImportSessionSource(uid, ref(session), bundle("A,B\n9,8")), "session-source-conflict");
  assert.equal(h.store.get(quotaPath)!.sessionCount, 1);
});

it("21 concurrent different acceptances publish only one source", async () => {
  const h = harness(); const session = await begin(h);
  const outcomes = await Promise.all([bundle(), bundle("A,B\n9,8")].map((data) => h.sessions.acceptImportSessionSource(uid, ref(session), data)));
  assert.equal(outcomes.filter((r) => r.ok).length, 1); assertCode(outcomes.find((r) => !r.ok)!, "session-source-conflict");
  assert.ok(h.conflicts() > 0); value(await h.sessions.readImportSession(uid, ref(session)));
});

it("publication clock precedes creation", async () => {
  const h = harness(); const session = await begin(h); const path = root(session.sessionId);
  const createdAt = new Date(Date.now() + 60_000).toISOString();
  changed(h, path, { createdAt, updatedAt: createdAt });
  const before = structuredClone(h.store); const writes = h.writes.length;
  const NativeDate = Date;
  class FixedDate extends NativeDate { constructor(...args: [] | [string]) { super(args.length ? args[0]! : Date.parse(createdAt) - 1); } }
  globalThis.Date = FixedDate as DateConstructor;
  try {
    assertCode(await h.sessions.acceptImportSessionSource(uid, ref(session), bundle()), "session-record-invalid");
    assert.deepEqual(h.store, before); assert.equal(h.writes.length, writes);
  } finally { globalThis.Date = NativeDate; }
});

it("publication clock precedes last update", async () => {
  const h = harness(); const session = await begin(h); const path = root(session.sessionId);
  const createdAt = new Date(Date.now() - 60_000).toISOString();
  const updatedAt = new Date(Date.now() + 60_000).toISOString();
  changed(h, path, { createdAt, updatedAt });
  const before = structuredClone(h.store); const writes = h.writes.length;
  const NativeDate = Date;
  class FixedDate extends NativeDate { constructor(...args: [] | [string]) { super(args.length ? args[0]! : Date.parse(createdAt) + 60_000); } }
  globalThis.Date = FixedDate as DateConstructor;
  try {
    assertCode(await h.sessions.acceptImportSessionSource(uid, ref(session), bundle()), "session-record-invalid");
    assert.deepEqual(h.store, before); assert.equal(h.writes.length, writes);
  } finally { globalThis.Date = NativeDate; }
});

it("equal timestamp is accepted", async () => {
  const h = harness(); const session = await begin(h); const path = root(session.sessionId);
  const timestamp = new Date().toISOString();
  changed(h, path, { createdAt: timestamp, updatedAt: timestamp });
  const NativeDate = Date;
  class FixedDate extends NativeDate { constructor(...args: [] | [string]) { super(args.length ? args[0]! : timestamp); } }
  globalThis.Date = FixedDate as DateConstructor;
  try {
    const published = value(await h.sessions.acceptImportSessionSource(uid, ref(session), bundle()));
    assert.equal(published.updatedAt, timestamp);
    assert.equal(h.store.get(`${path}/state/draft`)!.updatedAt, timestamp);
    const reopened = value(await h.sessions.readImportSession(uid, ref(session)));
    assert.deepEqual(reopened.session, published); assert.deepEqual(reopened.source!.rows[0].cells, ["1", "2"]);
  } finally { globalThis.Date = NativeDate; }
});

it("later timestamp is accepted", async () => {
  const h = harness(); const session = await begin(h); const path = root(session.sessionId);
  const reservationTime = new Date(Date.now() - 60_000).toISOString();
  const publicationTime = new Date(Date.now() + 60_000).toISOString();
  changed(h, path, { createdAt: reservationTime, updatedAt: reservationTime });
  const NativeDate = Date;
  class FixedDate extends NativeDate { constructor(...args: [] | [string]) { super(args.length ? args[0]! : publicationTime); } }
  globalThis.Date = FixedDate as DateConstructor;
  try {
    const published = value(await h.sessions.acceptImportSessionSource(uid, ref(session), bundle()));
    assert.equal(published.createdAt, reservationTime); assert.equal(published.updatedAt, publicationTime);
    assert.equal(h.store.get(`${path}/state/draft`)!.updatedAt, publicationTime);
    assert.deepEqual(value(await h.sessions.readImportSession(uid, ref(session))).session, published);
  } finally { globalThis.Date = NativeDate; }
});

it("accepted replay survives backward clock", async () => {
  const h = harness(); const session = await begin(h); const source = bundle();
  const published = value(await h.sessions.acceptImportSessionSource(uid, ref(session), source));
  const writes = h.writes.length; const quota = structuredClone(h.store.get(quotaPath));
  const NativeDate = Date;
  class FixedDate extends NativeDate { constructor(...args: [] | [string]) { super(args.length ? args[0]! : Date.parse(published.updatedAt) - 60_000); } }
  globalThis.Date = FixedDate as DateConstructor;
  try {
    assert.deepEqual(value(await h.sessions.acceptImportSessionSource(uid, ref(session), source)), published);
    assert.equal(h.writes.length, writes); assert.deepEqual(h.store.get(quotaPath), quota);
    assert.deepEqual(value(await h.sessions.readImportSession(uid, ref(session))).session, published);
  } finally { globalThis.Date = NativeDate; }
});

it("22-23 corrupt, missing, reordered, extra shards and manifest mismatches fail closed", async () => {
  const h = harness(); const session = await begin(h);
  const data = bundle(`H\n${Array.from({ length: 24 }, () => "x".repeat(32000)).join("\n")}`);
  value(await h.sessions.acceptImportSessionSource(uid, ref(session), data)); const saved = structuredClone(h.store);
  const s0 = `${root(session.sessionId)}/source/00`, s1 = `${root(session.sessionId)}/source/01`;
  const mutations = [
    () => h.put(s0, undefined), () => changed(h, s0, { payload: "corrupt" }),
    () => { h.put(s0, saved.get(s1)!); h.put(s1, saved.get(s0)!); },
    () => h.put(`${root(session.sessionId)}/source/99`, saved.get(s0)!),
    () => changed(h, root(session.sessionId), { source: { ...(saved.get(root(session.sessionId))!.source as object), retainedDigest: "0".repeat(64) } }),
  ];
  for (const mutate of mutations) {
    h.store.clear(); for (const [path, doc] of saved) h.put(path, doc);
    mutate(); assert.equal((await h.sessions.readImportSession(uid, ref(session))).ok, false);
  }
});

it("24-25 caller and returned values cannot mutate durable source evidence", async () => {
  const h = harness(); const session = await begin(h); const data = bundle();
  const pending = h.sessions.acceptImportSessionSource(uid, ref(session), data);
  (data.shards[0] as { payload: string }).payload = "changed"; value(await pending);
  const first = value(await h.sessions.readImportSession(uid, ref(session))); const snapshot = structuredClone(first);
  first.session.accountId = "bad"; (first.source!.rows[0].cells as string[])[0] = "bad";
  (first.draft!.draft.entries as unknown[]).push("bad");
  assert.deepEqual(value(await h.sessions.readImportSession(uid, ref(session))), snapshot);
});

it("26-27 large accepted cell counts and lexical/BOM/Unicode evidence survive durable reopen", async () => {
  const h = harness(); const session = await begin(h);
  const headers = Array.from({ length: 128 }, (_, i) => `H${i}`).join(",");
  const rows = Array.from({ length: 2100 }, () => Array(128).fill("x").join(",")).join("\n");
  const data = bundle(`${headers}\n${rows}`); value(await h.sessions.acceptImportSessionSource(uid, ref(session), data));
  assert.ok(value(await h.sessions.readImportSession(uid, ref(session))).source!.metrics.cells > 256000);
  const second = await begin(h, 2); const text = '\ufeffA,B\r\n"one\ntwo",😀\r\n 003 ,é';
  const unicode = bundle(text); value(await h.sessions.acceptImportSessionSource(uid, ref(second), unicode));
  const source = value(await h.sessions.readImportSession(uid, ref(second))).source!;
  assert.equal(source.artifactDigest, createHash("sha256").update(new TextEncoder().encode(text)).digest("hex"));
  assert.deepEqual(source.rows.map((r) => [r.line, ...r.cells]), [[2, "one\ntwo", "😀"], [4, " 003 ", "é"]]);
});

it("30-32 account-scoped bounded lists and UID/account isolation", async () => {
  const h = harness(); const session = await accepted(h); h.seed(uid, "second"); await begin(h, 1, "second"); h.seed("other");
  const list = value(await h.sessions.listImportSessions(uid, { accountId })); assert.deepEqual(list.map((s) => s.sessionId), [session.sessionId]);
  assert.ok(h.queries.some((q) => q.path === `users/${uid}/importSessions` && q.limit === 11));
  for (const owner of [uid, "other"]) {
    const input = { accountId: owner === uid ? "second" : accountId, sessionId: session.sessionId };
    assertCode(await h.sessions.readImportSession(owner, input), "session-not-found");
    assertCode(await h.sessions.acceptImportSessionSource(owner, input, bundle()), "session-not-found");
    const removal = await h.sessions.removeImportSession(owner, { ...input, expectedRevision: 1 });
    if (owner === uid) assertCode(removal, "session-not-found"); else assert.equal(value(removal).removed, false);
  }
  for (let i = 0; i < 11; i++) {
    const id = i.toString(16).padStart(64, "0"); h.put(root(id), { ...session, sessionId: id });
  }
  assertCode(await h.sessions.listImportSessions(uid, { accountId }), "session-record-invalid");
});

it("33-38 revision fencing, atomic removal, archived access, future-state refusal, corrupt payload removal", async () => {
  const h = harness(); const session = await accepted(h);
  assert.deepEqual(await h.sessions.removeImportSession(uid, { ...ref(session), expectedRevision: 0 }), { ok: false, code: "stale-revision", currentRevision: 1 });
  const path = root(session.sessionId); const saved = structuredClone(h.store.get(path)!);
  for (const state of ["confirming", "job-linked"]) {
    changed(h, path, { state, previewDigest: "a".repeat(64), approvedJobId: "job-" + "b".repeat(64) });
    assertCode(await h.sessions.removeImportSession(uid, { ...ref(session), expectedRevision: 1 }), "session-state-conflict");
  }
  h.put(path, saved); changed(h, `${path}/source/00`, { payload: "broken" });
  changed(h, `users/${uid}/accounts/${accountId}`, { status: "archived" });
  assert.equal(value(await h.sessions.removeImportSession(uid, { ...ref(session), expectedRevision: 1 })).removed, true);
  assert.ok([...h.store.keys()].every((key) => !key.startsWith(path)));
  assert.equal(h.store.get(quotaPath)!.sessionCount, 0);
  assert.equal(value(await h.sessions.removeImportSession(uid, { ...ref(session), expectedRevision: 1 })).removed, false);
  assert.equal(h.store.get(quotaPath)!.sessionCount, 0);
});

it("39-42 deletion guards and both reservation/delete interleavings prevent orphan sessions", async () => {
  const h = harness(); const session = await begin(h);
  await assert.rejects(h.accounts.deleteAccount(uid, accountId), /Account owns import sessions/);
  value(await h.sessions.removeImportSession(uid, { ...ref(session), expectedRevision: 0 }));
  h.beforeCommit(async () => { await begin(h, 2); });
  await assert.rejects(h.accounts.deleteAccount(uid, accountId), /Account owns import sessions/);
  const remaining = value(await h.sessions.listImportSessions(uid, { accountId }));
  value(await h.sessions.removeImportSession(uid, { ...ref(remaining[0]), expectedRevision: 0 }));
  h.beforeCommit(async () => { await h.accounts.deleteAccount(uid, accountId); });
  assertCode(await h.sessions.beginImportSession(uid, { accountId, requestId: requestId(3) }), "account-not-found");
  assert.equal(h.store.has(`users/${uid}/accounts/${accountId}`), false);
  assert.equal([...h.store.keys()].filter((key) => key.startsWith(`users/${uid}/importSessions/`)).length, 0);
  h.seed(); h.put(`users/${uid}/accounts/${accountId}/financeEntries/e`, { amount: 1 });
  await assert.rejects(h.accounts.deleteAccount(uid, accountId), /subcollection/);
  h.put(`users/${uid}/accounts/${accountId}/financeEntries/e`, undefined); h.put(`users/${uid}/trades/t`, { accountId });
  await assert.rejects(h.accounts.deleteAccount(uid, accountId), /owns trades/);
  h.put(`users/${uid}/trades/t`, undefined); await h.accounts.deleteAccount(uid, accountId);
  assert.equal(h.store.has(`users/${uid}/accounts/${accountId}`), false);
});

it("43-44 quotas preserve saved mappings; draft ownership/revisions and source envelopes fail closed", async () => {
  const h = harness(); const session = await accepted(h);
  // Slice 11 validates the projected mapping inventory against the quota. Seed
  // seven identity-bound records so the original counter-preservation assertions
  // still exercise a valid inventory rather than an inconsistent counter.
  const draft = h.store.get(`${root(session.sessionId)}/state/draft`)!.draft as import("../lib/trading/import/mapping-draft.ts").ImportMappingDraft;
  for (let i = 0; i < 7; i++) {
    const content = { ownerUid: uid, label: `saved-${i}`, schema: session.source!.schema, structuralSchemaFingerprint: session.source!.fingerprint.structural, draft };
    const mappingId = savedMappingIdentity(content);
    h.put(`users/${uid}/importMappings/${mappingId}`, { version: 1, ...content, mappingId, revision: 1, createdAt: session.createdAt });
  }
  changed(h, quotaPath, { savedMappingCount: 7 });
  const another = await begin(h, 2); assert.equal(h.store.get(quotaPath)!.savedMappingCount, 7);
  value(await h.sessions.removeImportSession(uid, { ...ref(another), expectedRevision: 0 })); assert.equal(h.store.get(quotaPath)!.savedMappingCount, 7);
  const path = `${root(session.sessionId)}/state/draft`; const saved = structuredClone(h.store.get(path)!);
  for (const fields of [{ ownerUid: "other" }, { accountId: "other" }, { draftRevision: 2 }, { structuralSchemaFingerprint: "a".repeat(64) }, { authority: true }]) {
    h.put(path, { ...saved, ...fields }); assertCode(await h.sessions.readImportSession(uid, ref(session)), "session-record-invalid");
  }
});

it("expired reservations can be recreated; unexpected state and ordinal documents fail closed", async () => {
  const h = harness(); const first = await begin(h);
  const old = new Date(Date.now() - L.unacceptedReservationLifetimeMs - 1000).toISOString();
  changed(h, root(first.sessionId), { createdAt: old, updatedAt: old });
  const replaced = await begin(h); assert.equal(replaced.sessionId, first.sessionId);
  assert.notEqual(replaced.createdAt, old); assert.equal(h.store.get(quotaPath)!.sessionCount, 1);
  h.put(`${root(first.sessionId)}/state/extra`, { version: 1 });
  assertCode(await h.sessions.acceptImportSessionSource(uid, ref(first), bundle()), "session-record-invalid");
  h.put(`${root(first.sessionId)}/state/extra`, undefined);
  const published = value(await h.sessions.acceptImportSessionSource(uid, ref(first), bundle()));
  const p = `${root(first.sessionId)}/source/00`;
  changed(h, p, { ordinal: "0" });
  assertCode(await h.sessions.readImportSession(uid, ref(first)), "source-runtime-invalid");
  changed(h, p, { ordinal: 1 });
  assertCode(await h.sessions.readImportSession(uid, ref(first)), "source-integrity-invalid");
  assertCode(await h.sessions.listImportSessions(uid, { accountId }), "source-integrity-invalid");
  value(await h.sessions.removeImportSession(uid, { ...ref(published), expectedRevision: 1 }));
});

it("removal failure is atomic and competing final UID slots cannot overcount", async () => {
  const h = harness(); const first = await accepted(h); const saved = structuredClone(h.store);
  h.failure(() => { throw Error("commit unavailable"); });
  assertCode(await h.sessions.removeImportSession(uid, { ...ref(first), expectedRevision: 1 }), "session-storage-unavailable");
  assert.deepEqual(h.store, saved); h.failure(null);
  for (let i = 2; i <= 10; i++) await begin(h, i);
  h.seed(uid, "second"); for (let i = 1; i <= 9; i++) await begin(h, i, "second");
  h.seed(uid, "third");
  const results = await Promise.all(["second", "third"].map((id) => h.sessions.beginImportSession(uid, { accountId: id, requestId: requestId(10) })));
  assert.equal(results.filter((r) => r.ok).length, 1); assertCode(results.find((r) => !r.ok)!, "session-quota-exceeded");
  assert.equal(h.store.get(quotaPath)!.sessionCount, 20);
});

it("56-58 exact index additions, deny-all rules, allowed writes and frozen source hashes", async () => {
  const indexes = JSON.parse(readFileSync("firestore.indexes.json", "utf8"));
  assert.deepEqual(indexes.indexes.filter((i: { collectionGroup: string }) => i.collectionGroup === "importSessions"), [{ collectionGroup: "importSessions", queryScope: "COLLECTION", fields: [{ fieldPath: "accountId", order: "ASCENDING" }, { fieldPath: "createdAt", order: "DESCENDING" }] }]);
  for (const [collectionGroup, fieldPath] of [["source", "payload"], ["importSessions", "source"], ["state", "draft"], ["state", "assembledSpecification"], ["state", "confirmations"], ["state", "workflowAcknowledgment"], ["state", "selectedTemplate"], ["importWorkflowMeta", "sessionCountsByAccount"]]) {
    assert.ok(indexes.fieldOverrides.some((entry: { collectionGroup: string; fieldPath: string; indexes: unknown[] }) => entry.collectionGroup === collectionGroup && entry.fieldPath === fieldPath && entry.indexes.length === 0));
  }
  assert.match(readFileSync("firestore.rules", "utf8"), /allow read, write: if false;/);
  const h = harness(); const session = await accepted(h); value(await h.sessions.removeImportSession(uid, { ...ref(session), expectedRevision: 1 }));
  assert.ok(h.writes.every((path) => /^users\/owner\/(importSessions\/|importWorkflowMeta\/limits$)/.test(path)));
  const frozen = [
    // IMP-V6-FIX: intended type-only change in d2fd032 (ImportPlatformId import, optional platformId/platformRevision on ImportSessionRecord for older sessions); approved by King via Whisky, Nora's call.
    ["lib/trading/import/workflow-contract.ts", "a5ac5d4f718e9c3cd5e00c030c9209d352557068978f9c5d046d73c906c8cd7a"],
    ["lib/trading/import/mapping-draft.ts", "21c7da90b7bfd55d5790df983b7e472cb5f1d1dc00e61cd41287946705877400"],
    ["tests/import-phase-3-contract.test.ts", "9a2d8ab21604d91fabd41ec53bf0c7be199ea3daedbd4dee505a8782cbc11996"],
    ["lib/trading/import/inspection.ts", "8d21875f300399f190b41f7dc0a3604fc6410038d1aa4ade24bbb47b27a71364"],
    ["lib/trading/import/retained-source.ts", "09e4952d13ec2bd054c1eed8d2a58da3cd42313efb0c7f21b9cbb4c2c577ab25"],
    ["tests/import-phase-3-source.test.ts", "1fe69e0d37f651e738f23ee47bbf80b5925c6cdbe8e91234610f0e9792ce896d"],
  ];
  for (const [path, expected] of frozen) assert.equal(createHash("sha256").update(readFileSync(path)).digest("hex"), currentPhase6Hash(path, expected));
});

// Real bounded source fixtures: escaping grows publication JSON without exceeding
// the parser's retained cell/row/byte dimensions or modifying production limits.
function boundaryArtifact(count: number, tail = 0): RetainedImportSource {
  const rows = Array.from({ length: 64 }, (_, sourceOrdinal) => ({ sourceOrdinal, line: sourceOrdinal + 2,
    cells: ["\\".repeat(Math.floor(count / 64) + (sourceOrdinal < count % 64 ? 1 : 0))] }));
  rows[63].cells[0] += "x".repeat(tail);
  return { version: 1, parserVersion: 1, artifactDigest: "a".repeat(64), filename: "boundary.csv", originalBytes: 2097152, delimiter: ",", headers: ["H"],
    metrics: { bytes: 2097152, records: 65, cells: 65, maxColumns: 1, maxCellChars: Math.max(...rows.map((r) => r.cells[0].length)), scannedChars: 1 }, rows };
}
function publicationSize(session: ImportSessionRecord, artifact: RetainedImportSource) {
  const data = value(shardRetainedImportSource(artifact));
  const published = { ...session, state: "reviewing", source: data.manifest, draftRevision: 1 };
  const draft = { version: 1, ownerUid: uid, accountId, sessionId: session.sessionId, draftRevision: 1, structuralSchemaFingerprint: data.manifest.fingerprint.structural,
    draft: createEmptyImportMappingDraft(), assembledSpecification: null, confirmations: [], workflowAcknowledgment: null, selectedTemplate: null, updatedAt: session.updatedAt };
  const envelope = { session: { path: root(session.sessionId), data: published }, draft: { path: `${root(session.sessionId)}/state/draft`, data: draft },
    source: data.shards.map((shard) => ({ path: `${root(session.sessionId)}/source/${String(shard.ordinal).padStart(2, "0")}`, data: shard })) };
  return { size: new TextEncoder().encode(JSON.stringify(envelope)).byteLength, data };
}

it("28-29 exact 8,000,000/8,000,001-byte publication envelopes admit/refuse before writes", { timeout: 60000 }, async () => {
  const h = harness(); const session = await begin(h);
  let low = 1_950_000, high = 1_999_000, selected = low, size = 0;
  while (low <= high) {
    const mid = Math.floor((low + high) / 2); const candidate = publicationSize(session, boundaryArtifact(mid));
    if (candidate.size <= L.sourceAcceptanceTransactionBytes) { selected = mid; size = candidate.size; low = mid + 1; } else high = mid - 1;
  }
  const gap = L.sourceAcceptanceTransactionBytes - size; assert.ok(gap >= 0 && gap < 5, String(gap));
  const exact = publicationSize(session, boundaryArtifact(selected, gap)); assert.equal(exact.size, 8000000);
  const over = publicationSize(session, boundaryArtifact(selected, gap + 1)); assert.equal(over.size, 8000001);
  const before = structuredClone(h.store);
  assertCode(await h.sessions.acceptImportSessionSource(uid, ref(session), over.data), "session-resource-limit"); assert.deepEqual(h.store, before);
  value(await h.sessions.acceptImportSessionSource(uid, ref(session), exact.data));
});

it("28 oversized stored session and draft wrappers fail before any writes", async () => {
  const h = harness(); const reservation = await begin(h);
  // Accepted NFKC normalization can expand small source headers into a large
  // manifest. This bundle is source-valid before the repository document gate.
  const headers = Array.from({ length: 128 }, (_, i) => "\ufdfa".repeat(509) + String(i).padStart(3, "0"));
  const large = bundle(`${headers.join(",")}\n${Array(128).fill("x").join(",")}`);
  assert.ok(new TextEncoder().encode(JSON.stringify({ ...reservation, source: large.manifest })).byteLength > 700000);
  const beforePublication = structuredClone(h.store);
  assertCode(await h.sessions.acceptImportSessionSource(uid, ref(reservation), large), "session-resource-limit");
  assert.deepEqual(h.store, beforePublication);
  const session = value(await h.sessions.acceptImportSessionSource(uid, ref(reservation), bundle()));
  const draft = createEmptyImportMappingDraft();
  const entries = Array.from({ length: 96 }, () => ({ target: "quantity" as const,
    input: { kind: "compose" as const, operation: "join" as const,
      inputs: Array.from({ length: 8 }, (_, ordinal) => ({ ordinal, header: "x".repeat(512) })), separator: "-" },
    transforms: [], optional: false }));
  draft.entries = entries;
  let remaining = 600000 - new TextEncoder().encode(JSON.stringify(draft)).byteLength;
  for (const entry of entries) for (const column of entry.input.inputs) {
    const count = Math.min(remaining, 512); column.header = "é".repeat(count) + "x".repeat(512 - count); remaining -= count;
  }
  assert.equal(remaining, 0); assert.equal(new TextEncoder().encode(JSON.stringify(draft)).byteLength, 600000);
  assert.ok(decodeImportMappingDraft(draft).ok);
  const draftPath = `${root(session.sessionId)}/state/draft`;
  changed(h, draftPath, { draft });
  assert.ok(new TextEncoder().encode(JSON.stringify(h.store.get(draftPath))).byteLength > 600000);
  const before = h.writes.length; assertCode(await h.sessions.readImportSession(uid, ref(session)), "session-resource-limit"); assert.equal(h.writes.length, before);
});
