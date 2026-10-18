"use client";
import { useImportCloseRefresh } from "./useImportCloseRefresh";
import {useRouter} from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore, type ComponentProps } from "react";
import { TradeImport } from "@/components/app/TradeImport";
import { ImportUiController, importUiHints, type ImportUiAccount, type ImportUiHints } from "@/lib/trading/import/import-ui-state";
import {ImportJobHistory} from "./ImportJobHistory";
import { GenericTradeImport } from "./GenericTradeImport";
import { createProductionImportPort } from "./import-client-port";
import { Field, inputClass } from "./ImportFields";
import Link from "next/link";
export function TradeImportEntry({ ownedAccounts, initialHints, workerEnabled=false, ...legacy }: ComponentProps<typeof TradeImport> & { ownedAccounts: ImportUiAccount[]; initialHints: ImportUiHints;workerEnabled?:boolean }) {
  const closeRefresh = useImportCloseRefresh();
  const [controller] = useState(() => new ImportUiController(createProductionImportPort(), ownedAccounts, initialHints, hints => {
    const url = new URL(window.location.href); url.search = ""; url.searchParams.set("mode", hints.mode);
    if (hints.accountId) url.searchParams.set("account", hints.accountId);
    if(hints.jobId)url.searchParams.set("job",hints.jobId);
    if (hints.sessionId) url.searchParams.set("session", hints.sessionId);
    if (url.href !== window.location.href) window.history.pushState(null, "", `${url.pathname}${url.search}`);
  }, undefined, closeRefresh.markChanged));
  const router=useRouter(),refreshed=useRef<string|null>(null);
  const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  useEffect(()=>{if(state.progress?.state==="completed"&&refreshed.current!==state.progress.jobId){refreshed.current=state.progress.jobId;router.refresh();closeRefresh.markRefreshed();}},[state.progress,router,closeRefresh]);
  useEffect(() => { void controller.initialize(); const popstate = () => { const query = new URLSearchParams(window.location.search); void controller.select(importUiHints(Object.fromEntries([...new Set(query.keys())].map(key => [key, query.getAll(key).length === 1 ? query.get(key) : query.getAll(key)])), ownedAccounts)); }; window.addEventListener("popstate", popstate); return () => { window.removeEventListener("popstate", popstate); controller.invalidate(); }; }, [controller, ownedAccounts]);
  return <div className="w-full min-w-0 max-w-[76rem] space-y-8 pt-12 pb-20 lg:pt-14"><header className="flex flex-wrap items-end justify-between gap-x-10 gap-y-4"><div className="min-w-0"><p className="label text-muted"><Link href="/app/trades" className="hover:text-text transition-colors duration-150">Trades</Link><span aria-hidden="true" className="text-faint mx-2">›</span>Import</p><h1 className="mt-5 text-[clamp(1.875rem,3.4vw,2.75rem)] leading-[1.04] font-semibold tracking-[-0.035em]">Import trades</h1><p className="text-muted mt-4 max-w-xl text-[1rem] leading-relaxed">Save a CSV, review its meanings, then approve a current preview.</p></div><div className="w-full max-w-xs space-y-3 sm:w-72"><Field label="Source"><select className={inputClass} value={state.mode} onChange={event => void controller.select({ mode: event.target.value === "ttp" ? "ttp" : "generic", accountId: state.accountId, sessionId: "" })}><option value="generic">Generic CSV — map and review</option><option value="ttp">Trade The Pool compatibility</option></select></Field>{!workerEnabled&&<p className="text-faint flex items-start gap-2 text-[0.75rem] leading-snug"><span aria-hidden="true" className="bg-caution mt-1 size-1.5 shrink-0 rounded-full" />Background processing is unavailable until its worker is deployed. Explicit continuation remains available.</p>}</div></header>{state.mode === "generic" ? <GenericTradeImport controller={controller} /> : <div className="space-y-8"><TradeImport {...legacy} /><Field label="Import history account"><select className={inputClass} value={state.accountId} onChange={event=>void controller.select({mode:"ttp",accountId:event.target.value,sessionId:""})}>{ownedAccounts.map(account=><option key={account.id} value={account.id}>{account.name}{account.status==="archived"?" · archived":""}</option>)}</select></Field><ImportJobHistory controller={controller} state={state}/></div>}</div>;
}
