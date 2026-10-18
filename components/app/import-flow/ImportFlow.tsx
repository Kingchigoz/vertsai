"use client";
import { useImportCloseRefresh } from "@/components/app/import/useImportCloseRefresh";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/Button";
import { glass } from "@/components/app/import/import-glass";
import { createProductionImportPort } from "@/components/app/import/import-client-port";
import { ImportSessionRecovery } from "@/components/app/import/ImportSessionRecovery";
import { ImportUiController, importUiHints, type ImportUiAccount, type ImportUiState, type ImportUiHints } from "@/lib/trading/import/import-ui-state";
import { MatchStep } from "./MatchStep";
import { inspectHeaderFile, type HeaderInspection } from "./header-inspection";
import { PlatformPicker } from "./PlatformPicker";
import { PreviewStep } from "./PreviewStep";
import { SelectBox, selectClass } from "./SelectBox";
import { platformById, canonicalPlatformId, screenPlatformId } from "./platforms";
import { ImportFlowHooks, needsPlatformContext, shouldOfferSharedLayout, retainMatchSnapshot, type RetainedMatchSnapshot, uploadSelectedFile } from "./flow-hooks";
import { readImportPlatformAction, setImportPlatformAction } from "@/app/app/trades/import/platform-actions";
import { offerSharedImportLayoutAction } from "@/app/app/trades/import/learning-actions";
import type { ImportPlatformContext } from "@/lib/trading/import/platform-context";
import type { SharedImportLayoutOffer } from "@/lib/trading/import/learning-contract";

/*
 * The new trade import (King approved the design, 2026-10-15): where the file is from, upload,
 * then preview and import. It drives the same import controller and server actions as the
 * existing importer; only the screens are new. Logic still to come from Codex is marked
 * TODO(codex-4aj) where it plugs in.
 */
const input = "min-h-11 w-full min-w-0 rounded-xl border border-line-strong bg-bg/60 px-3.5 py-2.5 text-[0.9375rem] text-text transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50";
const STEPS = [
  { title: "Where it’s from", text: "Pick your platform." },
  { title: "Upload", text: "Your file and its timezone." },
  { title: "Preview and import", text: "Check, then add your trades." },
] as const;

export function ImportFlow({ ownedAccounts, initialHints, initialPlatform }: { ownedAccounts: ImportUiAccount[]; initialHints: ImportUiHints; initialPlatform: string | null }) {
  const closeRefresh = useImportCloseRefresh();
  const [platformId, setPlatformId] = useState<string | null>(initialPlatform);
  /* "Other" means the trader isn’t sure, whether chosen here or restored from the address. */
  const [unsure, setUnsure] = useState(initialPlatform === "other");
  const [picked, setPicked] = useState(!!initialPlatform || !!initialHints.sessionId || !!initialHints.jobId);
    const [controller] = useState(() => new ImportUiController(createProductionImportPort(), ownedAccounts, { ...initialHints, mode: "generic" }, hints => {
    const url = new URL(window.location.href), keep = url.searchParams.get("platform"); url.search = "";
    if (keep) url.searchParams.set("platform", keep);
    if (hints.accountId) url.searchParams.set("account", hints.accountId);
    if (hints.jobId) url.searchParams.set("job", hints.jobId);
    if (hints.sessionId) url.searchParams.set("session", hints.sessionId);
    if (url.href !== window.location.href) window.history.pushState(null, "", `${url.pathname}${url.search}`);
  }, undefined, closeRefresh.markChanged));
  const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  const [hooks] = useState(() => new ImportFlowHooks(controller, {read: readImportPlatformAction, set: setImportPlatformAction, offer: offerSharedImportLayoutAction}));
  const selection = useRef({generation: 0, explicit: false});
  const [context, setContext] = useState<ImportPlatformContext | null>(null);
  const contextRef = useRef<ImportPlatformContext | null>(null);
  const acceptContext = (saved: ImportPlatformContext) => { const old = contextRef.current; if (old?.accountId === saved.accountId && old.sessionId === saved.sessionId && old.platformRevision > saved.platformRevision) return false; contextRef.current = saved; setContext(saved); return true; };
  const [shared, setShared] = useState<{key: string; offer: SharedImportLayoutOffer | null; notice: string | null} | null>(null);
  const [hookProblem, setHookProblem] = useState<string | null>(null);
  const choosePlatform = (id: string | null, explicit = true) => { selection.current = {generation: selection.current.generation + 1, explicit}; setPlatformId(id); setUnsure(id === "other"); setShared(null); };
  const continuePlatform = async (id: string) => {
    choosePlatform(id);
    if (!controller.getSnapshot().sessionId) { setPicked(true); return; }
    const generation = selection.current.generation;
    try {
      const saved = await hooks.persist(canonicalPlatformId(id) ?? "other", true, () => generation === selection.current.generation);
      if (!saved || !acceptContext(saved)) return; setHookProblem(null); setPicked(true);
    } catch (error) { setHookProblem(error instanceof Error ? error.message : "The platform was not saved. Try again."); }
  };
  useEffect(() => {
    if (!needsPlatformContext(controller.getSnapshot())) return;
    let active = true; const generation = selection.current.generation;
    void hooks.read(() => active && generation === selection.current.generation).then(saved => {
      if (!saved || !acceptContext(saved)) return; setHookProblem(null);
      if (!saved.platformId && controller.getSnapshot().session?.artifactDigest && !selection.current.explicit) setPicked(false);
      if (saved.platformId) { setPlatformId(old => screenPlatformId(saved.platformId!, old)); setUnsure(saved.platformId === "other"); }
    }).catch(error => { if (active && generation === selection.current.generation && needsPlatformContext(controller.getSnapshot())) { setHookProblem(error instanceof Error ? error.message : "The saved platform could not be read."); setPicked(false); } });
    return () => { active = false; };
  }, [hooks, controller, state.accountId, state.sessionId, state.session?.artifactDigest, state.session?.state, state.jobId, state.progress, state.archivedSession]);
  const persistPlatform = async () => {
    const generation = selection.current.generation;
    try {
      const saved = await hooks.persist(unsure ? "other" : canonicalPlatformId(platformId) ?? "other", selection.current.explicit, () => generation === selection.current.generation);
      if (!saved || !acceptContext(saved)) return false; setPlatformId(old => screenPlatformId(saved.platformId!, old)); setUnsure(saved.platformId === "other"); setHookProblem(null); return true;
    } catch (error) { setHookProblem(error instanceof Error ? error.message : "The platform was not saved. Try again."); return false; }
  };
  const sourceBinding = JSON.stringify([state.accountId, state.sessionId, state.session?.artifactDigest, state.session?.structuralSchemaFingerprint, context?.platformRevision]);
  useEffect(() => {
    const savedPlatform = context?.platformId === "other" ? null : platformById(screenPlatformId(context?.platformId ?? "other"));
    const current = controller.getSnapshot();
    const detectedPreset = (current.providerPresets ?? []).some(preset => !savedPlatform || savedPlatform.presets?.includes(preset.presetId));
    if (!context || !shouldOfferSharedLayout(current, context, detectedPreset)) return;
    let active = true;
    void hooks.offer(context, () => active).then(result => { if (result) setShared({key: sourceBinding, ...result}); });
    return () => { active = false; };
  }, [hooks, controller, context, sourceBinding, state.accountId, state.sessionId, state.session?.state, state.session?.artifactDigest, state.providerPresets, state.review?.report.state.draft.entries.length]);

  const router = useRouter(), refreshed = useRef<string | null>(null);
  useEffect(() => { if (state.progress?.state === "completed" && refreshed.current !== state.progress.jobId) { refreshed.current = state.progress.jobId; router.refresh(); closeRefresh.markRefreshed(); } }, [state.progress, router, closeRefresh]);
  useEffect(() => {
    void controller.initialize();
    const popstate = () => { const q = new URLSearchParams(window.location.search); choosePlatform(q.get("platform"), false); void controller.select(importUiHints({ ...Object.fromEntries(q), mode: "generic" }, ownedAccounts)); };
    window.addEventListener("popstate", popstate);
    return () => { window.removeEventListener("popstate", popstate); controller.invalidate(); };
  }, [controller, ownedAccounts]);

  /* Keep the chosen platform in the address, so a refresh or the back button returns to it. */
  useEffect(() => { const url = new URL(window.location.href); if (platformId) url.searchParams.set("platform", platformId); else url.searchParams.delete("platform"); if (url.href !== window.location.href) window.history.replaceState(null, "", `${url.pathname}${url.search}`); }, [platformId]);
  /* Remembered from the draft so the preview can tell "no fee column" from "fees unknown". */
  const [feesMapped, setFeesMapped] = useState<boolean | null>(null);
  /* The timezone the trader chose, so the preview shows trade times in it. */
  const [fileZone, setFileZone] = useState<string | null>(null);
  const platform = unsure || platformId === "other" ? null : platformById(platformId);
  const account = ownedAccounts.find(a => a.id === state.accountId) ?? null;
  /*
   * Which step to draw. While a saved import or its preview is still loading, the step's own
   * loading card holds its place, so the page never flashes back to an earlier step.
   */
  const loadingSaved = !!state.sessionId && (!state.session || (state.session.state === "preview-ready" && !state.preview));
  const screen = !picked ? "pick" : state.progress || state.session?.state === "job-linked" ? "done" : loadingSaved ? "loading" : state.session?.state === "preview-ready" ? "review" : state.session?.state === "reviewing" && state.session.artifactDigest ? "match" : "upload";
  const n = screen === "pick" ? 1 : screen === "review" || (screen === "loading" && state.session?.state === "preview-ready") ? 3 : screen === "done" ? 4 : 2;
  const heading = useRef<HTMLDivElement>(null), last = useRef(screen);
  useEffect(() => { if (last.current !== screen) { heading.current?.scrollIntoView({ block: "start" }); last.current = screen; } }, [screen]);

  return <div ref={heading} className="w-full min-w-0 max-w-[76rem] scroll-mt-6 space-y-8 pt-12 pb-20 lg:pt-14">
    <header className="min-w-0">
      <p className="label text-muted"><Link href="/app/trades" className="hover:text-text transition-colors duration-150">Trades</Link><span aria-hidden="true" className="text-faint mx-2">›</span>Import</p>
      <h1 className="mt-5 text-[clamp(1.875rem,3.4vw,2.75rem)] leading-[1.04] font-semibold tracking-[-0.035em]">Import trades</h1>
      <p className="text-muted mt-4 max-w-xl text-[1rem] leading-relaxed">Pick where your file is from, upload it, then check your trades before they’re added.</p>
    </header>
    <div className="grid min-w-0 items-start gap-8 xl:grid-cols-[13rem_minmax(0,1fr)] 2xl:gap-12">
      <nav aria-label="Import steps" className="hidden xl:sticky xl:top-8 xl:block"><ol className="relative">
        {STEPS.map((s, i) => { const done = i + 1 < n, now = i + 1 === n; return <li key={s.title} aria-current={now ? "step" : undefined} className="relative grid grid-cols-[2rem_1fr] gap-3 pb-6.5 last:pb-0">
          {i < STEPS.length - 1 && <span aria-hidden="true" className="bg-line absolute top-9 bottom-1 left-[0.97rem] w-px" />}
          <span className={`grid size-8 place-items-center rounded-full text-[0.8125rem] ${done ? "bg-selected text-accent-ink" : now ? "text-accent-ink ring-accent ring-[1.5px]" : "text-faint ring-line-strong ring-1"}`}>{i + 1}</span>
          <span className={now ? "text-text" : "text-faint"}><span className="mt-1 block text-[0.9rem] font-medium">{s.title}</span><span className="text-faint mt-0.5 block text-[0.8125rem]">{s.text}</span></span>
        </li>; })}
      </ol></nav>
      <div className="min-w-0" aria-busy={!!state.busy}>
        <ol aria-label="Import steps" className="mb-6 flex flex-wrap gap-2 xl:hidden">{STEPS.map((s, i) => { const done = i + 1 < n, now = i + 1 === n; return <li key={s.title} className={`flex items-center gap-2 rounded-full border py-1.5 pr-3.5 pl-1.5 text-[0.84rem] ${now ? "border-line-strong text-text" : "border-line text-faint"} ${now ? "" : "max-sm:pr-1.5"}`}>
          <span className={`grid size-6 place-items-center rounded-full text-[0.75rem] ${done ? "bg-selected text-accent-ink" : now ? "text-accent-ink ring-accent ring-[1.5px]" : "ring-line-strong ring-1"}`}>{i + 1}</span><span className={now ? "" : "max-sm:hidden"}>{s.title}</span>
        </li>; })}</ol>
        {screen === "pick" && <PlatformPicker selected={platformId} onSelect={id => choosePlatform(id)} onContinue={id => void continuePlatform(id)} onUnsure={() => void continuePlatform("other")} />}
        {screen === "pick" && hookProblem && <p role="alert" className="text-caution mt-4 text-[0.875rem]">{hookProblem}</p>}
        {screen === "upload" && <UploadStep controller={controller} accounts={ownedAccounts} platformName={platform?.name ?? null} unsure={unsure || !platform} onBack={() => setPicked(false)} persistPlatform={persistPlatform} platformProblem={hookProblem} />}
        {screen === "match" && !(account && context?.accountId === state.accountId && context.sessionId === state.sessionId) && <StepLoading title="Reading your file" text="Getting your columns ready. This takes a few seconds." />}
        {screen === "match" && account && context?.accountId === state.accountId && context.sessionId === state.sessionId && <MatchSource key={sourceBinding} context={context} controller={controller} state={state} account={account} platform={platform} inputClass={input} onFeesMapped={setFeesMapped} onTimezone={setFileZone} sharedOffer={shared?.key === sourceBinding ? shared.offer : null} offerNotice={shared?.key === sourceBinding ? shared.notice : null} />}
        {screen === "loading" && <StepLoading title={state.session?.state === "preview-ready" ? "Building your preview" : "Opening your import"} text="This takes a few seconds." />}
        {screen === "review" && <PreviewStep controller={controller} state={state} accountName={account?.name ?? "this account"} feesMapped={feesMapped} timeZone={fileZone} />}
        {screen === "done" && <Done controller={controller} accountName={account?.name ?? "this account"} onAnother={() => { setPicked(false); void controller.select({ mode: "generic", accountId: state.accountId, sessionId: "" }); }} />}
      </div>
    </div>
  </div>;
}

/** Keep this source's form mounted while a preset refresh reloads the same saved source. */
export function MatchSource({ state, context, ...props }: Parameters<typeof MatchStep>[0] & {context: ImportPlatformContext}) {
  const [retained, setRetained] = useState<RetainedMatchSnapshot | null>(null);
  const current = retainMatchSnapshot(retained, state, context);
  if (current !== retained) setRetained(current);
  if (!current) return <StepLoading title="Reading your file" text="Getting your columns ready. This takes a few seconds." />;
  const shown: ImportUiState = current.state === state ? state : {...current.state, busy: state.busy, error: state.error};
  return <MatchStep {...props} state={shown} />;
}

/* Holds the step's card in place while the server reads, so the page never goes blank. */
export function StepLoading({ title, text }: { title: string; text: string }) {
  return <div role="status" aria-live="polite" className={`${glass.tile} p-6 sm:p-7`}>
    <h2 className="text-[1.375rem] leading-tight font-semibold tracking-[-0.02em]">{title}</h2>
    <p className="text-muted mt-2 text-[0.9375rem]">{text}</p>
    <div aria-hidden="true" className="mt-6 space-y-4">{[0, 1, 2, 3].map(i => <div key={i} className="grid gap-3 sm:grid-cols-[9.5rem_minmax(0,22rem)]"><span className="bg-surface-raised h-4 w-24 rounded-md" /><span className="bg-surface-raised h-11 rounded-xl" /></div>)}</div>
  </div>;
}

export function UploadStep({ controller, accounts, platformName, unsure, onBack, persistPlatform, platformProblem }: { controller: ImportUiController; accounts: ImportUiAccount[]; platformName: string | null; unsure: boolean; onBack(): void; persistPlatform?: () => Promise<boolean>; platformProblem?: string | null }) {
  const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  const [file, setFile] = useState<File | null>(null);
  const [header, setHeaderValue] = useState<"yes" | "no" | null>(null);
  const [headerInspection, setHeaderInspection] = useState<HeaderInspection | "reading" | null>(null);
  const uploadGeneration = useRef(0);
  const setHeader = (value: "yes" | "no" | null) => { uploadGeneration.current++; setHeaderValue(value); };
  useEffect(() => {
    let accountId = controller.getSnapshot().accountId;
    const invalidate = () => { uploadGeneration.current++; };
    const unsubscribe = controller.subscribe(() => {
      const next = controller.getSnapshot().accountId;
      if (next !== accountId) { accountId = next; invalidate(); setHeaderValue(null); setFile(null); setHeaderInspection(null); }
    });
    return () => { invalidate(); unsubscribe(); };
  }, [controller]);
  async function chooseFile(chosen: File | null) {
    setHeader(null); setFile(chosen); setHeaderInspection(chosen ? "reading" : null);
    if (!chosen) return;
    const generation = uploadGeneration.current, accountId = controller.getSnapshot().accountId;
    const result = await inspectHeaderFile(chosen, () => generation === uploadGeneration.current && controller.getSnapshot().accountId === accountId);
    if (result) setHeaderInspection(result);
  }
  const headerReady = headerInspection !== "reading" && !!headerInspection && headerInspection.kind !== "error" && (headerInspection.kind === "recognized" || header === "yes");
  const ids = { account: useId(), file: useId() };
  const account = accounts.find(a => a.id === state.accountId);
  const active = accounts.filter(a => a.status === "active");
  const [savingPlatform, setSavingPlatform] = useState(false);
  async function upload() {
    if (!file || !headerReady || savingPlatform) return;
    setSavingPlatform(true); const generation = uploadGeneration.current;
    try { await uploadSelectedFile(controller, file, () => generation === uploadGeneration.current, persistPlatform); }
    finally { setSavingPlatform(false); }
  }
  return <div className={`${glass.tile} max-w-3xl p-6 sm:p-7`}>
    <h2 className="text-[1.375rem] leading-tight font-semibold tracking-[-0.02em] break-words">{unsure ? "Upload your file" : `Upload your ${platformName ?? ""} file`}</h2>
    {unsure && <p className="text-muted mt-1.5 text-[0.9375rem]">We’ll look at the column names and tell you if we recognize it. Nothing is imported yet.</p>}
    {!active.length ? <p className="text-muted mt-5">Create an account before importing trades. <Link href="/app/accounts/new" className="text-text underline underline-offset-4">Add an account</Link></p> : <>
      <div className="mt-6"><label htmlFor={ids.account} className="text-muted mb-2.5 block text-[0.8125rem]">Into account</label>
        <SelectBox className="max-w-md"><select id={ids.account} className={selectClass} value={state.accountId} onChange={event => { void chooseFile(null); void controller.select({ mode: "generic", accountId: event.target.value, sessionId: "" }); }}>{active.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></SelectBox></div>
      <div className="mt-6"><label htmlFor={ids.file} className="text-muted mb-2.5 block text-[0.8125rem]">File</label>
        <label htmlFor={ids.file} className="border-line-strong hover:border-accent/50 bg-bg/40 flex min-h-28 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-2xl border border-dashed px-4 py-6 text-center transition-colors duration-150">
          <span className="font-medium break-words [overflow-wrap:anywhere]">{file ? file.name : "Drop your CSV here, or click to choose"}</span>
          <span className="text-faint text-[0.8125rem]">{file ? "Click to choose a different file" : "One .csv file, up to 2 MB."}</span>
          <input key={state.accountId} id={ids.file} type="file" accept=".csv,text/csv" className="sr-only" onChange={event => { void chooseFile(event.target.files?.[0] ?? null); }} />
        </label></div>
    </>}
    {headerInspection === "reading" && <p role="status" className="text-muted mt-5 text-[0.875rem]">Checking your file.</p>}
    {headerInspection && headerInspection !== "reading" && headerInspection.kind === "recognized" && <p role="status" className="text-muted mt-5 flex items-center gap-2 text-[0.875rem]"><svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" className="text-accent-ink"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>Column names found.</p>}
    {headerInspection && headerInspection !== "reading" && headerInspection.kind === "error" && <p role="alert" className="text-caution mt-5 text-[0.875rem]">{headerInspection.message}</p>}
    {headerInspection && headerInspection !== "reading" && headerInspection.kind === "unclear" && <div className="mt-5">
      <p className="text-[0.9375rem] font-medium">How your file starts</p>
      <div className="border-line mt-3 overflow-x-auto rounded-xl border"><table className="w-full text-left text-[0.8125rem]"><caption className="sr-only">The first two rows of your selected file</caption><tbody>{headerInspection.records.map((row, index) => <tr key={index} className="border-line border-b last:border-0"><th scope="row" className="text-muted whitespace-nowrap px-3 py-2 font-medium">Row {index + 1}</th>{row.map((cell, column) => <td key={column} className="max-w-56 min-w-24 break-words whitespace-pre-wrap px-3 py-2 [overflow-wrap:anywhere]">{cell || "(empty)"}</td>)}</tr>)}</tbody></table></div>
      {headerInspection.truncated && <p className="text-faint mt-2 text-[0.8125rem]">Long values and extra columns are shortened here. Your file isn’t changed.</p>}
      <p className="mt-5 text-[0.9375rem] font-medium">Is the first row column names, or a trade?</p>
      <div role="group" aria-label="What the first row contains" className="bg-surface border-line mt-2.5 inline-grid grid-flow-col gap-1 rounded-2xl border p-1">{(["yes", "no"] as const).map(v => <button key={v} type="button" aria-pressed={header === v} onClick={() => setHeader(v)} className={`rounded-xl px-4 py-2.5 text-[0.875rem] transition-colors duration-150 ${header === v ? "bg-surface-raised text-text border-line-strong border" : "text-muted"}`}>{v === "yes" ? "Column names" : "A trade"}</button>)}</div>
      {header === "no" && <p className="text-caution mt-2.5 text-[0.875rem]">Export the file again with column names included, then choose it here. Otherwise your first trade would be read as names.</p>}
    </div>}
    {(platformProblem || state.error) && <p role="alert" className="border-line-strong bg-bg mt-5 rounded-xl border p-3.5 text-[0.875rem] break-words">{platformProblem ?? state.error}</p>}
    <div className="mt-6 flex flex-wrap items-center gap-4">
      <Button type="button" variant="primary" disabled={!file || !headerReady || !account || account.status !== "active" || !!state.busy || savingPlatform} onClick={() => void upload()}>{savingPlatform ? "Reading your file" : "Upload and continue"}</Button>
      <button type="button" className="text-muted text-[0.9375rem] underline underline-offset-4" onClick={() => { uploadGeneration.current++; onBack(); }}>Back</button>
    </div>
  </div>;
}

function Done({ controller, accountName, onAnother }: { controller: ImportUiController; accountName: string; onAnother(): void }) {
  const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  const progress = state.progress;
  if (progress?.state === "completed") return <div className={`${glass.tile} max-w-2xl p-7 sm:p-9`}>
    <span aria-hidden="true" className="bg-selected text-accent-ink grid size-12 place-items-center rounded-full"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg></span>
    <h2 className="mt-5 text-[1.625rem] font-semibold tracking-[-0.02em]">{progress.committed} {progress.committed === 1 ? "trade" : "trades"} imported</h2>
    <p className="text-muted mt-2">Into {accountName}.{progress.duplicates ? ` ${progress.duplicates} were already there and were skipped.` : ""}</p>
    <div className="mt-6 flex flex-wrap gap-3"><Link href="/app/trades" className="bg-accent text-on-accent inline-flex h-11 items-center rounded-full px-5 font-semibold">View trades</Link><Button type="button" onClick={onAnother}>Import another file</Button></div>
  </div>;
  /* Still importing, paused or needing attention: the importer’s own progress controls. */
  return <ImportSessionRecovery controller={controller} state={state} archived={false} />;
}
