"use client";

import { ArrowLeft, ArrowRight, Check, ChevronDown, FileText, Upload, Wallet } from "lucide-react";
import Link from "next/link";
import { useActionState, useRef, useState } from "react";

import { importAction } from "@/app/app/trades/import/actions";
import { Button, ButtonLink } from "@/components/ui/Button";
import { formatPrice } from "@/lib/trading/formatting";
import { cn } from "@/lib/cn";
import { SectionLabel } from "@/components/ui/SectionLabel";
import {
  EMPTY_IMPORT_STATE,
  type ImportPreview,
  type PreviewTrade,
} from "@/lib/trading/import/preview";

/**
 * Import trades.
 *
 * ─── The file is held in state, not in the DOM ─────────────────────────────────────
 *
 * React resets a form once its action completes, and a file input is uncontrolled — so
 * reading the file for the preview left the input empty while a separate piece of state
 * went on displaying the name. The page showed a chosen file and posted nothing, and the
 * server answered the only way it could: choose a file. Nothing was broken on the server
 * and nothing was broken in the preview; the two had simply stopped agreeing about what
 * the browser was holding.
 *
 * So the File itself is the state. The filename on screen is read from it rather than
 * tracked alongside it, and each submission builds its own FormData from that same
 * object — which means the thing shown and the thing sent cannot drift apart, whatever
 * React does to the form in between.
 *
 * ─── Nothing is uploaded until it is confirmed ─────────────────────────────────────
 *
 * The file is posted twice: once to be read, once to be committed. Nothing is stored in
 * between — no bucket, no draft document, no session row — so a trader who closes the tab
 * at the preview has left no trace anywhere. The commit re-reads the file from scratch;
 * the browser's own reconstruction is never trusted, only its choice of what to leave out.
 *
 * ─── Money is never computed here ──────────────────────────────────────────────────
 *
 * Every figure below arrived from the server, derived by the same builder that will store
 * the trade. This component formats and nothing else.
 */
export interface ImportAccount {
  id: string;
  name: string;
  /** The prop firm or broker, where the account records one. Never invented. */
  firm: string | null;
  currency: string;
  markets: string[];
}

export interface ImportSource {
  provider: string;
  label: string;
  needsTimezone: boolean;
}
export interface ResumableImport {
  id: string;
  accountId: string;
  state: "preparing" | "ready" | "applying" | "retryable-failure";
  expected: number;
  processed: number;
  committed: number;
  duplicates: number;
  startedAt: string;
}

/**
 * The importer, and the one thing that outlives a run of it.
 *
 * ─── Why starting again is a remount ───────────────────────────────────────────────
 *
 * "Import another file" was a link to the page it was already on, which Next correctly
 * treats as going nowhere: the route does not change, the component never unmounts, and
 * every piece of state from the finished import — the result, the preview, the file, the
 * exclusions — survives untouched. The screen redrew itself identically, which from the
 * outside is a button that does nothing.
 *
 * A finished import has a lot of state and most of it lives in useActionState, which has
 * no setter to clear. So the whole workflow is remounted instead: one counter here, used
 * as its key. Everything inside is born fresh, including the file input, which is what
 * lets the same file be chosen again.
 *
 * The destination and the clock are deliberately outside that key. They are answers about
 * the trader rather than about one file, and asking for them twice in a row would be the
 * wrong kind of clean slate.
 */
export function TradeImport({
  accounts,
  sources,
  rememberedTimezone,
  resumableJobs,
}: {
  accounts: ImportAccount[];
  sources: ImportSource[];
  rememberedTimezone: string | null;
  resumableJobs: ResumableImport[];
}) {
  const [attempt, setAttempt] = useState(0);
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? "");
  const [timezone, setTimezone] = useState(
    rememberedTimezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
  );

  return (
    <ImportWorkflow
      key={attempt}
      accounts={accounts}
      sources={sources}
      accountId={accountId}
      onAccountChange={setAccountId}
      timezone={timezone}
      onTimezoneChange={setTimezone}
      onRestart={() => setAttempt((n) => n + 1)}
      resumableJobs={resumableJobs}
    />
  );
}

function ImportWorkflow({
  accounts,
  sources,
  accountId,
  onAccountChange,
  timezone,
  onTimezoneChange,
  onRestart,
  resumableJobs,
}: {
  accounts: ImportAccount[];
  sources: ImportSource[];
  accountId: string;
  onAccountChange: (id: string) => void;
  /*
   * Proposed from the browser, never applied silently: shown before the file is read and
   * again in the preview, so a wrong clock is something a trader sees rather than
   * something they discover in their trading days a month later.
   */
  timezone: string;
  onTimezoneChange: (zone: string) => void;
  onRestart: () => void;
  resumableJobs: ResumableImport[];
}) {
  /* One state, because there is one question: what happened last time this was submitted. */
  const [state, dispatch, pending] = useActionState(importAction, EMPTY_IMPORT_STATE);

  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [currencyConfirmation, setCurrencyConfirmation] = useState<{ file: File; accountId: string; currency: string } | null>(null);
  const [editingZone, setEditingZone] = useState(false);
  const [dragging, setDragging] = useState(false);

  const chosen = accounts.find((account) => account.id === accountId) ?? null;

  /** Which button was pressed, read at click time rather than inferred from the event. */
  const intentRef = useRef<"preview" | "commit" | "resume">("preview");
  const resumeRef = useRef<{ jobId: string; accountId: string } | null>(null);

  /*
   * Handed to <form action>, so React owns the action and the transition around it.
   *
   * ─── Why not a hand-rolled dispatch ──────────────────────────────────────────────
   *
   * It was one — startTransition(() => dispatch(data)) from a submit handler — and after a
   * successful import the entire application stopped responding. Not this page: the
   * sidebar, sign out, every link. Next routes with <Link>, and a <Link> navigates inside
   * a React transition; a transition that never settles leaves every later one queued
   * behind it, so the DOM stays painted and nothing commits. Handing the action to the
   * form instead puts its lifecycle where React can close it, which is what every other
   * form in this product already does.
   *
   * The file is still injected from state rather than read off the DOM — React empties a
   * file input once an action completes, and that is a separate bug this must not undo.
   */
  function onSubmit(data: FormData) {
    data.set("intent", intentRef.current);
    if (intentRef.current === "resume" && resumeRef.current) {
      data.set("accountId", resumeRef.current.accountId);
      data.set("jobId", resumeRef.current.jobId);
      data.delete("file");
      dispatch(data);
      return;
    }
    data.set("accountId", accountId);
    data.set("timezone", timezone);
    if (file && currencyConfirmation?.file === file && currencyConfirmation.accountId === accountId && currencyConfirmation.currency === chosen?.currency) {
      data.set("confirmedCurrency", currencyConfirmation.currency);
    } else data.delete("confirmedCurrency");
    if (file) data.set("file", file);
    else data.delete("file");
    if (intentRef.current === "commit") for (const key of excluded) data.append("exclude", key);
    dispatch(data);
  }

  const shown = state.preview;
  const done = state.stage === "done";

  const steps = [
    { label: "Account", done: chosen !== null },
    { label: "File", done: file !== null },
    { label: "Review", done: shown !== null },
    { label: "Import", done },
  ];

  const into = state.preview?.accountName;

  return (
    <div className="mx-auto w-full max-w-[72rem] pt-10 pb-24">
      <BackToTrades />

      {!done ? (
        <header className="mt-6 flex flex-wrap items-end justify-between gap-x-10 gap-y-3">
          <div className="min-w-0">
            <SectionLabel as="p">Import</SectionLabel>
            <h1 className="mt-4 text-[clamp(1.6rem,2.8vw,2.125rem)] leading-[1.1] font-light tracking-[-0.03em]">
              Import trades
            </h1>
          </div>
          {/* Said once, while it is still news. Once a file is read the page gets out of the way. */}
          {!shown ? (
            <p className="text-muted max-w-[44ch] text-small">
              Vertsai reads your broker&apos;s fills and works out the trades they made up.
              Nothing is saved until you have looked at what it found.
            </p>
          ) : null}
        </header>
      ) : null}

      <Rail steps={steps} className="mt-8" />

      {/*
       * Always rendered, and never silently. An outcome that read the file and found
       * nothing to do is not a fault, so it is not dressed as one; a failure before
       * anything could be read is.
       */}
      {state.message ? (
        <p
          role="status"
          className={cn(
            "mt-7 max-w-[64ch] border-l-2 py-1.5 pl-5 text-body",
            state.stage === "preview" ? "border-accent/40 text-muted" : "border-error text-error",
          )}
        >
          {state.message}
          {state.diagnostics?.some(issue=>issue.code==="generic-review-required")&&<Link className="ml-2 underline underline-offset-4" href="/app/trades/import?mode=generic">Review in Generic CSV</Link>}
        </p>
      ) : null}

      {/*
       * One form for every state of this screen, including the finished one.
       *
       * It is not conditionally rendered on purpose. An action settling into a tree that no
       * longer contains its own form is the shape the freeze took, and a form that outlives
       * every state it can be in cannot get into that position again.
       */}
      <form
        action={onSubmit}
        className={cn(!done && "border-line bg-surface mt-7 rounded-2xl border")}
      >
      {done ? (
        <div className="mt-12">
          <span className="border-accent/40 text-accent inline-flex size-9 items-center justify-center rounded-full border">
            <Check className="size-4" strokeWidth={2} aria-hidden="true" />
          </span>
          <h1 className="mt-6 max-w-[24ch] text-[clamp(1.75rem,3.2vw,2.5rem)] leading-[1.05] font-light tracking-[-0.032em] text-balance">
            {state.created} {state.created === 1 ? "trade" : "trades"} imported
            {into ? ` into ${into}` : ""}.
          </h1>
          <p className="text-muted mt-4 max-w-[56ch] text-body">
            They are ordinary trades now — the same records as anything you enter by hand.
            Review them whenever you are ready; Vertsai has not written a review for any of them.
          </p>
          {state.skipped ? (
            <p className="text-faint mt-2.5 max-w-[56ch] text-small">
              {state.skipped} {state.skipped === 1 ? "was" : "were"} already there, so{" "}
              {state.skipped === 1 ? "it was" : "they were"} left alone.
            </p>
          ) : null}
          <div className="mt-8 flex flex-wrap gap-3">
            <ButtonLink href="/app/trades" variant="primary" size="lg">View trades</ButtonLink>
            {/*
              * type="button" matters: this sits inside the import form, and a button
              * without one submits.
              */}
            <Button type="button" onClick={onRestart} variant="secondary" size="lg">
              Import another file
            </Button>
          </div>
        </div>
      ) : (
        <>
        {!shown && resumableJobs.length > 0 ? (
          <div className="border-line border-b px-6 py-4">
            <p className="label text-faint">Unfinished imports</p>
            <div className="mt-3 flex flex-wrap gap-3">
              {resumableJobs.map((job) => (
                <Button
                  key={job.id}
                  type="submit"
                  variant="secondary"
                  size="md"
                  disabled={pending}
                  onClick={() => {
                    intentRef.current = "resume";
                    resumeRef.current = { jobId: job.id, accountId: job.accountId };
                  }}
                >
                  Resume {job.processed} of {job.expected}
                </Button>
              ))}
            </div>
            <p className="text-faint mt-2 text-small">The approved plan is already stored. The CSV is not needed again.</p>
          </div>
        ) : null}
        {/*
         * Where they land, and what they come from. The two halves are given different
         * marks rather than different sizes — a destination and a source are different
         * kinds of thing, and one glyph each says so more quietly than a heading would.
         */}
        <div className="grid gap-x-10 gap-y-7 p-6 md:grid-cols-2">
          <div className="min-w-0">
            <span className="text-faint flex items-center gap-2">
              <Wallet className="size-3.5" strokeWidth={1.5} aria-hidden="true" />
              <label className="label" htmlFor="import-account">
                Which account are these trades from?
              </label>
            </span>

            <div className="relative mt-3">
              <select
                id="import-account"
                name="accountId"
                value={accountId}
                onChange={(event) => onAccountChange(event.target.value)}
                className="border-line bg-bg hover:border-line-strong focus:border-accent w-full appearance-none rounded-xl border py-3 pr-11 pl-4 text-[1.0625rem] leading-tight outline-none transition-colors duration-200"
              >
                {accounts.map((account) => (
                  <option key={account.id} value={account.id}>
                    {accountLabel(account)}
                  </option>
                ))}
              </select>
              <ChevronDown
                className="text-faint pointer-events-none absolute top-1/2 right-4 size-4 -translate-y-1/2"
                strokeWidth={1.5}
                aria-hidden="true"
              />
            </div>

            <Link
              href="/app/accounts"
              className="text-faint hover:text-accent group mt-2.5 inline-flex items-center gap-1.5 text-small transition-colors duration-200"
            >
              Manage accounts
              <ArrowRight
                className="size-3.5 transition-transform duration-200 group-hover:translate-x-0.5"
                strokeWidth={2}
                aria-hidden="true"
              />
            </Link>
          </div>

          <div className="min-w-0">
            <span className="text-faint flex items-center gap-2">
              <FileText className="size-3.5" strokeWidth={1.5} aria-hidden="true" />
              <span className="label">Your broker&apos;s export</span>
            </span>

            {/*
             * A control the height of the select beside it, not a dashed box the height of
             * a card. Choosing a file is the moment this page stops being a form and starts
             * being a job, so the row answers: the dashes close up, the mark turns, and it
             * says what it is holding.
             */}
            <label
              onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={(event) => {
                event.preventDefault();
                setDragging(false);
                const dropped = event.dataTransfer.files[0];
                if (dropped) setFile(dropped);
              }}
              className={cn(
                "mt-3 flex cursor-pointer items-center gap-3 rounded-xl border px-4 py-3 transition-colors duration-200",
                dragging
                  ? "border-accent bg-accent/5"
                  : file
                    ? "border-line bg-bg"
                    : "border-line-strong bg-bg border-dashed hover:border-accent/50",
              )}
            >
              <input
                ref={fileRef}
                type="file"
                accept=".csv,text/csv,text/plain"
                className="sr-only"
                onChange={(event) => setFile(event.target.files?.[0] ?? null)}
              />

              {file ? (
                <Check className="text-accent size-4 shrink-0" strokeWidth={2} aria-hidden="true" />
              ) : (
                <Upload className="text-faint size-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
              )}

              <span className="min-w-0 flex-1 truncate text-[1.0625rem] leading-tight">
                {file ? (
                  file.name
                ) : (
                  <>
                    <span className="font-medium">Choose a file</span>
                    <span className="text-muted"> or drag it here</span>
                  </>
                )}
              </span>

              <span className="text-faint shrink-0 text-small">
                {file ? "Change" : "Browse"}
              </span>
            </label>

            <p className="text-faint mt-2.5 truncate text-small">
              {file
                ? `${kilobytes(file.size)} · ${sources.map((source) => source.label).join(", ")}`
                : sources.length > 0
                  ? `CSV exports from ${sources.map((source) => source.label).join(", ")}`
                  : "CSV exports from supported brokers"}
            </p>
          </div>
        </div>

        {/* ── the clock, stated rather than assumed, and quieter than either ── */}
        <div className="border-line flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t px-6 py-3.5">
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
            <span className="label text-faint">Times in this file</span>
            {editingZone ? (
              <input
                value={timezone}
                onChange={(event) => onTimezoneChange(event.target.value)}
                onBlur={() => setEditingZone(false)}
                autoFocus
                aria-label="Timezone these times are written in"
                className="border-line bg-bg focus:border-accent w-[18rem] max-w-full rounded-lg border px-3 py-1 text-small outline-none"
              />
            ) : (
              <>
                <span className="text-small">{timezone}</span>
                <button
                  type="button"
                  onClick={() => setEditingZone(true)}
                  className="text-faint hover:text-accent text-small transition-colors duration-200"
                >
                  Change
                </button>
              </>
            )}
          </div>
          <p className="text-faint max-w-[54ch] text-small">
            This export writes wall-clock times with no zone in them; Vertsai uses this one to
            place each fill on a trading day.
          </p>
        </div>

        {chosen && file ? (
          <label className="border-line flex items-start gap-3 border-t px-6 py-3.5 text-small">
            <input
              type="checkbox"
              className="mt-1 accent-[var(--accent)]"
              checked={currencyConfirmation?.file === file && currencyConfirmation.accountId === accountId && currencyConfirmation.currency === chosen.currency}
              onChange={(event) => setCurrencyConfirmation(event.target.checked ? { file, accountId, currency: chosen.currency } : null)}
            />
            If this export omits currency labels, I confirm its amounts are in {chosen.currency}.
          </label>
        ) : null}

        {!shown ? (
          <div className="border-line flex flex-wrap items-center gap-4 border-t px-6 py-4">
            <Button
              type="submit"
              name="intent"
              value="preview"
              onClick={() => { intentRef.current = "preview"; }}
              variant="primary"
              size="md"
              disabled={pending || !file}
            >
              {pending ? "Reading…" : "Read file"}
            </Button>
            <span className="text-faint text-small">
              {file ? "Nothing is saved until you confirm." : "Choose a file to continue."}
            </span>
          </div>
        ) : null}

        {/* ── what Vertsai made of it ──────────────────────────────────────── */}
        {shown ? (
          <>
            <div className="border-line border-t px-6 py-5">
              {/*
               * The moment the file became trades, drawn as the arithmetic it is. Two
               * figures and an arrow says what a paragraph would have to explain.
               */}
              <div className="flex flex-wrap items-baseline gap-x-4 gap-y-2">
                <span className="text-[1.375rem] leading-none font-light tracking-[-0.02em] tabular-nums">
                  {shown.fills}
                </span>
                <span className="text-muted text-small">
                  {shown.fills === 1 ? "fill" : "fills"}
                </span>
                <ArrowRight className="text-accent size-4" strokeWidth={1.5} aria-hidden="true" />
                <span className="text-[1.375rem] leading-none font-light tracking-[-0.02em] tabular-nums">
                  {shown.counts.total}
                </span>
                <span className="text-muted text-small">
                  {shown.counts.total === 1 ? "trade reconstructed" : "trades reconstructed"}
                </span>
                <span className="text-faint ml-auto text-small">
                  {shown.fromTradingDay}
                  {shown.toTradingDay !== shown.fromTradingDay ? ` – ${shown.toTradingDay}` : ""} ·{" "}
                  {shown.providerLabel} · {shown.timezone}
                </span>
              </div>

              {shown.counts.alreadyImported > 0 || shown.counts.overlapping > 0 || shown.counts.refused > 0 ? (
                <p className="text-muted mt-3 text-small">
                  {[
                    shown.counts.alreadyImported > 0 ? `${shown.counts.alreadyImported} already in Vertsai` : null,
                    shown.counts.overlapping > 0 ? `${shown.counts.overlapping} continue a position already here` : null,
                    shown.counts.refused > 0 ? `${shown.counts.refused} could not be read` : null,
                  ].filter(Boolean).join(" · ")}
                  {" — left out."}
                </p>
              ) : null}

              {shown.counts.unexplained > 0 ? (
                <p className="border-error text-error mt-3 max-w-[70ch] border-l-2 py-1 pl-4 text-small">
                  {shown.counts.unexplained}{" "}
                  {shown.counts.unexplained === 1 ? "trade does" : "trades do"} not agree with the
                  figure {shown.providerLabel} reported, by more than its price precision can
                  explain. Vertsai kept its own arithmetic and adopted nothing — look before importing.
                </p>
              ) : null}

              {shown.counts.reconciled > 0 ? (
                <p className="text-faint mt-2.5 max-w-[70ch] text-small">
                  {shown.counts.reconciled}{" "}
                  {shown.counts.reconciled === 1 ? "trade uses" : "trades use"} the realised figure
                  from {shown.providerLabel}: its export rounds prices, and the difference is small
                  enough to be that rounding and nothing else.
                </p>
              ) : null}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[56rem] border-collapse text-small">
                <thead>
                  <tr className="border-line text-faint border-y text-left">
                    <th className="label py-2.5 pr-3 pl-6 font-normal">Import</th>
                    <th className="label py-2.5 pr-3 font-normal">Symbol</th>
                    <th className="label py-2.5 pr-3 font-normal">Side</th>
                    <th className="label py-2.5 pr-3 text-right font-normal">Qty</th>
                    <th className="label py-2.5 pr-3 text-right font-normal">Entry</th>
                    <th className="label py-2.5 pr-3 text-right font-normal">Exit</th>
                    <th className="label py-2.5 pr-3 font-normal">Day</th>
                    <th className="label py-2.5 pr-3 text-right font-normal">Fills</th>
                    <th className="label py-2.5 pr-3 text-right font-normal">Net</th>
                    <th className="label py-2.5 pr-6 font-normal">Broker</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.trades.map((trade) => (
                    <Row
                      key={trade.key}
                      trade={trade}
                      currency={accounts.find((a) => a.id === shown.accountId)?.currency ?? "USD"}
                      excluded={excluded.has(trade.key)}
                      onToggle={() =>
                        setExcluded((held) => {
                          const next = new Set(held);
                          if (next.has(trade.key)) next.delete(trade.key);
                          else next.add(trade.key);
                          return next;
                        })
                      }
                    />
                  ))}
                </tbody>
              </table>
            </div>

            {shown.warnings.length > 0 || shown.rowErrors.length > 0 ? (
              <div className="border-line border-t px-6 py-5">
                <p className="label text-faint">What Vertsai noticed</p>
                <ul className="text-muted mt-3 space-y-1.5 text-small">
                  {shown.rowErrors.map((issue, index) => (
                    <li key={`e${index}`}>
                      {issue.line > 0 ? `Line ${issue.line}: ` : ""}{issue.message}
                    </li>
                  ))}
                  {shown.warnings.map((warning, index) => (
                    <li key={`w${index}`}>Line {warning.line}: {warning.message}</li>
                  ))}
                </ul>
              </div>
            ) : null}

            <div className="border-line flex flex-wrap items-center gap-4 border-t px-6 py-4">
              <Button
                type="submit"
                name="intent"
                value="commit"
                onClick={() => {
                  if (state.importId && state.accountId) {
                    intentRef.current = "resume";
                    resumeRef.current = { jobId: state.importId, accountId: state.accountId };
                  } else intentRef.current = "commit";
                }}
                variant="primary"
                size="md"
                disabled={pending || (!state.importId && selected(shown, excluded) === 0)}
              >
                {pending
                  ? state.importId ? "Resuming…" : "Importing…"
                  : state.importId
                    ? "Resume import"
                    : `Import ${selected(shown, excluded)} ${selected(shown, excluded) === 1 ? "trade" : "trades"}`}
              </Button>
              <ButtonLink href="/app/trades" variant="secondary" size="md">Cancel</ButtonLink>
              <span className="text-faint text-small">{state.importId ? "Completed items remain safely recorded." : "Nothing has been saved yet."}</span>
            </div>
          </>
        ) : null}
        </>
      )}
      </form>
    </div>
  );
}

/**
 * Where this workflow came from.
 *
 * Import is a thing a trader does to their trades, not a place of its own, and the sidebar
 * cannot say that — it only says which section is lit. One line of type is enough to make
 * the relationship obvious and to get back.
 */
function BackToTrades() {
  return (
    <Link
      href="/app/trades"
      className="text-faint hover:text-text group inline-flex items-center gap-2 text-small transition-colors duration-200"
    >
      <ArrowLeft
        className="size-3.5 transition-transform duration-200 group-hover:-translate-x-0.5"
        strokeWidth={2}
        aria-hidden="true"
      />
      Trades
    </Link>
  );
}

/**
 * Four steps on a rail.
 *
 * Borrowed rather than invented: this is the device Home already uses for the getting
 * started sequence, and the marketing site for anything that happens in order. An import
 * is four decisions in a fixed order, so it belongs on the same rail — and reusing it
 * means this screen reads as part of the product rather than as a page of its own.
 *
 * A step that is done keeps its place and gets a mark. Nothing counts down, nothing fills
 * up, and no step is ever a target — it is a description of where the trader is, which is
 * the only honest thing a progress indicator can be when every step is one click.
 */
function Rail({ steps, className }: { steps: { label: string; done: boolean }[]; className?: string }) {
  return (
    <nav aria-label="Import steps" className={cn("relative", className)}>
      <div
        aria-hidden="true"
        className="bg-line absolute top-[7px] left-[7px] hidden h-px w-[calc(100%-14px)] sm:block"
      />
      <ol className="grid grid-cols-2 gap-x-5 gap-y-4 sm:grid-cols-4">
        {steps.map((step) => (
          <li key={step.label} className="relative">
            <span
              aria-hidden="true"
              className={cn(
                "bg-bg relative z-10 flex size-[15px] items-center justify-center rounded-full border transition-colors duration-200",
                step.done ? "border-accent" : "border-line-strong",
              )}
            >
              <span
                className={cn(
                  "bg-accent size-[5px] rounded-full transition-opacity duration-200",
                  step.done ? "opacity-100" : "opacity-0",
                )}
              />
            </span>
            <span
              className={cn(
                "mt-3 block text-small transition-colors duration-200",
                step.done ? "text-text" : "text-faint",
              )}
            >
              {step.label}
            </span>
          </li>
        ))}
      </ol>
    </nav>
  );
}

/** A file's size, at the only precision worth showing for a text export. */
function kilobytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} bytes`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function accountLabel(account: { name: string; firm: string | null; currency: string }): string {
  const head = account.firm ? `${account.firm} — ${account.name}` : account.name;
  return `${head} · ${account.currency}`;
}

function selected(preview: ImportPreview, excluded: Set<string>): number {
  return preview.trades.filter(
    (trade) => trade.ok && trade.classification.kind === "new" && !excluded.has(trade.key),
  ).length;
}

function Row({
  trade,
  currency,
  excluded,
  onToggle,
}: {
  trade: PreviewTrade;
  currency: string;
  excluded: boolean;
  onToggle: () => void;
}) {
  const importable = trade.ok && trade.classification.kind === "new";
  const note =
    trade.classification.kind === "already-imported"
      ? "Already imported"
      : trade.classification.kind === "overlapping"
        ? `Continues a position already here (${trade.classification.knownFills} of ${trade.fills} fills known)`
        : trade.problem;

  /*
   * Said once, per trade, in plain terms. A trader does not need the bound or the word
   * "adjustment" — they need to know which number is being stored and why it is not the
   * one the exported prices come to.
   */
  const pnlNote = trade.unexplained
    ? `The exported prices come to ${money(trade.derivedNetPnlMinor, currency)}, and the source reports ` +
      `${money(trade.reportedNetPnlMinor, currency)}. That gap is larger than rounding can explain, so ` +
      `Vertsai is storing its own figure. Worth checking before you import this one.`
    : trade.reconciled
      ? `The exported prices come to ${money(trade.derivedNetPnlMinor, currency)}. The source reports ` +
        `${money(trade.reportedNetPnlMinor, currency)}, and the difference is within what its rounding ` +
        `accounts for — so that is what will be stored.`
      : null;

  return (
    <>
      <tr className={`border-line border-b ${importable && !excluded ? "" : "text-faint"}`}>
        <td className="py-3 pr-3">
          {importable ? (
            <input
              type="checkbox"
              checked={!excluded}
              onChange={onToggle}
              aria-label={`Import ${trade.symbol}`}
              className="size-4"
            />
          ) : (
            <span aria-hidden="true">—</span>
          )}
        </td>
        <td className="py-3 pr-3 font-medium">{trade.symbol}</td>
        <td className="py-3 pr-3">{trade.direction ?? "—"}</td>
        <td className="py-3 pr-3 text-right tabular-nums">{trade.quantity ?? "—"}</td>
        <td className="py-3 pr-3 text-right tabular-nums">{price(trade, trade.avgEntry)}</td>
        <td className="py-3 pr-3 text-right tabular-nums">
          {trade.avgExit === null && trade.status === "open" ? "open" : price(trade, trade.avgExit)}
        </td>
        <td className="py-3 pr-3 tabular-nums">{trade.tradingDay ?? "—"}</td>
        <td className="py-3 pr-3 text-right tabular-nums">{trade.fills}</td>
        <td className={`py-3 pr-3 text-right tabular-nums ${tone(trade.netPnlMinor)}`}>
          {money(trade.netPnlMinor, currency)}
        </td>
        <td className="py-3 tabular-nums">
          {trade.reportedNetPnlMinor === null ? (
            "—"
          ) : (
            <span className={trade.unexplained ? "text-error" : "text-faint"}>
              {money(trade.reportedNetPnlMinor, currency)}
              {trade.reconciled ? " · used" : ""}
              {trade.unexplained ? " · not used" : ""}
            </span>
          )}
        </td>
      </tr>
      {note || pnlNote ? (
        <tr className="border-line border-b">
          <td />
          <td colSpan={9} className="pb-3 text-small">
            {note ? <span className="text-faint">{note}</span> : null}
            {note && pnlNote ? <br /> : null}
            {pnlNote ? (
              <span className={trade.unexplained ? "text-error" : "text-faint"}>{pnlNote}</span>
            ) : null}
          </td>
        </tr>
      ) : null}
    </>
  );
}

/**
 * A price, at the precision its market is actually quoted in.
 *
 * A weighted average carries far more decimals than any price was ever quoted at — an
 * entry blended across three fills lands on 1.2541666667, which is arithmetic showing its
 * working rather than a number a trader recognises. formatPrice is the helper the trades
 * table already uses for these two columns, and it trims to the market's own scale while
 * keeping what actually distinguishes one average from another.
 *
 * Display only. The value it is handed keeps every digit, and nothing derived from it —
 * here or on commit — sees anything but the full precision.
 */
function price(trade: PreviewTrade, value: string | null): string {
  if (value === null) return "—";
  return formatPrice(value, trade.input.market, trade.input.instrument);
}

/* Emerald for a gain, red for a loss, neutral for nothing — the product's own rule. */
function tone(minor: number | null): string {
  if (minor === null || minor === 0) return "";
  return minor > 0 ? "text-accent" : "text-error";
}

function money(minor: number | null, currency: string): string {
  if (minor === null) return "—";
  return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(minor / 100);
}
