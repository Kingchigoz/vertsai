"use client";
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/Button";
import { currencyOptions, isCurrency } from "@/lib/trading/money";
import { glass } from "@/components/app/import/import-glass";
import { confirmationMeaning } from "@/lib/trading/import/import-ui-labels";
import type { ImportUiAccount, ImportUiController, ImportUiState } from "@/lib/trading/import/import-ui-state";
import type { ImportMappingDraft } from "@/lib/trading/import/mapping-draft";
import type { CanonicalMappingTarget, MappingEntry } from "@/lib/trading/import/mapping-spec";
import type { ImportMappingConfirmationRequest, ImportMappingDraftEdit } from "@/lib/trading/import/mapping-workflow";
import { decimalsSeen, distinctWords, numberStyleOf, readDates, recognizeSide, type DateReading, type NumberStyle } from "./read-file";
import { simpleMappingEdits, unchangedEdit, type FeeMeaning, type PnlMeaning } from "./simple-mapping";
import { bindCurrentImportSource, captureReviewedDetails, confirmReviewedDetails, openReviewRequests, unmappedFeeConvention, ReviewChanged, type ReviewedImportDetails } from "./review-actions";
import { TimezoneSelect, timezoneLabel } from "./TimezoneSelect";
import { SelectBox, selectClass } from "./SelectBox";
import { readSummary } from "./read-summary";
import type { InspectionView } from "@/lib/trading/import/session-inspection-contract";
import { futuresContractMonth } from "@/lib/trading/import/futures-contracts";
import type { SharedImportLayoutOffer } from "@/lib/trading/import/learning-contract";
import type { Platform } from "./platforms";

/*
 * Step 2, after the file is saved: say what the columns mean, once.
 *
 * Two parts (Astra's review, 2026-10-15). First the trader answers: which column is which, and
 * every meaning the importer must not guess (what fees include, profit before or after fees,
 * currency, signs, how numbers are written, day or month first, whether prices are rounded,
 * the timezone). "Check details" sends those answers as draft edits. Then the screen lists, in
 * plain words, exactly the interpretations the importer asks to confirm, and "Preview trades"
 * confirms only those, bound to the current file and draft. If anything changed, nothing is
 * accepted and the new list is shown.
 *
 * TODO(codex-4aj): Codex's hooks are ready on its branch (platform choice, shared layout offers,
 * suggestImportDatePatterns, suggestImportSideWords). They are wired in when the branches merge;
 * until then the local helpers in read-file.ts propose, and the trader always decides.
 */
type FieldKey = "timestamp" | "symbol" | "action" | "quantity" | "price" | "fees" | "pnl";
const FIELDS: readonly { key: FieldKey; label: string; required: boolean; target: CanonicalMappingTarget }[] = [
  { key: "timestamp", label: "Date and time", required: true, target: "timestamp" },
  { key: "symbol", label: "Symbol", required: true, target: "instrument.symbol" },
  { key: "action", label: "Buy or sell", required: true, target: "action" },
  { key: "quantity", label: "Quantity", required: true, target: "quantity" },
  { key: "price", label: "Price", required: true, target: "price" },
  { key: "fees", label: "Fees", required: false, target: "financial.commission" },
  { key: "pnl", label: "Profit or loss", required: false, target: "financial.reportedNetPnl" },
];
const PRESET_HEADERS: Record<string, readonly string[]> = {
  "ttp/desktop-executions": ["Date/Time", "Symbol", "Side", "Quantity", "Price", "Net P/L"],
  "ttp/web-executions": ["Date/Time", "Symbol", "Side", "Quantity", "Price", "Net P/L"],
  "ibkr/flex-stock-executions": ["Symbol", "Buy/Sell", "Quantity", "Price", "Date/Time", "CurrencyPrimary"],
  "tradovate/fills": ["_timestamp", "Contract", "B/S", "Quantity", "Price", "_tickSize", "commission"],
};
/* The column a recognized file keeps its date and time in. */
const PRESET_TIME: Record<string, string> = { "tradovate/fills": "_timestamp" };
const HEADER_FIELD: Record<string, string> = { "Date/Time": "Date and time", Symbol: "Symbol", Side: "Buy or sell", "Buy/Sell": "Buy or sell", Quantity: "Quantity", Price: "Price", "Net P/L": "Profit or loss", CurrencyPrimary: "Currency", _timestamp: "Date and time (UTC)", Contract: "Contract, and its month", "B/S": "Buy or sell", _tickSize: "Tick size", commission: "Commission" };

function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T | null; options: readonly (readonly [T, string])[]; onChange(value: T): void }) {
  return <div role="group" aria-label={label} className="bg-surface border-line mt-2.5 grid gap-1 rounded-2xl border p-1 sm:inline-grid sm:grid-flow-col">
    {options.map(([key, text]) => <button key={key} type="button" aria-pressed={key === value} onClick={() => onChange(key)} className={`rounded-xl px-4 py-2.5 text-left text-[0.875rem] leading-snug transition-colors duration-150 ${key === value ? "bg-surface-raised text-text border-line-strong border" : "text-muted hover:text-text border border-transparent"}`}>{text}</button>)}
  </div>;
}
const Question = ({ title, children }: { title: string; children: ReactNode }) => <div className="border-line border-t pt-5 first:border-t-0 first:pt-0"><p className="text-[0.9375rem] leading-snug font-medium">{title}</p>{children}</div>;

export function MatchStep({ controller, state, account, platform, onFeesMapped, onTimezone = () => {}, sharedOffer = null, offerNotice = null }: { controller: ImportUiController; state: ImportUiState; account: ImportUiAccount; platform: Platform | null; inputClass: string; onFeesMapped(mapped: boolean): void; onTimezone?(zone: string | null): void; sharedOffer?: SharedImportLayoutOffer | null; offerNotice?: string | null }) {
  const inspection = state.inspection!;
  const [keptPages, setKeptPages] = useState<{ digest: string; tries: number; pages: Readonly<Record<number, InspectionView>> }>({ digest: "", tries: 0, pages: {} });
  const pages = useMemo(() => [inspection, ...Object.values(state.inspectionPages), ...(keptPages.digest === inspection.artifactDigest ? Object.values(keptPages.pages) : [])], [inspection, state.inspectionPages, keptPages]);
  const columns = useMemo(() => {
    const byOrdinal = new Map<number, { ordinal: number; header: string; samples: string[] }>();
    for (const page of pages) {
      for (const column of page.columns) if (!byOrdinal.has(column.ordinal)) byOrdinal.set(column.ordinal, { ordinal: column.ordinal, header: column.emptyHeader ? `Column ${column.ordinal + 1}` : column.header, samples: [] });
      for (const row of page.sampleRows) for (const cell of row.cells) { const c = byOrdinal.get(cell.ordinal); if (c && !cell.truncated) c.samples.push(cell.text); }
    }
    return [...byOrdinal.values()].sort((a, b) => a.ordinal - b.ordinal);
  }, [pages]);
  const column = (ordinal: number | null) => columns.find(c => c.ordinal === ordinal) ?? null;
  const samples = (ordinal: number | null) => column(ordinal)?.samples ?? [];

  const draft = state.review?.report.state.draft ?? null;
  const savedColumn = (target: CanonicalMappingTarget) => { const input = draft?.entries.find(entry => entry.target === target)?.input; return input?.kind === "column" ? input.ordinal : null; };
  const savedFee = draft?.entries.find(entry => /^financial\.(commission|otherFee|executionFee|totalExecutionCost)$/.test(entry.target));
  const savedPnl = draft?.entries.find(entry => /^financial\.reported(Gross|Net)Pnl$/.test(entry.target));
  const suggested = (target: CanonicalMappingTarget) => inspection.suggestions.find(s => s.target === target)?.input.ordinal ?? null;
  const [choice, setChoice] = useState<Record<FieldKey, number | null>>(() => Object.fromEntries(FIELDS.map(f => [f.key, f.key === "fees" && savedFee?.input.kind === "column" ? savedFee.input.ordinal : f.key === "pnl" && savedPnl?.input.kind === "column" ? savedPnl.input.ordinal : savedColumn(f.target) ?? (f.required ? suggested(f.target) : null)])) as Record<FieldKey, number | null>);
  const [sides, setSides] = useState<Record<string, "buy" | "sell">>(() => Object.fromEntries(draft?.action?.mappings.map(item => [item.sourceValue, item.side]) ?? []));
  const [timezone, setTimezone] = useState(draft?.time?.timezone?.kind === "confirmed" ? draft.time.timezone.value : "");
  const [dateFormat, setDateFormat] = useState<string | null>(draft?.time?.format ?? null);
  const [currency, setCurrency] = useState(draft?.currency?.value ?? "");
  const currencies = useMemo(() => {
    const options = currencyOptions();
    return [...new Set([account.currency, ...options.common, ...options.others].filter(isCurrency))];
  }, [account.currency]);
  const [feeMeaning, setFeeMeaning] = useState<FeeMeaning | null>(savedFee?.target === "financial.commission" ? "commission" : savedFee?.target === "financial.totalExecutionCost" ? "total" : savedFee?.target === "financial.otherFee" ? "other" : null), [feeSign, setFeeSign] = useState<"cost-positive" | "cost-negative" | null>(draft?.feeSemantics?.sign ?? null);
  const [pnlMeaning, setPnlMeaning] = useState<PnlMeaning | null>(savedPnl?.target === "financial.reportedGrossPnl" ? "gross" : savedPnl ? "net" : null);
  const [numbers, setNumbers] = useState<NumberStyle | null>(() => { const transform = draft?.entries.find(entry => entry.target === "price")?.transforms.find(transform => transform.kind === "canonical-decimal" || transform.kind === "canonical-money"); return transform && (transform.kind === "canonical-decimal" || transform.kind === "canonical-money") ? {decimalSeparator: transform.decimalSeparator, groupingSeparator: transform.groupingSeparator} : null; });
  const [negativeMeans, setNegativeMeans] = useState<"signed-positive-buy" | "signed-positive-sell" | null>(draft?.action?.quantitySign === "signed-positive-buy" || draft?.action?.quantitySign === "signed-positive-sell" ? draft.action.quantitySign : null);
  const [exact, setExact] = useState<boolean | null>(draft?.workflowContext?.sourcePrecision.pricesAreExact ?? null), [rounded, setRounded] = useState<number | null>(draft?.workflowContext?.sourcePrecision.priceScale ?? null);
  const [shown, setShownValue] = useState<readonly ImportMappingConfirmationRequest[] | null>(null);
  const consentGeneration = useRef(0), choicesEdited = useRef(false);
  const [sharedApplied, setSharedApplied] = useState(false);
  const setShown = (value: readonly ImportMappingConfirmationRequest[] | null) => { consentGeneration.current++; if (value === null) choicesEdited.current = true; setShownValue(value); };
  useEffect(() => () => { consentGeneration.current++; }, []);
  const [shownReview, setShownReview] = useState<ReviewedImportDetails | null>(null);
  const [running, setRunning] = useState(false), [problem, setProblem] = useState<string | null>(null);
  /* Wide files (Tradovate has 25 columns) arrive in pages of 8. The controller drops its extra pages
     whenever the saved review reloads, but a file's columns never change, so the pages are kept here
     per file and each is fetched once, only while nothing else runs (the controller refuses a second
     operation with a "wait" message). A page that keeps failing stops after three tries. */
  const busy = state.busy, digest = inspection.artifactDigest, pageAttempts = useRef(new Map<string, number>()), fetching = useRef(false);
  const missingPages = Array.from({ length: inspection.columnPageCount }, (_, i) => i).filter(i => i > 0 && i !== inspection.columnPageIndex && !(keptPages.digest === digest && keptPages.pages[i]) && (pageAttempts.current.get(`${digest}:${i}`) ?? 0) < 3);
  const pagesLoading = missingPages.length > 0;
  const nextPage = missingPages[0] ?? null;
  useEffect(() => {
    if (busy || running || nextPage === null || fetching.current) return;
    const next = nextPage, key = `${digest}:${next}`;
    pageAttempts.current.set(key, (pageAttempts.current.get(key) ?? 0) + 1);
    fetching.current = true;
    void controller.inspectPage(next).finally(() => { fetching.current = false; }).then(() => {
      const page = controller.getSnapshot().inspectionPages[next];
      /* Always a new value, so a refused attempt is retried (up to three) instead of waiting forever. */
      setKeptPages(kept => ({ digest, tries: kept.tries + 1, pages: { ...(kept.digest === digest ? kept.pages : {}), ...(page?.artifactDigest === digest ? { [next]: page } : {}) } }));
    });
  }, [controller, busy, running, digest, nextPage, keptPages.tries]);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const ids = { tz: useId(), currency: useId(), decimals: useId() };

  const preset = useMemo(() => (draft?.entries.length && !draft.providerPreset ? null : (state.providerPresets ?? []).find(s => !platform || platform.presets?.includes(s.presetId))) ?? null, [state.providerPresets, platform, draft]);
  const stocks = account.markets.includes("stocks");

  /* The dates: every reading that fits; with more than one, the trader must pick. */
  const timeSamples = preset ? samples(columns.find(c => c.header === (PRESET_TIME[preset.presetId] ?? "Date/Time"))?.ordinal ?? null) : samples(choice.timestamp);
  const readings = readDates(timeSamples);
  const reading = readings.length === 1 ? readings[0]! : readings.find(r => r.format === dateFormat) ?? null;
  const words = distinctWords(samples(choice.action));
  const sideOf = (w: string) => recognizeSide(w) ?? Object.entries(sides).find(([word]) => word.normalize("NFKC").trim().toLowerCase() === w.normalize("NFKC").trim().toLowerCase())?.[1] ?? null;
  const numberCells = [choice.quantity, choice.price, choice.fees, choice.pnl].flatMap(o => samples(o));
  const fileNumbers = numberStyleOf(numberCells);
  const negativeQuantities = samples(choice.quantity).some(s => s.trim().startsWith("-"));
  /* Futures files: each contract's tick value, and one contract month read the way the importer reads it. */
  const futures = (() => {
    const at = (header: string) => columns.find(c => c.header === header)?.ordinal ?? null;
    const roots = [...new Set(samples(at("Product")).map(v => v.trim().toUpperCase()).filter(Boolean))];
    const contract = samples(at("Contract"))[0]?.trim(), traded = samples(at("_tradeDate"))[0]?.trim();
    const month = contract && traded ? futuresContractMonth(`${contract} ${traded}`) : null;
    const example = month ? `${contract} is ${new Date(`${month}-01T00:00:00Z`).toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" })}` : null;
    return { roots, example };
  })();
  const priceDecimals = decimalsSeen(samples(preset ? columns.find(c => c.header === "Price")?.ordinal ?? null : choice.price));

  const missing = preset ? [] : FIELDS.filter(f => f.required && choice[f.key] === null).map(f => f.label);
  const answered = (!!timezone || reading?.timezoneRequired === false) && exact !== null && (exact || rounded !== null) && (preset ? true :
    missing.length === 0 && !!reading && !!currency && words.length > 0 && words.every(w => sideOf(w)) &&
    (choice.fees === null || (!!feeMeaning && !!feeSign)) && (choice.pnl === null || !!pnlMeaning) &&
    (!!fileNumbers || !!numbers) && (!negativeQuantities || !!negativeMeans));

  async function step(work: () => Promise<void>) { await work(); const error = controller.getSnapshot().error; if (error) throw new Error(error); }
  const edit = (value: ImportMappingDraftEdit) => step(() => controller.edit(value));
  const showDetails = () => { const snapshot = captureReviewedDetails(controller.getSnapshot()); setShownReview(snapshot); setShown(snapshot?.requests ?? openReviewRequests(controller.getSnapshot())); };

  /* Part one: send the trader's answers. Nothing is confirmed here. */
  async function checkDetails() {
    const generation = consentGeneration.current;
    const operation = bindCurrentImportSource(controller, () => generation === consentGeneration.current);
    setRunning(true); setProblem(null);
    try {
      operation.check();
      /* Exact prices never reach the rounding bound, so their scale only records what was seen. */
      const precision = { pricesAreExact: exact!, priceScale: exact ? Math.min(priceDecimals, 12) : rounded! };
      if (preset) {
        await step(() => controller.applyProviderPreset(preset.presetId));
        operation.check();
        const format = controller.getSnapshot().review?.report.state.draft.time?.format ?? null;
        const pending: ImportMappingDraftEdit[] = [
          { version: 1, kind: "set-time", value: { format, timezone: reading?.timezoneRequired === false ? { kind: "from-source" } : { kind: "confirmed", value: timezone }, dstFold: "require-per-value" } },
          { version: 1, kind: "set-workflow-context", value: { version: 1, rowGranularity: "execution", sourcePrecision: precision, reportedPnlSplit: "unavailable" } },
        ];
        const currentDraft = controller.getSnapshot().review?.report.state.draft;
        const inertFeeConvention = currentDraft && unmappedFeeConvention(currentDraft);
        if (inertFeeConvention) pending.push(inertFeeConvention);
        operation.check();
        await step(() => controller.editBatch(pending));
        operation.check();
      } else {
        const pending = simpleMappingEdits({
          columns, timestamp: choice.timestamp!, symbol: choice.symbol!, action: choice.action!, quantity: choice.quantity!, price: choice.price!,
          fees: choice.fees === null ? null : { ordinal: choice.fees, meaning: feeMeaning!, sign: feeSign! },
          pnl: choice.pnl === null ? null : { ordinal: choice.pnl, meaning: pnlMeaning! },
          numbers: numbers ?? fileNumbers!, sides: words.map(word => ({ word, side: sideOf(word)! })),
          quantitySign: negativeQuantities ? negativeMeans! : "unsigned",
          dateFormat: reading!.format, timezone: reading!.timezoneRequired ? timezone : null, currency, precision,
          existingTargets: controller.getSnapshot().review?.report.state.draft.entries.map(e => e.target) ?? [],
        }).filter(value => !unchangedEdit(value, controller.getSnapshot().review?.report.state.draft ?? null));
        /* Answers already saved are not sent again, so checking after "Change answers" is quick. */
        setProgress({ done: 0, total: pending.length });
        operation.check();
        if (pending.length) await step(() => controller.editBatch(pending));
        operation.check();
        setProgress({ done: pending.length, total: pending.length });
      }
      operation.check();
      { const zone = controller.getSnapshot().review?.report.state.draft.time?.timezone; onTimezone(zone?.kind === "confirmed" ? zone.value : null); }
      onFeesMapped(controller.getSnapshot().review?.report.state.draft.entries.some(e => /^financial\.(commission|otherFee|executionFee|totalExecutionCost)$/.test(e.target)) ?? false);
      showDetails();
    } catch (error) { setProblem(error instanceof Error ? error.message : "Something went wrong. Try again."); }
    finally { operation.dispose(); setRunning(false); setProgress(null); }
  }

  /* Part two: confirm exactly what is listed on screen, then build the preview. */
  async function previewTrades() {
    const generation = consentGeneration.current;
    setRunning(true); setProblem(null);
    try {
      await confirmReviewedDetails(controller, shownReview, () => generation === consentGeneration.current);
    } catch (error) { if (error instanceof ReviewChanged && generation === consentGeneration.current) showDetails(); setProblem(error instanceof Error ? error.message : "Something went wrong. Try again."); }
    finally { setRunning(false); }
  }

  /* A built-in format's fee sign the trader still has to answer (the presets leave it open). */
  const presetFeeSignOpen = !!preset && !!draft && !!shown && draft.feeSemantics !== null && draft.feeSemantics.sign === null && draft.entries.some(e => /^financial\.(commission|otherFee|executionFee|totalExecutionCost)$/.test(e.target));
  async function answerPresetFeeSign(sign: "cost-positive" | "cost-negative") {
    setRunning(true); setProblem(null);
    try { await edit({ version: 1, kind: "set-fee-semantics", value: { sign, includes: draft!.feeSemantics!.includes } }); showDetails(); }
    catch (error) { setProblem(error instanceof Error ? error.message : "Something went wrong. Try again."); }
    finally { setRunning(false); }
  }

  const offeredChoices = sharedOffer ? sharedColumnChoices(sharedOffer, columns) : null;
  const canUseShared = !!offeredChoices && !draft?.entries.length && !choicesEdited.current && !sharedApplied;
  const useSharedColumns = () => {
    if (!canUseShared || !offeredChoices) return;
    setShown(null); setChoice(offeredChoices); setSharedApplied(true);
  };

  const select = (key: FieldKey, required: boolean) => <SelectBox><select aria-label={FIELDS.find(f => f.key === key)!.label} className={selectClass} value={choice[key] ?? ""} onChange={event => { setShown(null); setChoice(c => ({ ...c, [key]: event.target.value === "" ? null : Number(event.target.value) })); }}>
    <option value="">{required ? "Choose a column" : "Not in this file"}</option>
    {columns.map(c => <option key={c.ordinal} value={c.ordinal}>{c.header}</option>)}
  </select></SelectBox>;
  const change = <T,>(set: (v: T) => void) => (v: T) => { setShown(null); set(v); };

  if (!stocks && !preset) return <div className={`${glass.tile} max-w-3xl p-6 sm:p-7`}>
    <h2 className="text-[1.375rem] font-semibold tracking-[-0.02em]">Match your columns</h2>
    <p className="text-muted mt-2 max-w-[62ch] text-[0.9375rem] leading-relaxed">This account trades {account.markets.join(", ")}. The simple matcher handles stock files today. Futures, FX and crypto files need contract details, so use the detailed matcher for this file.</p>
    <div className="mt-6"><a className="text-text underline underline-offset-4" href={`/app/trades/import?mode=generic&account=${encodeURIComponent(state.accountId)}&session=${encodeURIComponent(state.sessionId)}`}>Open the detailed matcher</a></div>
  </div>;

  return <div className={`grid min-w-0 items-start gap-6 ${preset ? "lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]" : ""}`}>
    <div className={`${glass.tile} @container min-w-0 p-6 sm:p-7`}>
      <h2 className="text-[1.375rem] leading-tight font-semibold tracking-[-0.02em] break-words">{preset ? "Check your file" : "Match your columns"}</h2>
      <div className="bg-bg border-line mt-5 flex min-w-0 items-center gap-3.5 rounded-2xl border p-3.5">
        <span aria-hidden="true" className={`${glass.mono} text-muted grid size-10 shrink-0 place-items-center rounded-[0.5625rem] text-[0.75rem] font-semibold`}>CSV</span>
        <div className="min-w-0 flex-1"><p className="font-medium [overflow-wrap:anywhere]">{inspection.filename}</p><p className="text-faint text-[0.8125rem]">{inspection.rowCount} rows, {inspection.columnCount} columns</p></div>
      </div>
      {!preset && sharedOffer && offeredChoices && <div className="border-line mt-4 rounded-xl border p-3.5 text-[0.875rem]"><p>{sharedOffer.status === "official" ? "Vertsai knows these column matches." : "Traders with this file have suggested column matches."} Check each meaning below.</p><button type="button" disabled={!canUseShared || running || !!state.busy} className="text-text mt-2 underline underline-offset-4 disabled:opacity-50" onClick={useSharedColumns}>{sharedApplied ? "Suggested columns selected" : "Use suggested columns"}</button></div>}
      {!preset && offerNotice && <p role="status" className="text-muted mt-4 text-[0.8125rem]">{offerNotice}</p>}
      {!preset && <div className="mt-5">{FIELDS.map(f => <div key={f.key} className="border-line grid min-w-0 gap-2.5 border-b py-4 last:border-b-0 @min-[32rem]:grid-cols-[9.5rem_minmax(0,1fr)] @min-[32rem]:items-start @min-[32rem]:gap-3.5">
        <div><p className="font-medium">{f.label}</p><p className="text-faint text-[0.75rem]">{f.required ? "Required" : "Optional"}</p></div>
        <div className="min-w-0 w-full">
          {select(f.key, f.required)}
          {samples(choice[f.key])[0] ? <p className="text-muted mt-2 text-[0.8125rem] [overflow-wrap:anywhere]">First value: <span className="text-text font-mono text-[0.78rem]">{samples(choice[f.key])[0]}</span></p> : null}
        </div>
      </div>)}</div>}

      <div className="bg-bg border-line mt-6 space-y-5 rounded-2xl border p-5">
        {!preset && words.length > 0 && <Question title="Buy and sell words in your file">
          {words.some(w => recognizeSide(w)) && <p className="text-muted mt-1 text-[0.8125rem]">{words.filter(w => recognizeSide(w)).join(" and ")} recognized.</p>}
          {words.filter(w => !recognizeSide(w)).map(w => <div key={w} className="mt-2.5"><span className="bg-surface-raised rounded-lg px-2.5 py-1 font-mono text-[0.78rem]">{w}</span><span className="text-muted ml-2 text-[0.8125rem]">means</span>
            <Choice label={`${w} means`} value={sides[w] ?? null} options={[["buy", "Buy"], ["sell", "Sell"]] as const} onChange={change((v: "buy" | "sell") => setSides(s => ({ ...s, [w]: v })))} /></div>)}
          {words.some(w => /^(long|short)$/i.test(w)) && <p className="text-faint mt-2 text-[0.75rem]">Long and Short can describe a position rather than a buy or sell, so we ask.</p>}
        </Question>}
        {!preset && negativeQuantities && <Question title="Some quantities are negative. What does a negative quantity mean?"><Choice label="Negative quantities" value={negativeMeans} options={[["signed-positive-buy", "A sell"], ["signed-positive-sell", "A buy"]] as const} onChange={v => { setShown(null); setNegativeMeans(v); }} /></Question>}
        {!preset && choice.fees !== null && <Question title={`What does “${column(choice.fees)?.header}” include?`}>
          <Choice label="Fees include" value={feeMeaning} options={[["commission", "Commission only"], ["total", "All fees and commission"], ["other", "Other fees, not commission"]] as const} onChange={v => { setShown(null); setFeeMeaning(v); }} />
          <p className="mt-5 text-[0.9375rem] leading-snug font-medium">How are fees written?</p><p className="text-muted mt-1 text-[0.8125rem]">The file shows <span className="text-text font-mono">{samples(choice.fees).find(s => s.trim()) ?? "nothing yet"}</span>.</p>
          <Choice label="Fee sign" value={feeSign} options={[["cost-positive", "As positive amounts"], ["cost-negative", "As negative amounts"]] as const} onChange={v => { setShown(null); setFeeSign(v); }} />
        </Question>}
        {!preset && choice.pnl !== null && <Question title={`Is “${column(choice.pnl)?.header}” before or after fees?`}><Choice label="Profit or loss" value={pnlMeaning} options={[["net", "After fees"], ["gross", "Before fees"]] as const} onChange={v => { setShown(null); setPnlMeaning(v); }} /></Question>}
        {!preset && <Question title="Which currency are the amounts in?"><div className="mt-2"><SelectBox className="max-w-[16rem]"><select id={ids.currency} aria-label="Currency" className={selectClass} value={currency} onChange={event => change(setCurrency)(event.target.value)}><option value="" disabled>Choose the currency</option>{currencies.map(c => <option key={c} value={c}>{c}{c === account.currency ? " (this account)" : ""}</option>)}</select></SelectBox></div></Question>}
        {!preset && !fileNumbers && numberCells.length > 0 && <Question title="How does your file write numbers?"><Choice label="Number style" value={numbers ? (numbers.decimalSeparator === "." ? "dot" : "comma") : null} options={[["dot", "1,234.56"], ["comma", "1.234,56"]] as const} onChange={change((v: "dot" | "comma") => setNumbers(v === "dot" ? { decimalSeparator: ".", groupingSeparator: "," } : { decimalSeparator: ",", groupingSeparator: "." }))} /></Question>}
        <Question title="Are these prices the exact fill prices?">
          <Choice label="Price precision" value={exact === null ? null : exact ? "exact" : "rounded"} options={[["exact", "Yes, exact fill prices"], ["rounded", "No, the platform rounds them"]] as const} onChange={change((v: "exact" | "rounded") => setExact(v === "exact"))} />
          {exact === false && <div className="mt-3"><label htmlFor={ids.decimals} className="text-muted text-[0.8125rem]">Rounded to how many decimal places?</label><div className="mt-2"><SelectBox className="max-w-[10rem]"><select id={ids.decimals} className={selectClass} value={rounded ?? ""} onChange={event => change(setRounded)(Number(event.target.value))}><option value="" disabled>Choose</option>{[0, 1, 2, 3, 4, 5, 6].map(n => <option key={n} value={n}>{n}</option>)}</select></SelectBox></div></div>}
        </Question>
        {reading?.timezoneRequired !== false && <Question title="Which timezone are the times in?"><div className="mt-2"><SelectBox className="max-w-md"><TimezoneSelect id={ids.tz} value={timezone} onChange={change(setTimezone)} className={selectClass} /></SelectBox></div><p className="text-muted mt-2 text-[0.8125rem]">Use the timezone your platform shows. Every timezone is in the list. We never guess it.</p></Question>}
        {!preset && readings.length > 0 && <Question title="The first trade in your file">
          <p className="text-faint mt-1 font-mono text-[0.78rem]">{readings[0]!.raw}</p>
          {reading ? <p className="mt-0.5 text-[1.0625rem] font-medium tracking-[-0.01em]">{reading.example}{reading.timezoneRequired && timezone ? `, ${timezoneLabel(timezone)} time` : ""}</p> : <p className="text-muted mt-1 text-[0.875rem]">This date could be read two ways. Which comes first?</p>}
          {readings.length > 1 && <Choice label="Day or month first" value={dateFormat} options={readings.map(r => [r.format, r.order === "mdy" ? `Month first: ${r.example}` : r.order === "dmy" ? `Day first: ${r.example}` : r.example] as const)} onChange={v => { setShown(null); setDateFormat(v); }} />}
        </Question>}
        {!preset && choice.timestamp !== null && readings.length === 0 && <p className="text-caution text-[0.875rem]">We can’t read the dates in “{column(choice.timestamp)?.header}”. Check it’s the date and time column.</p>}
      </div>

      {shown && <div className="border-line-strong mt-6 rounded-2xl border p-5">
        <h3 className="text-[0.9375rem] font-semibold">We’ll read your file like this</h3>
        <p className="text-muted mt-1 text-[0.8125rem]">Check these before you preview. Previewing confirms exactly these details for this file.</p>
        <div className="mt-5 space-y-5">{readSummary(draft, shown, readings, futures).map(group => <div key={group.title}>
          <h4 className="text-faint text-[0.8125rem] font-medium">{group.title}</h4>
          <dl className="mt-2 grid gap-x-5 gap-y-2 @min-[32rem]:grid-cols-[9.5rem_minmax(0,1fr)]">{group.lines.map(line => <div key={`${group.title}:${line.label}:${line.value}`} className="contents"><dt className="text-muted text-[0.875rem]">{line.label}</dt><dd className="text-[0.875rem] leading-snug [overflow-wrap:anywhere]">{line.value}</dd></div>)}</dl>
        </div>)}</div>
        {presetFeeSignOpen && <div className="mt-4"><Question title="How are fees written in this file?"><Choice label="Fee sign" value={null} options={[["cost-positive", "As positive amounts"], ["cost-negative", "As negative amounts"]] as const} onChange={v => void answerPresetFeeSign(v)} /></Question></div>}
        <p className="text-faint mt-4 text-[0.75rem]">Nothing is imported yet. You’ll see your trades first.</p>
      </div>}
      {(problem || state.error) && <p role="alert" className="border-line-strong bg-bg mt-5 rounded-xl border p-3.5 text-[0.875rem] [overflow-wrap:anywhere]">{problem ?? state.error}</p>}
      <div className="mt-6 flex flex-wrap items-center gap-4">
        {shown
          ? <><Button type="button" variant="primary" disabled={running || !!state.busy || presetFeeSignOpen} onClick={() => void previewTrades()}>{running ? "Checking your trades" : "Preview trades"}</Button><button type="button" className="text-muted text-[0.9375rem] underline underline-offset-4" onClick={() => setShown(null)}>Change answers</button></>
          : <Button type="button" variant="primary" disabled={!answered || running || !!state.busy || pagesLoading} onClick={() => void checkDetails()}>{running ? (progress?.total ? "Saving your answers" : "Checking") : "Check details"}</Button>}
        {!shown && !preset && missing.length > 0 && <p className="text-faint text-[0.8125rem]">Still to match: {missing.join(", ")}</p>}
      </div>
    </div>
    {preset && <div className={`${glass.tile} min-w-0 p-6 sm:p-7`}>
      <div className="flex items-center gap-2.5"><span aria-hidden="true" className="bg-accent size-[9px] rounded-full" /><h3 className="text-[1rem] font-semibold">We recognize this {platform ? `${platform.name} file` : "file"}</h3></div>
      <p className="text-muted mt-1.5 text-[0.8125rem]">Your columns are matched already. Check they look right.</p>
      <div className="mt-4 space-y-2">{(PRESET_HEADERS[preset.presetId] ?? []).map(h => <div key={h} className="grid grid-cols-[minmax(0,1fr)_1.5rem_minmax(0,1fr)] items-center gap-1.5">
        <span className="bg-bg border-line text-muted rounded-[0.625rem] border px-3 py-2 font-mono text-[0.78rem] break-all">{h}</span><span aria-hidden="true" className="bg-line-strong h-px" /><span className="bg-surface-raised rounded-[0.625rem] px-3 py-2 text-[0.84rem]">{HEADER_FIELD[h] ?? h}</span>
      </div>)}</div>
      <p className="text-muted mt-4 text-[0.8125rem]">{preset.profileDescription}</p>
    </div>}
  </div>;
}

/* What each confirmation request means, in the trader's words: the exact value that will be confirmed. */
const LABEL: Partial<Record<string, string>> = { timestamp: "Date and time", "instrument.symbol": "Symbol", action: "Buy or sell", quantity: "Quantity", price: "Price", "instrument.market": "Market", quantityUnit: "Quantity unit", "instrument.settlementCurrency": "Settlement currency", "financial.commission": "Commission", "financial.totalExecutionCost": "All fees", "financial.otherFee": "Other fees", "financial.reportedNetPnl": "Profit or loss after fees", "financial.reportedGrossPnl": "Profit or loss before fees" };
export function describe(request: ImportMappingConfirmationRequest, draft: ImportMappingDraft | null, dates: readonly DateReading[] = []): { title: string; value: string } {
  if (!draft) return { title: "Detail", value: request.target };
  const entry = draft.entries.find(e => e.target === request.target);
  const label = LABEL[request.target] ?? request.target;
  if (request.kind === "mapping" && entry) return describeMappingEntry(entry);
  if (request.kind === "action-semantics") return { title: "Buy and sell", value: `${draft.action?.mappings.map(m => `${m.sourceValue} means ${m.side === "buy" ? "Buy" : "Sell"}`).join(", ") ?? ""}. ${draft.action?.quantitySign === "unsigned" ? "Quantities have no sign." : draft.action?.quantitySign === "signed-positive-buy" ? "A negative quantity is a sell." : "A negative quantity is a buy."}` };
  if (request.kind === "date-format") { const r = dates.find(d => d.format === draft.time?.format); return { title: "Dates", value: r ? `${r.order === "mdy" ? "month first" : r.order === "dmy" ? "day first" : "year first"}, so ${r.raw} is ${r.example}` : `written as ${draft.time?.format ?? ""}` }; }
  if (request.target === "timestamp.dstFold") { const exact = confirmationMeaning(request, draft); return { title: "Daylight-saving time", value: exact.value }; }
  if (request.kind === "timezone") return { title: "Timezone", value: draft.time?.timezone?.kind === "confirmed" ? `${timezoneLabel(draft.time.timezone.value)} time` : "from the file" };
  if (request.target === "financial.commission.denomination") return { title: "Commission currency", value: draft.moneyDenominations?.map(binding => `Read commission currency from column “${binding.column.header}” (column ${binding.column.ordinal + 1})`).join("; ") || "No commission currency column is set" };
  if (request.confirmationRef.includes("execution-cost-total")) { const exact = confirmationMeaning(request, draft); return { title: "All fees", value: exact.value }; }
  if (request.kind === "currency") return { title: "Currency", value: draft.currency?.value ?? "from each row" };
  if (request.kind === "fee-semantics") return { title: "Fees", value: draft.entries.some(e => /^financial\.(commission|otherFee|executionFee|totalExecutionCost)$/.test(e.target)) ? `${draft.feeSemantics?.includes === "total-execution-cost" ? "all fees and commission" : draft.feeSemantics?.includes === "other-fee" ? "other fees" : "commission"}, written as ${draft.feeSemantics?.sign === "cost-negative" ? "negative" : draft.feeSemantics?.sign === "cost-positive" ? "positive" : "not yet selected"} amounts after the column transformations` : "not in this file, so they stay unknown" };
  if (request.kind === "financial-allocation") return { title: label, value: draft.financialSemantics.filter(item => item.target === request.target).map(financialMeaning).join(" ") || "No financial declaration is set" };
  const fallback = confirmationMeaning(request, draft);
  return { title: fallback.title, value: fallback.value === "Review the current matching context." ? `${fallback.value} Exact detail: ${fallback.exactValue}; accepted value: ${request.acceptedValue}` : fallback.value };
}

function describeMappingEntry(entry: MappingEntry): { title: string; value: string } {
    const input = entry.input;
    const value = input.kind === "column" ? `column “${input.header}”` : input.kind === "constant" ? `constant “${input.value}”` : input.kind === "unavailable" ? `${input.state}: ${input.reason}` : `${input.operation}: columns ${input.inputs.map(column => `“${column.header}”`).join(", ")}, joined with ${JSON.stringify(input.separator)}`;
    const separator = (value: string | null) => value === null ? "none" : value === " " ? "a space" : `“${value}”`;
    const transformations = entry.transforms.map(transform => transform.kind === "trim" ? "trim surrounding spaces" : transform.kind === "uppercase" ? "use uppercase letters" : transform.kind === "lowercase" ? "use lowercase letters" : transform.kind === "negate-decimal" ? "reverse the sign (multiply by −1)" : transform.kind === "absolute-decimal" ? "use the absolute amount (remove a negative sign)" : transform.kind === "futures-contract-month" ? "read the contract month from the contract" : transform.kind === "futures-tick-value" ? "look up the tick value in Vertsai’s contract list" : `${transform.kind === "canonical-money" ? `read money in ${transform.currency}` : "read numbers"} with decimal separator ${separator(transform.decimalSeparator)} and grouping separator ${separator(transform.groupingSeparator)}`);
    return { title: LABEL[entry.target] ?? entry.target, value: `${value}${transformations.length ? `; in order: ${transformations.join("; ")}` : "; no transformations"}` };
}
export function mappingDescriptions(draft: ImportMappingDraft | null): readonly {title: string; value: string}[] {
  return draft?.entries.filter(entry => entry.input.kind !== "constant").map(describeMappingEntry) ?? [];
}

function financialMeaning(item: ImportMappingDraft["financialSemantics"][number]): string {
  return `scope ${item.scope}; basis ${item.basis}; authority ${item.authority}; completeness ${item.completeness}${item.target === "financial.totalExecutionCost" ? `; exactly included component columns: ${item.executionCostTotal.includesComponentTargets.map(target => LABEL[target] ?? target).join(", ") || "none"}` : ""}`;
}
export function financialDescriptions(draft: ImportMappingDraft | null): readonly {title: string; value: string}[] {
  return draft?.financialSemantics.map(item => ({title: `${LABEL[item.target] ?? item.target} meaning`, value: financialMeaning(item)})) ?? [];
}

/** A shared layout can suggest dropdowns only. No draft, numeric/fee/currency/precision authority. */
export function sharedColumnChoices(offer: SharedImportLayoutOffer, columns: readonly {ordinal: number; header: string}[]): Record<FieldKey, number | null> | null {
  if (offer.layout.rowKind !== "execution" || offer.layout.headers.length !== columns.length || columns.some(column => offer.layout.headers[column.ordinal] !== column.header)) return null;
  const find = (...targets: CanonicalMappingTarget[]) => offer.layout.columns.find(column => targets.includes(column.target))?.ordinal ?? null;
  const choice = {timestamp: find("timestamp"), symbol: find("instrument.symbol"), action: find("action"), quantity: find("quantity"), price: find("price"), fees: find("financial.commission", "financial.otherFee", "financial.executionFee", "financial.totalExecutionCost"), pnl: find("financial.reportedGrossPnl", "financial.reportedNetPnl")};
  return choice.timestamp !== null && choice.symbol !== null && choice.action !== null && choice.quantity !== null && choice.price !== null ? choice : null;
}

