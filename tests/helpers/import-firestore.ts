import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { runInThisContext } from "node:vm";
import * as crypto from "node:crypto";
import ts from "typescript";

type Data = Record<string, unknown>;
export const testAccount = { name: "Test", category: "cash", capitalKind: "cash", markets: ["stocks"], currency: "USD", status: "active", broker: null, startingBalanceMinor: null, propFirm: null, accountSizeMinor: null, phase: null, lineageId: "account", sourceAccountId: null, timezone: "America/New_York", dayBoundaryMinutes: 0, rules: null, externalIds: [], createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z" };

/** Optimistic transaction emulator: read versions, atomic staged writes, conflict retries,
 * query phantom detection and injected failures. All production repositories run unchanged.
 */
export function importHarness() {
  const root = fileURLToPath(new URL("../../", import.meta.url));
  const store = new Map<string, Data>(), versions = new Map<string, number>();
  const reads: string[] = [], writes: string[] = [];
  const queries: { path: string; limit: number }[] = [];
  let inject: ((paths: string[]) => void) | null = null;
  let beforeCommit: (() => void | Promise<void>) | null = null;
  let conflicts = 0;
  function put(path: string, data: Data | undefined) {
    // Firestore map key ordering must not affect a persisted plan's digest.
    if (data) store.set(path, JSON.parse(JSON.stringify(data, (_key, value) => value && typeof value === "object" && !Array.isArray(value) ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, value[key]])) : value))); else store.delete(path);
    for (const key of [path, dirname(path)]) versions.set(key, (versions.get(key) ?? 0) + 1);
  }
  function ref(path: string, filters: [string, string, unknown][] = [], take = Infinity, after: string | null = null, order = "__name__", direction: "asc" | "desc" = "asc") {
    const snapshot = (p: string) => {
      const value = structuredClone(store.get(p));
      return { id: p.split("/").at(-1)!, exists: value !== undefined, data: () => structuredClone(value), ref: ref(p) };
    };
    return {
      path, id: path.split("/").at(-1)!,
      collection: (name: string) => ref(`${path}/${name}`),
      doc: (id: string = crypto.randomUUID()) => ref(`${path}/${id}`),
      where: (field: string, op: string, value: unknown) => { assert.ok(op === "==" || op === "in"); return ref(path, [...filters, [field, op, value]], take, after, order, direction); },
      orderBy: (field: string, nextDirection: "asc" | "desc" = "asc") => ref(path, filters, take, after, field, nextDirection),
      limit: (n: number) => ref(path, filters, n, after, order, direction),
      startAfter: (cursor: string | { id: string }) => ref(path, filters, take, typeof cursor === "string" ? cursor : cursor.id, order, direction),
      async listCollections() {
        const names = new Set([...store.keys()].filter((key) => key.startsWith(path + "/")).map((key) => key.slice(path.length + 1).split("/")[0]));
        return [...names].map((name) => ref(`${path}/${name}`));
      },
      count() {
        return { path, get: async () => {
          const result = await ref(path, filters, take, after, order, direction).get();
          assert.ok("docs" in result);
          return { data: () => ({ count: result.docs.length }) };
        } };
      },
      async get() {
        reads.push(path);
        if (path.split("/").length % 2 === 0) return snapshot(path);
        queries.push({ path, limit: take });
        const docs = [...store.entries()].filter(([p, d]) => dirname(p) === path && filters.every(([k, op, v]) => op === "in" ? Array.isArray(v) && v.includes(d[k]) : d[k] === v)).sort(([leftPath, left], [rightPath, right]) => {
          const leftValue = order === "__name__" ? leftPath : left[order];
          const rightValue = order === "__name__" ? rightPath : right[order];
          const compared = String(leftValue).localeCompare(String(rightValue));
          return direction === "desc" ? -compared : compared;
        }).filter(([p]) => !after || p.split("/").at(-1)! > after).slice(0, take).map(([p]) => snapshot(p));
        return { empty: docs.length === 0, docs, size: docs.length };
      },
    };
  }
  type Ref = ReturnType<typeof ref>;
  const db = {
    collection: (name: string) => ref(name),
    async runTransaction<T>(callback: (tx: unknown) => Promise<T>): Promise<T> {
      // The installed Firestore SDK defaults to five transaction attempts. Matching it
      // here keeps a contention bug from passing only because the harness is unusually patient.
      for (let retry = 0; retry < 5; retry++) {
        const observed = new Map<string, number>();
        const pending: { path: string; data?: Data; kind: string }[] = [];
        const tx = {
          async get(target: Pick<Ref, "path"> & { get(): Promise<unknown> }) {
            assert.equal(pending.length, 0, "Firestore reads must precede writes");
            observed.set(target.path, versions.get(target.path) ?? 0);
            return target.get();
          },
          create(target: Ref, data: Data) { pending.push({ path: target.path, data, kind: "create" }); },
          set(target: Ref, data: Data, options?: { merge: boolean }) { pending.push({ path: target.path, data, kind: options?.merge ? "update" : "set" }); },
          update(target: Ref, data: Data) { pending.push({ path: target.path, data, kind: "update" }); },
          delete(target: Ref) { pending.push({ path: target.path, kind: "delete" }); },
        };
        let result: T;
        try { result = await callback(tx); } catch (error) {
          if ([...observed].some(([path, v]) => (versions.get(path) ?? 0) !== v)) { conflicts++; continue; }
          throw error;
        }
        const interleave = beforeCommit;
        beforeCommit = null;
        await interleave?.();
        if ([...observed].some(([path, v]) => (versions.get(path) ?? 0) !== v)) { conflicts++; continue; }
        inject?.(pending.map((p) => p.path));
        for (const item of pending) {
          if (item.kind === "create") assert.equal(store.has(item.path), false, "create must not overwrite");
          if (item.kind === "update") assert.equal(store.has(item.path), true, "update requires document");
        }
        for (const item of pending) {
          put(item.path, item.kind === "delete" ? undefined : item.kind === "update" ? { ...store.get(item.path), ...item.data } : item.data);
          writes.push(item.path);
        }
        return result;
      }
      throw new Error("Transaction retry budget exhausted");
    },
  };
  const modules = new Map<string, unknown>();
  function load(name: string, parent = root): unknown {
    if (name === "server-only") return {};
    if (name === "node:crypto") return crypto;
    if (name === "firebase-admin/firestore") return { FieldPath: { documentId: () => "__name__" }, AggregateField: { count: () => ({}), sum: () => ({}) } };
    const path = name.startsWith("@/") ? resolve(root, name.slice(2) + ".ts") : resolve(parent, name.endsWith(".ts") ? name : name + ".ts");
    if (path === resolve(root, "lib/firestore/admin.ts")) return { getAdminDb: () => db };
    assert.ok(path.startsWith(resolve(root, "lib") + "/"), `Unexpected module ${name}`);
    if (modules.has(path)) return modules.get(path);
    const exports = {};
    modules.set(path, exports);
    const code = ts.transpileModule(readFileSync(path, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
    const evaluate = runInThisContext(`(function(exports, require, console) {${code}\n})`, { filename: path });
    evaluate(exports, (next: string) => load(next, dirname(path)), { error() {} });
    return exports;
  }
  return { store, reads, writes, queries, put, failure(fn: typeof inject) { inject = fn; }, conflicts: () => conflicts,
    beforeCommit(fn: () => void | Promise<void>) { beforeCommit = fn; },
    seed(uid = "owner", accountId = "account") { put(`users/${uid}/accounts/${accountId}`, testAccount); },
    imports: load("@/lib/firestore/imports") as typeof import("../../lib/firestore/imports.ts"),
    jobs: load("@/lib/firestore/import-jobs") as typeof import("../../lib/firestore/import-jobs.ts"),
    coverage: load("@/lib/firestore/import-coverage") as typeof import("../../lib/firestore/import-coverage.ts"),
    trades: load("@/lib/firestore/trades") as typeof import("../../lib/firestore/trades.ts"),
    get sessions() { return load("@/lib/firestore/import-sessions") as typeof import("../../lib/firestore/import-sessions.ts"); },
    get accounts() { return load("@/lib/firestore/accounts") as typeof import("../../lib/firestore/accounts.ts"); },
    get previewWorkflow() { return load("@/lib/server/import-preview") as typeof import("../../lib/server/import-preview.ts"); },
    get workflow() { return load("@/lib/server/import-workflow") as typeof import("../../lib/server/import-workflow.ts"); },
  };
}
