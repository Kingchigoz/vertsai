"use client";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/Button";
import { ImportUiController, type ImportUiAccount, type ImportUiHints } from "@/lib/trading/import/import-ui-state";
import type { ImportClientPort } from "./import-client-port";
import { Field, inputClass, useServerValue } from "./ImportFields";
import { ImportMappingEditor } from "./ImportMappingEditor";
import { ImportContextEditor } from "./ImportContextEditor";
import { ImportSourceInspection } from "./ImportSourceInspection";
import { ImportConfirmationReview } from "./ImportConfirmationReview";
import { ImportSavedMappings } from "./ImportSavedMappings";
import { ImportPreview } from "./ImportPreview";
import {ImportProviderPresets} from "./ImportProviderPresets";
import {ImportEnrichment} from "./ImportEnrichment";
import {ImportJobHistory} from "./ImportJobHistory";
import {ImportSourceRetention} from "./ImportSourceRetention";
import {ImportJobPolling} from "./import-job-polling";
import { ImportSessionRecovery } from "./ImportSessionRecovery";
export function GenericTradeImport({ controller }: { controller: ImportUiController }) {
  const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  const account = controller.accounts.find(value => value.id === state.accountId), archived = account?.status === "archived", disabled = !!state.busy || !!archived;
  const [uploadOptions, setUploadOptions] = useServerValue({ sessionId: state.sessionId, delimiter: "auto", header: false });
  const { delimiter, header } = uploadOptions;
  const heading = useRef<HTMLHeadingElement>(null), error = useRef<HTMLParagraphElement>(null), previousStep = useRef<string | null>(null);
  const step = state.archivedSession?"source-archived":state.progress?"job-progress":state.session?.state ?? "idle";
  useEffect(()=>{const polling=new ImportJobPolling(()=>controller.pollJob(),()=>{const current=controller.getSnapshot();return current.mode==="generic"&&!!current.jobId&&!!current.progress&&!["completed","failed"].includes(current.progress.state)&&!current.busy;},{now:Date.now,setTimer:(callback,ms)=>window.setTimeout(callback,ms),clearTimer:handle=>window.clearTimeout(handle as number),visible:()=>document.visibilityState==="visible",online:()=>navigator.onLine});const changed=()=>polling.environmentChanged();document.addEventListener("visibilitychange",changed);window.addEventListener("online",changed);window.addEventListener("offline",changed);polling.start();return()=>{polling.stop();document.removeEventListener("visibilitychange",changed);window.removeEventListener("online",changed);window.removeEventListener("offline",changed);};},[controller,state.accountId,state.mode,state.jobId,state.progress?.state,state.busy]);
  useEffect(() => { if (previousStep.current && previousStep.current !== step) heading.current?.focus(); previousStep.current = step; }, [step]);
  useEffect(() => { if (state.error) error.current?.focus(); }, [state.error]);
  return <div className="min-w-0 space-y-6" aria-busy={!!state.busy}><div className="grid items-end gap-4 sm:grid-cols-[minmax(0,1fr)_auto]"><Field label="Destination account"><select className={inputClass} value={state.accountId} onChange={event => void controller.select({ mode: "generic", accountId: event.target.value, sessionId: "" })}>{controller.accounts.map(value => <option key={value.id} value={value.id}>{value.name}{value.status === "archived" ? " · archived (read only)" : ""}</option>)}</select></Field><Button type="button" disabled={disabled || !account} onClick={() => void controller.startNew()}>Start a new CSV import</Button></div>
    {!account && <p className="text-small text-muted">Create an account before importing trades.</p>}{archived && <p role="status" className="text-small text-muted">This account is archived. Saved sources and progress are available for reading; editing and execution are disabled.</p>}
    {account && <details open={state.sessions.length > 0 && !state.sessionId} className="border-b border-line pb-5"><summary className="cursor-pointer text-small font-medium">Saved imports ({state.sessions.length})</summary><div className="mt-3 space-y-3"><p className="text-small text-muted">Up to 10 retained sessions per account and 20 per profile. Linked sources can be explicitly removed after approval; their jobs remain available in history.</p><ul className="divide-y divide-line">{state.sessions.map(session => <li key={session.sessionId} className="flex min-w-0 flex-wrap items-center justify-between gap-3 py-3"><span className="min-w-0 break-all text-small">{session.filename ?? "Reserved upload"} <span className="text-muted">· {session.state.replaceAll("-", " ")} · revision {session.draftRevision}</span></span><Button type="button" size="sm" onClick={() => void controller.select({ mode: "generic", accountId: state.accountId, sessionId: session.sessionId })}>Open saved import</Button></li>)}</ul><Button type="button" size="sm" disabled={!!state.busy} onClick={() => void controller.refresh()}>Refresh saved imports</Button></div></details>}
    <div className="space-y-3"><p role="status" aria-live="polite" className="text-small text-muted">{state.busy ?? state.notice ?? ""}</p>{state.error && <p ref={error} tabIndex={-1} role="alert" className="break-words rounded-lg border border-line-strong bg-bg p-4 text-small text-text focus:outline-2 focus:outline-accent">{state.error}</p>}</div>
    <div className="space-y-6" key={state.sessionId || "idle"}><h2 ref={heading} tabIndex={-1} className="text-title font-medium focus:outline-none">{step === "awaiting-upload" ? "1. Save your CSV source" : step === "reviewing" ? "2. Map and review" : step === "preview-ready" ? "3. Preview and approve" : (step === "job-linked"||step === "job-progress"||step === "source-archived") ? "4. Import progress" : "Bring any supported CSV into review"}</h2>
      {state.session?.state === "awaiting-upload" && <form onSubmit={event => { event.preventDefault(); void controller.upload(delimiter, header); }}><fieldset disabled={disabled} className="space-y-5"><legend className="sr-only">CSV upload</legend><p className="max-w-prose text-small text-muted">Choose a CSV up to 2 MiB. Your source is saved once before mapping. A parse failure can retry the same reservation; a saved source never needs re-uploading.</p><Field label="CSV file"><input className={inputClass} type="file" accept=".csv,text/csv" required onChange={event => { controller.setFile(event.target.files?.[0] ?? null); setUploadOptions({ ...uploadOptions, header: false }); }} /></Field><Field label="Delimiter"><select className={inputClass} value={delimiter} onChange={event => setUploadOptions({ ...uploadOptions, delimiter: event.target.value })}>{[["auto", "Detect delimiter"], [",", "Comma"], [";", "Semicolon"], ["\t", "Tab"], ["|", "Pipe"]].map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field><label className="flex min-h-10 items-center gap-3 text-small"><input type="checkbox" checked={header} required onChange={event => setUploadOptions({ ...uploadOptions, header: event.target.checked })} />I confirm the first row contains the source column headers.</label><Button type="submit" variant="primary" disabled={disabled || !header || !state.file}>Save source and review</Button></fieldset></form>}
      {state.inspection && <ImportSourceInspection controller={controller} state={state} disabled={disabled || !state.review} />}
      {state.review && <><nav aria-label="Review steps" className="flex flex-wrap gap-4 text-small text-muted">{[["mapping-title","Map values"],["context-title","Source meanings"],["confirm-title","Confirm and preview"]].map(([id,label]) => <a key={id} className="underline underline-offset-4 hover:text-text focus-visible:outline-2 focus-visible:outline-accent" href={`#${id}`}>{label}</a>)}</nav><ImportProviderPresets controller={controller} state={state} disabled={disabled}/><ImportSavedMappings controller={controller} state={state} active={!archived} /><ImportMappingEditor controller={controller} state={state} disabled={disabled} /><ImportContextEditor controller={controller} draft={state.review.report.state.draft} disabled={disabled} /><ImportConfirmationReview controller={controller} state={state} disabled={disabled} /></>}
      {(state.review||state.enrichmentReceipt||state.enrichmentReceiptId)&&<ImportEnrichment controller={controller} state={state} disabled={disabled}/> }
      {state.preview && account && <ImportPreview controller={controller} state={state} disabled={disabled} />}
      {(state.session?.state === "job-linked"||state.progress) && <ImportSessionRecovery controller={controller} state={state} archived={!!archived} />}
      <ImportSourceRetention controller={controller} state={state}/>
      {state.session && state.session.state !== "job-linked" && <div className="flex flex-wrap gap-3 border-t border-line pt-5"><Button type="button" size="sm" disabled={!!state.busy} onClick={() => void controller.refresh()}>Refresh current session</Button><Button type="button" size="sm" variant="ghost" disabled={!!state.busy} onClick={() => void controller.remove()}>Remove unlinked session</Button></div>}
    </div>
    <ImportJobHistory controller={controller} state={state}/>
  </div>;
}
export function GenericImportWithPort({ accounts, hints, port, onHints }: { accounts: readonly ImportUiAccount[]; hints: ImportUiHints; port: ImportClientPort; onHints?(hints: ImportUiHints): void }) {
  const [controller] = useState(() => new ImportUiController(port, accounts, hints, onHints));
  useEffect(() => { void controller.initialize(); return () => controller.invalidate(); }, [controller]);
  return <GenericTradeImport controller={controller} />;
}
