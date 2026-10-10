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
  const queries: { path: string; limit: number; select?:readonly string[] }[] = [];
  const transactions:{writes:number;bytes:number}[]=[];
  let inject: ((paths: string[]) => void) | null = null;
  let beforeCommit: (() => void | Promise<void>) | null = null;
  let afterCommit: ((paths:string[]) => void | Promise<void>) | null = null;
  let conflicts = 0;
  let onRead: ((path: string) => void) | null = null;
  const field = (data: Data, key: string): unknown => key.split(".").reduce<unknown>((value, part) => value && typeof value === "object" ? (value as Data)[part] : undefined, data);
  function put(path: string, data: Data | undefined) {
    // Firestore map key ordering must not affect a persisted plan's digest.
    if (data) store.set(path, JSON.parse(JSON.stringify(data, (_key, value) => value && typeof value === "object" && !Array.isArray(value) ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, value[key]])) : value))); else store.delete(path);
    for (const key of [path, dirname(path)]) versions.set(key, (versions.get(key) ?? 0) + 1);
  }
  function ref(path: string, filters: [string, string, unknown][] = [], take = Infinity, after: unknown[] | null = null, order = "__name__", direction: "asc" | "desc" = "asc", projection:readonly string[]|null=null, orders:readonly [string,"asc"|"desc"][]=[] ) {
    const snapshot = (p: string) => {
      const raw = structuredClone(store.get(p));
      const value = raw && projection ? Object.fromEntries(projection.filter(key=>Object.hasOwn(raw,key)).map(key=>[key,raw[key]])) : raw;
      return { id: p.split("/").at(-1)!, exists: value !== undefined, get: (key:string) => value ? field(value,key) : undefined, data: () => structuredClone(value), ref: ref(p) };
    };
    return {
      path, id: path.split("/").at(-1)!,
      collection: (name: string) => ref(`${path}/${name}`),
      doc: (id: string = crypto.randomUUID()) => ref(`${path}/${id}`),
      where: (field: string, op: string, value: unknown) => { assert.ok(["==","!=","in","<=",">=","<",">"].includes(op)); return ref(path, [...filters, [field, op, value]], take, after, order, direction, projection,orders); },
      orderBy: (field: string, nextDirection: "asc" | "desc" = "asc") => ref(path, filters, take, after, field, nextDirection, projection,[...orders,[field,nextDirection]]),
      select: (...fields:string[]) => ref(path,filters,take,after,order,direction,fields,orders),
      limit: (n: number) => ref(path, filters, n, after, order, direction, projection,orders),
      startAfter: (...cursor: (string | { id: string })[]) => ref(path, filters, take, cursor.map(value=>typeof value==="string"?value:value.id), order, direction, projection,orders),
      async listCollections() {
        const names = new Set([...store.keys()].filter((key) => key.startsWith(path + "/")).map((key) => key.slice(path.length + 1).split("/")[0]));
        return [...names].map((name) => ref(`${path}/${name}`));
      },
      count() {
        return { path, get: async () => {
          const result = await ref(path, filters, take, after, order, direction,projection,orders).get();
          assert.ok("docs" in result);
          return { data: () => ({ count: result.docs.length }) };
        } };
      },
      aggregate(fields: Record<string,{kind:string;field?:string}>) {
        return { get: async () => {
          const result = await ref(path, filters, take, after, order, direction,projection,orders).get();
          assert.ok("docs" in result);
          const data:Record<string,number> = Object.fromEntries(Object.entries(fields).map(([name,spec]) => [name,spec.kind==="count"?result.docs.length:result.docs.reduce((sum,doc)=>{const value=doc.get(spec.field!);return sum+(typeof value==="number"?value:0);},0)]));
          return { data: () => data };
        }};
      },
      async get() {
        reads.push(path);
        onRead?.(path);
        if (path.split("/").length % 2 === 0) return snapshot(path);
        queries.push({ path, limit: take, ...(projection?{select:projection}:{}) });
        const comparisons=orders.length?orders:[[order,direction] as [string,"asc"|"desc"]];
        const fieldValue=(p:string,d:Data,key:string)=>key==="__name__"?p.split("/").at(-1)!:field(d,key);
        const valueCompare=(a:unknown,b:unknown)=>typeof a==="number"&&typeof b==="number"?a-b:String(a).localeCompare(String(b));
        const compare=(leftPath:string,left:Data,rightPath:string,right:Data)=>{for(const [key,dir] of comparisons){const c=valueCompare(fieldValue(leftPath,left,key),fieldValue(rightPath,right,key));if(c)return dir==="desc"?-c:c;}return 0;};
        const past=(p:string,d:Data)=>{if(!after)return true;if(after.length===1&&comparisons.length>1)return p.split("/").at(-1)!>String(after[0]);for(let i=0;i<comparisons.length;i++){const [key,dir]=comparisons[i]!;const c=valueCompare(fieldValue(p,d,key),after[i]);if(c)return dir==="desc"?c<0:c>0;}return false;};
        const matches=(d:Data,k:string,op:string,v:unknown)=>op==="!="?field(d,k)!==undefined&&field(d,k)!==null&&field(d,k)!==v:op==="in"?Array.isArray(v)&&v.includes(field(d,k)):op==="=="?field(d,k)===v:op==="<="?valueCompare(field(d,k),v)<=0:op===">="?valueCompare(field(d,k),v)>=0:op==="<"?valueCompare(field(d,k),v)<0:valueCompare(field(d,k),v)>0;
        const docs=[...store.entries()].filter(([p,d])=>dirname(p)===path&&filters.every(([k,op,v])=>matches(d,k,op,v))).sort(([lp,l],[rp,r])=>compare(lp,l,rp,r)).filter(([p,d])=>past(p,d)).slice(0,take).map(([p])=>snapshot(p));
        return { empty: docs.length === 0, docs, size: docs.length };
      },
    };
  }
  type Ref = ReturnType<typeof ref>;
  const db = {
    collection: (name: string) => ref(name),
    getAll: (...targets: Ref[]) => Promise.all(targets.map(target => target.get())),
    batch() {
      const pending:{target:Ref;data?:Data;kind:"set"|"delete"}[]=[];
      return {set(target:Ref,data:Data){pending.push({target,data,kind:"set"});},delete(target:Ref){pending.push({target,kind:"delete"});},async commit(){inject?.(pending.map(p=>p.target.path));for(const p of pending){put(p.target.path,p.kind==="delete"?undefined:p.data);writes.push(p.target.path);}pending.length=0;}};
    },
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
        transactions.push({writes:pending.length,bytes:Buffer.byteLength(JSON.stringify(pending))});
        for (const item of pending) {
          if (item.kind === "create") assert.equal(store.has(item.path), false, "create must not overwrite");
          if (item.kind === "update") assert.equal(store.has(item.path), true, "update requires document");
        }
        for (const item of pending) {
          put(item.path, item.kind === "delete" ? undefined : item.kind === "update" ? { ...store.get(item.path), ...item.data } : item.data);
          writes.push(item.path);
        }
        if(pending.length){const completed=afterCommit;afterCommit=null;await completed?.(pending.map(p=>p.path));}
        return result;
      }
      throw new Error("Transaction retry budget exhausted");
    },
  };
  const modules = new Map<string, unknown>();
  function load(name: string, parent = root): unknown {
    if (name === "server-only") return {};
    if (name === "node:crypto") return crypto;
    if (name === "firebase-admin/firestore") return { FieldPath: { documentId: () => "__name__" }, AggregateField: { count: () => ({kind:"count"}), sum: (field:string) => ({kind:"sum",field}) } };
    const path = name.startsWith("@/") ? resolve(root, name.slice(2) + ".ts") : resolve(parent, name.endsWith(".ts") ? name : name + ".ts");
    if (path === resolve(root, "lib/firestore/coach-handoff.ts")) return {resolveHandoff(){assert.fail("Handoff subjects are outside this isolated financial context control");},handoffSheet(){assert.fail("Handoff subjects are outside this isolated financial context control");}};
    if (path === resolve(root, "lib/firestore/admin.ts")) return { getAdminDb: () => db };
    assert.ok(path.startsWith(resolve(root, "lib") + "/"), `Unexpected module ${name}`);
    if (modules.has(path)) return modules.get(path);
    const exports = {};
    modules.set(path, exports);
    const code = ts.transpileModule(readFileSync(path, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
    const evaluate = runInThisContext(`(function(exports, require, console) {${code}\n})`, { filename: path });
    evaluate(exports, (next: string) => load(next, dirname(path)), { error() {}, info() {} });
    return exports;
  }
  return { store, reads, writes, queries, transactions, put, onRead(fn: typeof onRead) { onRead=fn; }, failure(fn: typeof inject) { inject = fn; }, conflicts: () => conflicts,
    afterCommit(fn: (paths:string[]) => void | Promise<void>) { afterCommit=fn; },
    beforeCommit(fn: () => void | Promise<void>) { beforeCommit = fn; },
    seed(uid = "owner", accountId = "account") { put(`users/${uid}/accounts/${accountId}`, testAccount); },
    imports: load("@/lib/firestore/imports") as typeof import("../../lib/firestore/imports.ts"),
    jobs: load("@/lib/firestore/import-jobs") as typeof import("../../lib/firestore/import-jobs.ts"),
    coverage: load("@/lib/firestore/import-coverage") as typeof import("../../lib/firestore/import-coverage.ts"),
    trades: load("@/lib/firestore/trades") as typeof import("../../lib/firestore/trades.ts"),
    get accountDays(){return load("@/lib/firestore/account-days") as typeof import("../../lib/firestore/account-days.ts");},
    get coachContext(){return load("@/lib/firestore/coach-context") as typeof import("../../lib/firestore/coach-context.ts");},
    get coachMemory(){return load("@/lib/firestore/coach-memory") as typeof import("../../lib/firestore/coach-memory.ts");},
    get financialGroups(){return load("@/lib/firestore/import-financial-groups") as typeof import("../../lib/firestore/import-financial-groups.ts");},
    get calendarMonth(){return load("@/lib/firestore/calendar-month") as typeof import("../../lib/firestore/calendar-month.ts");},
    get accountAnalytics(){return load("@/lib/firestore/account-analytics") as typeof import("../../lib/firestore/account-analytics.ts");},
    get insights(){return load("@/lib/insights/store") as typeof import("../../lib/insights/store.ts");},
    get workerControl(){return load("@/lib/firestore/import-worker-control") as typeof import("../../lib/firestore/import-worker-control.ts");},
    get workerQueue(){return load("@/lib/firestore/import-worker-queue") as typeof import("../../lib/firestore/import-worker-queue.ts");},
    get worker(){return load("@/lib/server/import-worker") as typeof import("../../lib/server/import-worker.ts");},
    get progress(){return load("@/lib/firestore/import-job-progress") as typeof import("../../lib/firestore/import-job-progress.ts");},
    get retention(){return load("@/lib/firestore/import-source-retention") as typeof import("../../lib/firestore/import-source-retention.ts");},
    get jobHandoff() { return load("@/lib/firestore/import-job-handoff") as typeof import("../../lib/firestore/import-job-handoff.ts"); },
    get mappings() { return load("@/lib/firestore/import-mappings") as typeof import("../../lib/firestore/import-mappings.ts"); },
    get mappingWorkflow() { return load("@/lib/server/import-mappings") as typeof import("../../lib/server/import-mappings.ts"); },
    get handoffWorkflow() { return load("@/lib/server/import-handoff") as typeof import("../../lib/server/import-handoff.ts"); },
    get sessions() { return load("@/lib/firestore/import-sessions") as typeof import("../../lib/firestore/import-sessions.ts"); },
    get accounts() { return load("@/lib/firestore/accounts") as typeof import("../../lib/firestore/accounts.ts"); },
    get previewWorkflow() { return load("@/lib/server/import-preview") as typeof import("../../lib/server/import-preview.ts"); },
    get inspectionWorkflow() { return load("@/lib/server/import-inspection") as typeof import("../../lib/server/import-inspection.ts"); },
    get recoveryWorkflow() { return load("@/lib/server/import-preview-recovery") as typeof import("../../lib/server/import-preview-recovery.ts"); },
    get workflow() { return load("@/lib/server/import-workflow") as typeof import("../../lib/server/import-workflow.ts"); },
  };
}
