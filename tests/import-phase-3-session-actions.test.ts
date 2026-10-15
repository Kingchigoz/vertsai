import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { it } from "node:test";
import { runInThisContext } from "node:vm";
import ts from "typescript";
import { importHarness } from "./helpers/import-firestore.ts";
import type { ImportSessionResult } from "../lib/trading/import/session-contract.ts";

function value<T>(result: ImportSessionResult<T>): T { if (!result.ok) assert.fail(JSON.stringify(result)); return result.value; }
function form(text: string | Uint8Array = "A,B\n1,2", delimiter = ",") {
  const result = new FormData(); result.set("file", new File([typeof text === "string" ? text : new Uint8Array(text)], "input.csv"));
  result.set("delimiter", delimiter); result.set("headerConfirmed", "true"); return result;
}
function setup() {
  const h = importHarness(); h.seed(); let user: { uid: string } | null = { uid: "owner" }; let serviceCalls = 0;
  const exports = {};
  const code = ts.transpileModule(readFileSync("app/app/trades/import/workflow-actions.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const workflow = h.workflow;
  const bindings = {
    "@/lib/auth/session": { getSessionUser: async () => user },
    "@/lib/billing/access": {requirePaidAccess:async()=>{},paidAccessRefusal:async()=>null},
    "@/lib/server/import-workflow": Object.fromEntries(Object.entries(workflow).map(([key, fn]) => [key, (...args: unknown[]) => { serviceCalls++; return (fn as (...args: unknown[]) => unknown)(...args); }])),
  };
  const load = (key: string) => { assert.ok(Object.hasOwn(bindings, key), key); return bindings[key as keyof typeof bindings]; };
  runInThisContext(`(function(exports, require) {${code}\n})`)(exports, load);
  return { h, actions: exports as typeof import("../app/app/trades/import/workflow-actions.ts"), setUser(next: typeof user) { user = next; }, calls: () => serviceCalls };
}
const requestId = "00000000-0000-4000-8000-000000000001";

it("45 unauthenticated callers never invoke any service", async () => {
  const t = setup(); t.setUser(null);
  const a = t.actions;
  for (const result of await Promise.all([a.beginImportSessionAction("account", requestId), a.acceptImportUploadAction("account", "a".repeat(64), form()),
    a.getImportSessionAction("account", "a".repeat(64)), a.listImportSessionsAction("account"), a.removeImportSessionAction("account", "a".repeat(64), 0)])) {
    assert.deepEqual(result, { ok: false, code: "unauthenticated" });
  }
  assert.equal(t.calls(), 0); assert.equal(t.h.writes.length, 0);
});

it("46-49 and 53 FormData is exact, authenticated UID wins, and each accepted delimiter is used", async () => {
  const t = setup(); const session = value(await t.actions.beginImportSessionAction("account", requestId));
  const cases: FormData[] = [];
  for (const key of ["file", "delimiter", "headerConfirmed"]) {
    const missing = form(); missing.delete(key); cases.push(missing);
    const duplicate = form(); duplicate.append(key, duplicate.get(key)!); cases.push(duplicate);
  }
  for (const [key, v] of [["headerConfirmed", "false"], ["delimiter", ":"], ["uid", "other"], ["source", "{}"], ["bundle", "{}"], ["file", "fake"]]) {
    const bad = form(); bad.set(key, v); cases.push(bad);
  }
  const before = t.h.writes.length;
  for (const bad of cases) assert.deepEqual(await t.actions.acceptImportUploadAction("account", session.sessionId, bad), { ok: false, code: "session-request-invalid" });
  assert.equal(t.h.writes.length, before);
  t.h.seed("other"); t.setUser({ uid: "other" });
  assert.deepEqual(await t.actions.getImportSessionAction("account", session.sessionId), { ok: false, code: "session-not-found" });
  t.setUser({ uid: "owner" });
  for (const [i, delimiter] of [",", ";", "\t", "|", "auto"].entries()) {
    const s = value(await t.actions.beginImportSessionAction("account", requestId.slice(0, -1) + String(i + 2)));
    const separator = delimiter === "auto" ? "," : delimiter;
    value(await t.actions.acceptImportUploadAction("account", s.sessionId, form(`H${separator}J\nx${separator}y`, delimiter)));
    const loaded = value(await t.h.sessions.readImportSession("owner", { accountId: "account", sessionId: s.sessionId }));
    assert.equal(loaded.source!.delimiter, separator); assert.deepEqual(loaded.source!.rows[0].cells, ["x", "y"]);
  }
});

it("50 exact file bytes, empty file and oversized input stop before publication", async () => {
  const t = setup(); const s = value(await t.actions.beginImportSessionAction("account", requestId));
  assert.deepEqual(await t.actions.acceptImportUploadAction("account", s.sessionId, form("")), { ok: false, code: "session-request-invalid" });
  const rows = Array.from({ length: 64 }, () => "é".repeat(16384)); rows[0] = "é".repeat(16352);
  const over = `H\n${rows.join("\n")}`; rows[0] = "x" + rows[0].slice(1); const exact = `H\n${rows.join("\n")}`;
  assert.equal(new TextEncoder().encode(exact).byteLength, 2097152); assert.equal(new TextEncoder().encode(over).byteLength, 2097153);
  assert.deepEqual(await t.actions.acceptImportUploadAction("account", s.sessionId, form(over)), { ok: false, code: "source-resource-limit" });
  value(await t.actions.acceptImportUploadAction("account", s.sessionId, form(exact)));
});

it("51-52 strict UTF-8 rejects malformed bytes and retains the original BOM digest", async () => {
  const t = setup(); const s = value(await t.actions.beginImportSessionAction("account", requestId));
  assert.deepEqual(await t.actions.acceptImportUploadAction("account", s.sessionId, form(new Uint8Array([72, 10, 0xc3, 0x28]))), { ok: false, code: "source-csv-invalid", reason: "invalid-text", line: null });
  const text = "\ufeffH\nx";
  const accepted = value(await t.actions.acceptImportUploadAction("account", s.sessionId, form(text)));
  assert.equal(accepted.artifactDigest, createHash("sha256").update(new TextEncoder().encode(text)).digest("hex"));
});

it("54 storage failures reveal only safe codes and leave reservation unaccepted", async () => {
  const t = setup(); const s = value(await t.actions.beginImportSessionAction("account", requestId));
  t.h.failure(() => { throw Error("secret.csv row contents credentials"); });
  const result = await t.actions.acceptImportUploadAction("account", s.sessionId, form());
  assert.deepEqual(result, { ok: false, code: "session-storage-unavailable" });
  assert.equal(t.h.store.get(`users/owner/importSessions/${s.sessionId}`)!.state, "awaiting-upload");
});

it("55 compact action responses reopen without raw file, expose no readiness and support removal", async () => {
  const t = setup(); const s = value(await t.actions.beginImportSessionAction("account", requestId));
  assert.equal(s.reservationExpiresAt, new Date(Date.parse(s.createdAt) + 86400000).toISOString());
  const published = value(await t.actions.acceptImportUploadAction("account", s.sessionId, form()));
  assert.deepEqual(Object.keys(published).sort(), ["version", "sessionId", "accountId", "state", "mode", "createdAt", "updatedAt", "draftRevision", "reservationExpiresAt", "filename", "originalBytes", "rowCount", "columnCount", "artifactDigest", "structuralSchemaFingerprint"].sort());
  assert.equal(published.reservationExpiresAt, null); assert.equal(published.rowCount, 1); assert.equal(published.columnCount, 2);
  assert.deepEqual(value(await t.actions.getImportSessionAction("account", s.sessionId)), published);
  assert.deepEqual(value(await t.actions.listImportSessionsAction("account")), [published]);
  assert.equal(value(await t.actions.removeImportSessionAction("account", s.sessionId, 1)).removed, true);
});

it("ownership is checked before reading upload bytes; archived accepted sessions remain readable", async () => {
  const t = setup(); const s = value(await t.actions.beginImportSessionAction("account", requestId));
  const accepted = value(await t.actions.acceptImportUploadAction("account", s.sessionId, form()));
  const p = "users/owner/accounts/account";
  t.h.put(p, { ...t.h.store.get(p)!, status: "archived" });
  assert.deepEqual(value(await t.actions.getImportSessionAction("account", s.sessionId)), accepted);
  const upload = form(); let reads = 0;
  Object.defineProperty(upload.get("file")!, "arrayBuffer", { value() { reads++; throw Error("must not read"); } });
  assert.deepEqual(await t.actions.acceptImportUploadAction("account", s.sessionId, upload), { ok: false, code: "account-inactive" });
  assert.equal(reads, 0);
  assert.deepEqual(await t.actions.acceptImportUploadAction("account", "a".repeat(64), upload), { ok: false, code: "session-not-found" });
  assert.equal(reads, 0);
  assert.equal(value(await t.actions.removeImportSessionAction("account", s.sessionId, 1)).removed, true);
});
