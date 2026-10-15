"use client";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/Button";
import { ImportUiController, type ImportUiAccount, type ImportUiHints } from "@/lib/trading/import/import-ui-state";
import type { ImportClientPort } from "./import-client-port";
import { Field, inputClass, useServerValue } from "./ImportFields";
import { glass } from "./import-glass";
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
  /* Display only: the chosen file's name, shown in the drop zone. The file itself goes to the controller as before. */
  const [chosenName, setChosenName] = useState("");
  const heading = useRef<HTMLHeadingElement>(null), error = useRef<HTMLParagraphElement>(null), previousStep = useRef<string | null>(null);
  const step = state.archivedSession?"source-archived":state.progress?"job-progress":state.session?.state ?? "idle";
  useEffect(()=>{const polling=new ImportJobPolling(()=>controller.pollJob(),()=>{const current=controller.getSnapshot();return current.mode==="generic"&&!!current.jobId&&!!current.progress&&!["completed","failed"].includes(current.progress.state)&&!current.busy;},{now:Date.now,setTimer:(callback,ms)=>window.setTimeout(callback,ms),clearTimer:handle=>window.clearTimeout(handle as number),visible:()=>document.visibilityState==="visible",online:()=>navigator.onLine});const changed=()=>polling.environmentChanged();document.addEventListener("visibilitychange",changed);window.addEventListener("online",changed);window.addEventListener("offline",changed);polling.start();return()=>{polling.stop();document.removeEventListener("visibilitychange",changed);window.removeEventListener("online",changed);window.removeEventListener("offline",changed);};},[controller,state.accountId,state.mode,state.jobId,state.progress?.state,state.busy]);
  useEffect(() => { if (previousStep.current && previousStep.current !== step) heading.current?.focus(); previousStep.current = step; }, [step]);
  useEffect(() => { if (state.error) error.current?.focus(); }, [state.error]);
  const stepIndex = step === "awaiting-upload" ? 0 : step === "reviewing" ? 1 : step === "preview-ready" ? 2 : (step === "job-linked"||step === "job-progress"||step === "source-archived") ? 3 : -1;
  return <div className="grid min-w-0 items-start gap-8 xl:grid-cols-[14rem_minmax(0,1fr)] 2xl:gap-12">
    {/* The guide: the four steps of an import, ticked as they are done, the current one lit. Display only. */}
    <nav aria-label="Import steps" className="hidden xl:sticky xl:top-8 xl:block"><ol className="relative space-y-1"><span aria-hidden="true" className="bg-line absolute top-5 bottom-5 left-[0.9375rem] w-px"/>{IMPORT_STEPS.map((item,index)=>{const done=index<stepIndex,current=index===stepIndex;return <li key={item.title} aria-current={current?"step":undefined} className="relative flex gap-3 py-2.5"><span className={`relative z-10 flex size-[1.875rem] shrink-0 items-center justify-center rounded-full text-[0.75rem] font-semibold tabular-nums ${done?"bg-accent text-bg":current?"bg-accent/15 text-accent-ink shadow-[0_0_0_1.5px_var(--color-accent)]":`${glass.mono} text-muted`}`}>{done?<svg viewBox="0 0 16 16" className="size-3.5" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"/></svg>:index+1}</span><span className="min-w-0 pt-1"><span className={`block text-small leading-tight ${current?"text-text font-medium":done?"text-muted":"text-faint"}`}>{item.title}</span><span className="text-faint mt-1 block text-[0.75rem] leading-snug">{item.text}</span></span></li>;})}</ol></nav>
    <div className="min-w-0 space-y-6" aria-busy={!!state.busy}>

    {/* Before an import starts, the start card is the screen's hero: what to bring, where it goes, one action. */}
    <div className={`${glass.tile} relative px-5 py-6 sm:px-7`}>
    {step === "idle" ? <div className="mb-6"><p className="text-[1.25rem] leading-tight font-semibold tracking-[-0.02em]">Start an import</p><p className="text-muted mt-1.5 max-w-xl text-[0.9375rem] leading-relaxed">Pick the account the trades belong to. Nothing is recorded until you approve a preview.</p></div> : null}
    <div className="relative grid items-end gap-4 sm:grid-cols-[minmax(0,1fr)_auto]"><Field label="Destination account"><select className={inputClass} value={state.accountId} onChange={event => void controller.select({ mode: "generic", accountId: event.target.value, sessionId: "" })}>{controller.accounts.map(value => <option key={value.id} value={value.id}>{value.name}{value.status === "archived" ? " · archived (read only)" : ""}</option>)}</select></Field><Button type="button" variant={step === "idle" ? "primary" : "secondary"} disabled={disabled || !account} onClick={() => void controller.startNew()}>Start a new CSV import</Button></div></div>
    {!account && <p className="text-small text-muted">Create an account before importing trades.</p>}{archived && <p role="status" className="text-small text-muted">This account is archived. Saved sources and progress are available for reading; editing and execution are disabled.</p>}
    {account && <details open={state.sessions.length > 0 && !state.sessionId} className={`${glass.tile} px-5 py-4 sm:px-7`}><summary className="cursor-pointer text-small font-medium">Saved imports ({state.sessions.length})</summary><div className="mt-3 space-y-3"><p className="text-small text-muted">Up to 10 retained sessions per account and 20 per profile. Linked sources can be explicitly removed after approval; their jobs remain available in history.</p><ul className="divide-y divide-line">{state.sessions.map(session => <li key={session.sessionId} className="flex min-w-0 flex-wrap items-center justify-between gap-3 py-3"><span className="min-w-0 break-all text-small">{session.filename ?? "Reserved upload"} <span className="text-muted">· {session.state.replaceAll("-", " ")} · revision {session.draftRevision}</span></span><Button type="button" size="sm" onClick={() => void controller.select({ mode: "generic", accountId: state.accountId, sessionId: session.sessionId })}>Open saved import</Button></li>)}</ul><Button type="button" size="sm" disabled={!!state.busy} onClick={() => void controller.refresh()}>Refresh saved imports</Button></div></details>}
    <div className="space-y-3"><p role="status" aria-live="polite" className="text-small text-muted">{state.busy ?? state.notice ?? ""}</p>{state.error && <p ref={error} tabIndex={-1} role="alert" className="break-words rounded-lg border border-line-strong bg-bg p-4 text-small text-text focus:outline-2 focus:outline-accent">{state.error}</p>}</div>
    <div className="space-y-6" key={state.sessionId || "idle"}><h2 ref={heading} tabIndex={-1} className={`${step === "idle" ? "sr-only" : "pt-2 text-[1.375rem] leading-tight font-semibold tracking-[-0.02em]"} focus:outline-none`}>{step === "awaiting-upload" ? "1. Save your CSV source" : step === "reviewing" ? "2. Map and review" : step === "preview-ready" ? "3. Preview and approve" : (step === "job-linked"||step === "job-progress"||step === "source-archived") ? "4. Import progress" : "Bring any supported CSV into review"}</h2>
      {state.session?.state === "awaiting-upload" && <form className={`${glass.tile} px-5 py-6 sm:px-7`} onSubmit={event => { event.preventDefault(); void controller.upload(delimiter, header); }}><fieldset disabled={disabled} className="space-y-5"><legend className="sr-only">CSV upload</legend><p className="max-w-prose text-small text-muted">Choose a CSV up to 2 MiB. Your source is saved once before mapping. A parse failure can retry the same reservation; a saved source never needs re-uploading.</p><Field label="CSV file"><span className="border-line-strong hover:border-accent/50 focus-within:border-accent relative flex min-h-44 flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed px-6 py-8 text-center transition-colors duration-150 has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-accent">{/* The real file input fills the zone, invisibly, so dropping a file on it or clicking it both work natively. */}<input className="absolute inset-0 h-full w-full cursor-pointer opacity-0" type="file" accept=".csv,text/csv" required onChange={event => { controller.setFile(event.target.files?.[0] ?? null); setChosenName(event.target.files?.[0]?.name ?? ""); setUploadOptions({ ...uploadOptions, header: false }); }} /><span aria-hidden="true" className={`${glass.mono} text-accent-ink flex size-12 items-center justify-center rounded-2xl`}><svg viewBox="0 0 24 24" className="size-5" aria-hidden="true"><path d="M12 15V4m0 0l-4 4m4-4l4 4M5 15v3a2 2 0 002 2h10a2 2 0 002-2v-3" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"/></svg></span>{chosenName ? <span className="max-w-full truncate text-[1rem] font-semibold">{chosenName}</span> : <span className="text-[1rem] font-semibold">Drop your CSV here, or click to choose</span>}<span className="text-muted text-small">{chosenName ? "Click or drop to choose a different file" : "One .csv file, up to 2 MiB"}</span></span></Field><Field label="Delimiter"><select className={inputClass} value={delimiter} onChange={event => setUploadOptions({ ...uploadOptions, delimiter: event.target.value })}>{[["auto", "Detect delimiter"], [",", "Comma"], [";", "Semicolon"], ["\t", "Tab"], ["|", "Pipe"]].map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field><label className="flex min-h-10 items-center gap-3 text-small"><input type="checkbox" checked={header} required onChange={event => setUploadOptions({ ...uploadOptions, header: event.target.checked })} />I confirm the first row contains the source column headers.</label><Button type="submit" variant="primary" disabled={disabled || !header || !state.file}>Save source and review</Button></fieldset></form>}
      {state.inspection && <ImportSourceInspection controller={controller} state={state} disabled={disabled || !state.review} />}
      {state.review && <><nav aria-label="Review steps" className="flex flex-wrap gap-4 text-small text-muted">{[["mapping-title","Map values"],["context-title","Source meanings"],["confirm-title","Confirm and preview"]].map(([id,label]) => <a key={id} className="underline underline-offset-4 hover:text-text focus-visible:outline-2 focus-visible:outline-accent" href={`#${id}`}>{label}</a>)}</nav><ImportProviderPresets controller={controller} state={state} disabled={disabled}/><ImportSavedMappings controller={controller} state={state} active={!archived} /><ImportMappingEditor controller={controller} state={state} disabled={disabled} /><ImportContextEditor controller={controller} draft={state.review.report.state.draft} disabled={disabled} /><ImportConfirmationReview controller={controller} state={state} disabled={disabled} /></>}
      {(state.review||state.enrichmentReceipt||state.enrichmentReceiptId)&&<ImportEnrichment controller={controller} state={state} disabled={disabled}/> }
      {state.preview && account && <ImportPreview controller={controller} state={state} disabled={disabled} />}
      {(state.session?.state === "job-linked"||state.progress) && <ImportSessionRecovery controller={controller} state={state} archived={!!archived} />}
      <ImportSourceRetention controller={controller} state={state}/>
      {state.session && state.session.state !== "job-linked" && <div className="flex flex-wrap gap-3 border-t border-line pt-5"><Button type="button" size="sm" disabled={!!state.busy} onClick={() => void controller.refresh()}>Refresh current session</Button><Button type="button" size="sm" variant="ghost" disabled={!!state.busy} onClick={() => void controller.remove()}>Remove unlinked session</Button></div>}
    </div>
    <ImportJobHistory controller={controller} state={state}/>
  </div>
  </div>;
}

const IMPORT_STEPS = [
  { title: "Save your CSV", text: "Your broker's export, saved once." },
  { title: "Map and review", text: "Say what each column means." },
  { title: "Preview and approve", text: "Check the trades before anything is recorded." },
  { title: "Import progress", text: "Approved trades are added to the account." },
] as const;
export function GenericImportWithPort({ accounts, hints, port, onHints }: { accounts: readonly ImportUiAccount[]; hints: ImportUiHints; port: ImportClientPort; onHints?(hints: ImportUiHints): void }) {
  const [controller] = useState(() => new ImportUiController(port, accounts, hints, onHints));
  useEffect(() => { void controller.initialize(); return () => controller.invalidate(); }, [controller]);
  return <GenericTradeImport controller={controller} />;
}
