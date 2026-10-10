"use client";
import {useRouter} from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore, type ComponentProps } from "react";
import { TradeImport } from "@/components/app/TradeImport";
import { ImportUiController, importUiHints, type ImportUiAccount, type ImportUiHints } from "@/lib/trading/import/import-ui-state";
import {ImportJobHistory} from "./ImportJobHistory";
import { GenericTradeImport } from "./GenericTradeImport";
import { createProductionImportPort } from "./import-client-port";
import { Field, inputClass } from "./ImportFields";
export function TradeImportEntry({ ownedAccounts, initialHints, workerEnabled=false, ...legacy }: ComponentProps<typeof TradeImport> & { ownedAccounts: ImportUiAccount[]; initialHints: ImportUiHints;workerEnabled?:boolean }) {
  const [controller] = useState(() => new ImportUiController(createProductionImportPort(), ownedAccounts, initialHints, hints => {
    const url = new URL(window.location.href); url.search = ""; url.searchParams.set("mode", hints.mode);
    if (hints.accountId) url.searchParams.set("account", hints.accountId);
    if(hints.jobId)url.searchParams.set("job",hints.jobId);
    if (hints.sessionId) url.searchParams.set("session", hints.sessionId);
    if (url.href !== window.location.href) window.history.pushState(null, "", `${url.pathname}${url.search}`);
  }));
  const router=useRouter(),refreshed=useRef<string|null>(null);
  const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  useEffect(()=>{if(state.progress?.state==="completed"&&refreshed.current!==state.progress.jobId){refreshed.current=state.progress.jobId;router.refresh();}},[state.progress,router]);
  useEffect(() => { void controller.initialize(); const popstate = () => { const query = new URLSearchParams(window.location.search); void controller.select(importUiHints(Object.fromEntries([...new Set(query.keys())].map(key => [key, query.getAll(key).length === 1 ? query.get(key) : query.getAll(key)])), ownedAccounts)); }; window.addEventListener("popstate", popstate); return () => { window.removeEventListener("popstate", popstate); controller.invalidate(); }; }, [controller, ownedAccounts]);
  return <div className="mx-auto w-full min-w-0 max-w-5xl space-y-8"><header className="space-y-3"><p className="text-small text-muted">Trades / Import</p><h1 className="text-display-sm font-medium tracking-tight">Import trades</h1><p className="max-w-prose text-body text-muted">Save a CSV, review its meanings, then approve a current preview.</p>{!workerEnabled&&<p className="text-small text-muted">Background processing is unavailable until its worker is deployed. Explicit continuation remains available.</p>}</header><Field label="Import mode"><select className={inputClass} value={state.mode} onChange={event => void controller.select({ mode: event.target.value === "ttp" ? "ttp" : "generic", accountId: state.accountId, sessionId: "" })}><option value="generic">Generic CSV — map and review</option><option value="ttp">Trade The Pool compatibility</option></select></Field>{state.mode === "generic" ? <GenericTradeImport controller={controller} /> : <div className="space-y-8"><TradeImport {...legacy} /><Field label="Import history account"><select className={inputClass} value={state.accountId} onChange={event=>void controller.select({mode:"ttp",accountId:event.target.value,sessionId:""})}>{ownedAccounts.map(account=><option key={account.id} value={account.id}>{account.name}{account.status==="archived"?" · archived":""}</option>)}</select></Field><ImportJobHistory controller={controller} state={state}/></div>}</div>;
}
