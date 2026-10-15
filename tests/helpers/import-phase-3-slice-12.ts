import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { runInThisContext } from "node:vm";
import * as crypto from "node:crypto";
import ts from "typescript";
import * as React from "react";
import * as jsx from "react/jsx-runtime";
import * as registry from "../../lib/trading/import/registry.ts";
import * as reconstruction from "../../lib/trading/import/reconstruct.ts";
import * as preview from "../../lib/trading/import/preview.ts";
import * as csv from "../../lib/trading/import/csv.ts";
import * as jobs from "../../lib/trading/import/jobs.ts";
import { importHarness } from "./import-firestore.ts";
import type { ImportClientPort } from "../../components/app/import/import-client-port.ts";
import type { ImportUiController, ImportUiAccount } from "../../lib/trading/import/import-ui-state.ts";
export { ok } from "./import-phase-3-slice-11.ts";
export const uiAccounts: ImportUiAccount[] = [{ id: "account", name: "Trading account", firm: null, currency: "USD", markets: ["stocks"], status: "active" }, { id: "archived", name: "Archived account", firm: null, currency: "USD", markets: ["stocks"], status: "archived" }];
export function loadUi(react: typeof React = React) {
  const cache = new Map<string, unknown>(), root = process.cwd();
  function load(name: string, parent = root): unknown {
    if (name === "react") return react; if (name === "react/jsx-runtime") return jsx;
    if (name === "next/link") return { __esModule: true, default: ({ children, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => React.createElement("a", props, children) };
    const base = name.startsWith("@/") ? resolve(root, name.slice(2)) : resolve(parent, name);
    const path = [base, `${base}.tsx`, `${base}.ts`].find(candidate => { try { return readFileSync(candidate).length > 0; } catch { return false; } });
    assert.ok(path && (path.startsWith(resolve(root, "components/app/import")) && !path.endsWith("import-client-port.ts") && !path.endsWith("TradeImportEntry.tsx") || path === resolve(root, "components/ui/Button.tsx") || path === resolve(root, "lib/cn.ts") || /lib\/trading\/(money|decimal)\.ts$/.test(path) || /lib\/trading\/import\/(import-ui-state|import-ui-labels|enrichment-contract|contract-runtime)\.ts$/.test(path)), `Unsafe UI module ${name}`);
    if (cache.has(path)) return cache.get(path); const exports = {}; cache.set(path, exports);
    const code = ts.transpileModule(readFileSync(path,"utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 } }).outputText;
    runInThisContext(`(function(exports,require){${code}\n})`, { filename: path })(exports, (next: string) => load(next, dirname(path))); return exports;
  }
  return { controller: load("@/lib/trading/import/import-ui-state") as typeof import("../../lib/trading/import/import-ui-state.ts"), components: load("@/components/app/import/GenericTradeImport") as typeof import("../../components/app/import/GenericTradeImport.tsx"), load };
}
export function loadAction(path: string, dependencies: Record<string, unknown>) {
  const exports: Record<string, (...args: unknown[]) => Promise<unknown>> = {};
  const code = ts.transpileModule(readFileSync(path,"utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  runInThisContext(`(function(exports,require){${code}\n})`, {filename:path})(exports, (name:string)=> { if(name==="@/lib/billing/access")return {requirePaidAccess:async()=>{},paidAccessRefusal:async()=>null}; assert.ok(Object.hasOwn(dependencies,name),`Unexpected action dependency ${name}`); return dependencies[name]; }); return exports;
}
export function realPort(h = importHarness(), uid = "owner"): { h: ReturnType<typeof importHarness>; port: ImportClientPort; calls: {method:string;args:unknown[]}[] } {
  const calls: {method:string;args:unknown[]}[] = [];
  const action = loadAction("app/app/trades/import/actions.ts", { "node:crypto": crypto, "next/cache": { revalidatePath() {} }, "next/navigation": { redirect() { throw new Error("redirect"); } }, "@/lib/auth/session": { getSessionUser: async () => ({uid}) }, "@/lib/firestore/accounts": h.accounts, "@/lib/firestore/imports": h.imports, "@/lib/firestore/preferences": { getImportTimezone: async () => null, setImportTimezone: async () => {} }, "@/lib/trading/import/registry": registry, "@/lib/trading/import/reconstruct": reconstruction, "@/lib/trading/import/preview": preview, "@/lib/trading/import/csv": csv, "@/lib/trading/import/jobs": jobs, "@/lib/firestore/import-jobs": h.jobs });
  const w=h.workflow, p=h.previewWorkflow, m=h.mappingWorkflow, a=h.handoffWorkflow;
  const raw:ImportClientPort={
    begin:(accountId,requestId)=>w.beginImportSessionForUser(uid,{accountId,requestId}),upload:(accountId,sessionId,form)=>w.acceptImportUploadForUser(uid,{accountId,sessionId},form),get:(accountId,sessionId)=>w.getImportSessionForUser(uid,{accountId,sessionId}),list:accountId=>w.listImportSessionsForUser(uid,{accountId}),remove:(accountId,sessionId,expectedRevision)=>w.removeImportSessionForUser(uid,{accountId,sessionId,expectedRevision}),review:(accountId,sessionId)=>w.getImportSessionReviewForUser(uid,{accountId,sessionId}),edit:(accountId,sessionId,command)=>w.applyImportSessionReviewForUser(uid,{accountId,sessionId,command}),inspect:input=>h.inspectionWorkflow.getImportSessionInspectionForUser(uid,input),recoverPreview:input=>h.recoveryWorkflow.getImportSessionPreviewRecoveryForUser(uid,input),buildPreview:input=>p.buildImportSessionPreviewForUser(uid,input),readPreview:input=>p.readImportSessionPreviewForUser(uid,input),previewPage:input=>p.readImportSessionPreviewPageForUser(uid,input),returnToReview:input=>p.returnImportSessionToReviewForUser(uid,input),saveMapping:input=>m.saveImportMappingForUser(uid,input),readMapping:input=>m.readImportMappingForUser(uid,input),listMappings:input=>m.listImportMappingsForUser(uid,input),removeMapping:input=>m.removeImportMappingForUser(uid,input),applyMapping:input=>m.applyImportMappingForUser(uid,input),approve:input=>a.approveImportSessionPreviewForUser(uid,input),handoff:input=>a.readImportSessionHandoffForUser(uid,input),resume:async(accountId,jobId)=>{ const form=new FormData();form.set("intent","resume");form.set("accountId",accountId);form.set("jobId",jobId); return await action.importAction!(preview.EMPTY_IMPORT_STATE,form) as Awaited<ReturnType<ImportClientPort["resume"]>>; }
  };
  const port=Object.fromEntries(Object.entries(raw).map(([method, fn])=>[method, (...args:unknown[])=> { calls.push({method,args});return (fn as (...args:unknown[])=>unknown)(...args); }])) as unknown as ImportClientPort;
  return {h,port,calls};
}
export function controllerFor(port:ImportClientPort, sessionId="", accounts=uiAccounts):ImportUiController { const {ImportUiController}=loadUi().controller; return new ImportUiController(port,accounts,{mode:"generic",accountId:"account",sessionId},undefined,()=>"00000000-0000-4000-8000-000000000012"); }
export async function configureDraft(c:ImportUiController,draft:import("../../lib/trading/import/mapping-draft.ts").ImportMappingDraft) {
  for(const entry of draft.entries)await c.edit({version:1,kind:"set-entry",entry});
  await c.edit({version:1,kind:"set-action",value:draft.action});await c.edit({version:1,kind:"set-time",value:draft.time});await c.edit({version:1,kind:"set-currency",value:draft.currency});await c.edit({version:1,kind:"set-fee-semantics",value:draft.feeSemantics});await c.edit({version:1,kind:"set-financial-semantics",value:draft.financialSemantics});await c.edit({version:1,kind:"set-workflow-context",value:draft.workflowContext});
  assert.equal(c.getSnapshot().error,null);
}
export async function confirmDraft(c:ImportUiController) { for(const request of c.getSnapshot().review!.report.review.evaluation.confirmationRequests)await c.confirm(request,"accept"); assert.equal(c.getSnapshot().review!.report.review.evaluation.readiness,"executable-mapping"); }
