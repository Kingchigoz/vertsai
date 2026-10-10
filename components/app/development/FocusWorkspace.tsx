"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { Activity, ArrowRight, ArrowUpRight, ChevronDown, CircleDashed, CircleSlash, Equal, LoaderCircle, MessageCircle, Pause, Play, RotateCcw, Sparkles, TrendingDown, TrendingUp, TriangleAlert, Wallet, type LucideIcon } from "lucide-react";

import { changeFocusAction } from "@/app/app/development/actions";
import { StartForm } from "@/components/app/coach/room/StartForm";
import { buttonClassName } from "@/components/ui/Button";
import { cn } from "@/lib/cn";
import type { LifecycleAction } from "@/lib/development/store";
import type { Progress } from "@/lib/development/types";
import type { FocusView, OutcomeRow, Tone } from "@/lib/development/view";
import { formatPnl, money } from "@/lib/trading/money";

import { PastFocuses, type PastFocusView } from "./PastFocuses";
import { SituationTrack } from "./SituationTrack";
import { SURFACE_CLASS } from "./surface";

/**
 * Development, with a focus: the trader's one current piece of work, and how it is going.
 *
 * ─── The composition ────────────────────────────────────────────────────────────────
 *
 *   the focus      what they are working on (the behaviour, in their words) and how it is going
 *                  (one sentence, Vertsai's count) on one side; the evidence on the other: the
 *                  situation track, every qualifying situation either side of the start, each side
 *                  carrying its own rate. Stacked until the panel is wide enough for both.
 *   the ledger     what changed lately and over the focus's life, how those trades turned out
 *                  (context, never the verdict), how Vertsai measures it, and the trader's history
 *
 * It answers, in order: what am I working on, how am I doing, what changed, what evidence, what
 * next. One focus, one sentence, one picture; everything else one step down.
 *
 * ─── What every control does ────────────────────────────────────────────────────────
 *
 *   Ask Coach        starts (or reopens, for the same evidence) a Coach conversation about this
 *                    focus: Coach reads the stored focus itself (lib/development/coach-handoff)
 *   Pause / Resume   situations while paused are not counted
 *   Close focus      opens the choice, beside the control that opened it, to mark it done or set it
 *                    aside; both keep it in history. Vertsai never closes a focus by itself
 *   Keep going       after a review is suggested: no new suggestion for a while
 *   Re-record        when older history changed enough that the comparison no longer holds; a
 *                    second step shows the recorded and the current starting rate first
 *   Open in Insights the Insight it came from, when it came from one
 */
export function FocusWorkspace({ view, revision, past }: { view: FocusView; revision: number; past: PastFocusView[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [busy, setBusy] = useState<LifecycleAction | null>(null);
  const [error, setError] = useState<string | null>(null);
  /* Where the close choice is open: beside the review strip's action, or beside the focus's own. */
  const [closing, setClosing] = useState<"strip" | "actions" | null>(null);

  const act = (action: LifecycleAction) => {
    setBusy(action);
    setError(null);
    startTransition(async () => {
      const result = await changeFocusAction(view.id, revision, action);
      if (!result.ok) setError(result.error);
      setBusy(null);
      setClosing(null);
      router.refresh();
    });
  };

  const paused = view.lifecycle === "paused";
  const nothingYet = !view.since;
  /*
   * One primary action, and it is what the evidence points to: closing when a review says so,
   * re-recording when the starting point no longer holds, otherwise Coach once there is something
   * to talk about.
   */
  const coachPrimary = !nothingYet && !paused && !view.review?.completes && !view.baselineDecision;

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-text text-[2rem] leading-tight font-semibold tracking-[-0.02em]">Development</h1>
          <p className="text-muted mt-1 text-[0.9375rem]">What you are working on, and whether it is changing.</p>
        </div>
        <p className="text-muted hidden items-center gap-2 pt-2 text-small sm:inline-flex">
          <Wallet className="size-3.5" strokeWidth={2} aria-hidden="true" />
          <span className="sr-only">Following: </span>
          <span className="max-w-[22rem] truncate" title={view.scope.long}>
            {view.scope.short}
          </span>
        </p>
      </header>

      <div className="grid gap-6 2xl:grid-cols-[minmax(0,1fr)_26rem] 2xl:items-start">
        <section aria-label="Your focus" className={cn(SURFACE_CLASS, "@container")}>
          <span aria-hidden="true" className={cn("pointer-events-none absolute -top-56 -left-48 size-[38rem] rounded-full blur-3xl", view.tone === "accent" ? "bg-accent/[0.09]" : view.tone === "attention" ? "bg-caution/[0.05]" : "bg-text/[0.035]")} />

          {view.review ? (
            <ReviewStrip view={view} busy={busy} onClose={() => setClosing((c) => (c === "strip" ? null : "strip"))} closing={closing === "strip"} onKeepGoing={() => act("keep-going")}>
              <CloseChoice id="close-from-review" trigger="close-trigger-review" open={closing === "strip"} completes={view.review.completes} busy={busy} disabled={pending} onChoose={act} onCancel={() => setClosing(null)} />
            </ReviewStrip>
          ) : null}

          {/*
           * Stacked until the panel can hold both comfortably: the statement, then the evidence.
           * Wide, the statement holds the left and the track the right, so a wide screen carries
           * evidence rather than gaps.
           */}
          <div className="relative grid @6xl:grid-cols-[minmax(0,34rem)_minmax(0,1fr)]">
            <div className="flex min-w-0 flex-col px-6 pt-6 pb-7 sm:px-8 sm:pt-7">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <StatusChip label={view.label} tone={view.tone} progress={view.progress} paused={paused} />
                <span className="text-faint text-[0.75rem]">Since {view.startedOn}</span>
                <span className="text-muted inline-flex min-w-0 items-center gap-1.5 text-[0.75rem] sm:hidden">
                  <Wallet className="size-3 shrink-0" strokeWidth={2} aria-hidden="true" />
                  <span className="truncate">{view.scope.short}</span>
                </span>
              </div>
              <h2 className="text-text mt-5 text-[1.75rem] leading-[1.12] font-semibold tracking-[-0.025em] text-balance sm:text-[2.125rem]">{view.title}</h2>
              <p className="text-text/80 mt-3 max-w-[48ch] text-[1rem] leading-relaxed">{view.behaviour}</p>

              <div className="border-accent/60 mt-7 max-w-[56ch] border-l pl-4">
                <p className="text-text text-[1.0625rem] leading-snug font-medium text-pretty">{view.headline}</p>
                {view.comparison ? <p className="text-muted mt-1.5 text-[0.9375rem] leading-relaxed text-pretty">{view.comparison}</p> : null}
              </div>

              {view.baselineDecision ? <BaselineDecision decision={view.baselineDecision} busy={busy} disabled={pending} onReset={() => act("reset-baseline")} /> : null}

              {view.pausedSince ? <p className="text-muted mt-5 text-small">Paused since {view.pausedSince}. Situations while it is paused are not counted.</p> : null}

              <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
                {view.coachStamp ? (
                  <StartForm subject={{ kind: "development", focusId: view.id, stamp: view.coachStamp }}>
                    {({ pending: opening, error: coachError }) => (
                      <>
                        <button
                          type="submit"
                          disabled={opening}
                          className={buttonClassName({ variant: coachPrimary ? "primary" : "secondary", size: "md", className: "w-full transition-[background-color,scale] active:scale-[0.97] sm:w-auto" })}
                        >
                          {opening ? <LoaderCircle className="size-4 motion-safe:animate-spin" aria-hidden="true" /> : <MessageCircle className="size-4" strokeWidth={2} aria-hidden="true" />}
                          {opening ? "Opening Coach" : "Ask Coach about this"}
                        </button>
                        {coachError ? <p className="text-error mt-2 text-small">{coachError}</p> : null}
                      </>
                    )}
                  </StartForm>
                ) : null}
                {paused ? (
                  <button type="button" onClick={() => act("resume")} disabled={pending} className={buttonClassName({ variant: "primary", size: "md", className: "w-full transition-[background-color,scale] active:scale-[0.97] sm:w-auto" })}>
                    {busy === "resume" ? <LoaderCircle className="size-4 motion-safe:animate-spin" aria-hidden="true" /> : <Play className="size-4" strokeWidth={2} aria-hidden="true" />}
                    Resume
                  </button>
                ) : (
                  <button type="button" onClick={() => act("pause")} disabled={pending || view.progress === "scope-unavailable"} className={buttonClassName({ variant: "secondary", size: "md", className: "w-full transition-[background-color,scale] active:scale-[0.97] sm:w-auto" })}>
                    {busy === "pause" ? <LoaderCircle className="size-4 motion-safe:animate-spin" aria-hidden="true" /> : <Pause className="size-4" strokeWidth={2} aria-hidden="true" />}
                    Pause
                  </button>
                )}
                {view.review ? null : (
                  <button
                    type="button"
                    id="close-trigger-actions"
                    aria-expanded={closing === "actions"}
                    aria-controls="close-from-actions"
                    onClick={() => setClosing((c) => (c === "actions" ? null : "actions"))}
                    className="text-muted hover:text-text focus-visible:outline-accent-ink inline-flex min-h-10 items-center justify-center gap-1.5 rounded-md px-1 text-small font-medium transition-colors duration-150 focus-visible:outline-2"
                  >
                    Close focus
                    <ChevronDown className={cn("size-3.5 transition-transform duration-200", closing === "actions" && "rotate-180")} strokeWidth={2} aria-hidden="true" />
                  </button>
                )}
              </div>
              {view.review ? null : <CloseChoice id="close-from-actions" trigger="close-trigger-actions" open={closing === "actions"} completes={false} busy={busy} disabled={pending} onChoose={act} onCancel={() => setClosing(null)} />}
              {error ? (
                <p role="alert" className="text-error mt-4 text-small">
                  {error}
                </p>
              ) : null}
            </div>

            {/* The evidence: every situation either side of the start, each side with its rate. */}
            <div className={cn("border-line relative flex min-w-0 flex-col border-t px-6 pt-6 pb-6 transition-opacity duration-200 sm:px-8 @6xl:border-t-0 @6xl:border-l @6xl:pt-7 @6xl:pb-7", paused && "opacity-60")}>
              <SituationTrack
                track={view.track}
                legend={view.legend}
                label={view.trackLabel}
                empty={`Your next ${view.situation.one} will appear here.`}
                figures={{
                  start: view.start ? { value: view.start.value, detail: view.start.detail } : null,
                  since: view.since ? { value: view.since.value, detail: view.since.detail } : { value: "None yet", detail: "", placeholder: true },
                  sinceTone: view.tone === "accent" ? "accent" : "plain",
                }}
              />
              {view.change || view.progress === "building" ? (
                <p className="text-faint mt-4 text-[0.75rem] leading-relaxed">
                  {view.change ? (
                    <span className={cn("font-semibold", view.tone === "accent" ? "text-accent-ink" : view.tone === "attention" ? "text-caution" : "text-text/85")}>{view.change}.</span>
                  ) : (
                    `A rate from a handful of ${view.situation.many} would mean little, so this shows the count until there are enough.`
                  )}
                </p>
              ) : null}
            </div>
          </div>
        </section>

        <div className="flex flex-col gap-6">
          <Ledger view={view} />
          {past.length ? <PastFocuses past={past} /> : null}
        </div>
      </div>
    </div>
  );
}

const PROGRESS_ICON: Record<Progress, LucideIcon> = {
  building: CircleDashed,
  tracking: Activity,
  improving: TrendingUp,
  steady: Equal,
  "below-start": TrendingDown,
  "baseline-changed": TriangleAlert,
  "scope-unavailable": CircleSlash,
};

function StatusChip({ label, tone, progress, paused }: { label: string; tone: Tone; progress: Progress; paused: boolean }) {
  const Icon = paused ? Pause : PROGRESS_ICON[progress];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-2 rounded-full py-1 pr-3 pl-1.5 text-[0.75rem] font-medium transition-colors duration-200",
        tone === "accent" ? "bg-accent/10 text-accent-ink" : tone === "attention" ? "bg-caution/12 text-caution" : "bg-surface-raised text-text/85",
      )}
    >
      <span aria-hidden="true" className={cn("grid size-5 place-items-center rounded-full", tone === "accent" ? "bg-accent/15" : tone === "attention" ? "bg-caution/15" : "bg-text/[0.07]")}>
        <Icon className="size-3" strokeWidth={2.25} />
      </span>
      {label}
    </span>
  );
}

function ReviewStrip({ view, busy, closing, onClose, onKeepGoing, children }: { view: FocusView; busy: LifecycleAction | null; closing: boolean; onClose: () => void; onKeepGoing: () => void; children: React.ReactNode }) {
  const review = view.review!;
  return (
    <div className="border-line bg-accent/[0.06] in-[[data-theme=light]]:bg-accent/[0.08] relative border-b px-6 py-5 transition-[opacity,translate] duration-[240ms] ease-[cubic-bezier(0.23,1,0.32,1)] motion-safe:starting:-translate-y-1 motion-safe:starting:opacity-0 sm:px-8">
      <span aria-hidden="true" className="bg-accent absolute inset-y-4 left-0 w-0.5 rounded-r-full" />
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <p className="text-text inline-flex items-center gap-2 text-[0.9375rem] font-semibold">
            <Sparkles className="text-accent-ink size-4" strokeWidth={1.75} aria-hidden="true" />
            {review.title}
          </p>
          <p className="text-text/80 mt-1 max-w-[70ch] text-small leading-relaxed">{review.body}</p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-3">
          <button
            type="button"
            id="close-trigger-review"
            aria-expanded={closing}
            aria-controls="close-from-review"
            onClick={onClose}
            className={buttonClassName({ variant: review.completes && !closing ? "primary" : "secondary", size: "md", className: "transition-[background-color,scale] active:scale-[0.97]" })}
          >
            {review.completes ? "Close this focus" : "Close focus"}
          </button>
          <button type="button" onClick={onKeepGoing} className="text-muted hover:text-text focus-visible:outline-accent-ink inline-flex min-h-10 items-center gap-1.5 rounded-md px-1 text-small font-medium transition-colors duration-150 focus-visible:outline-2">
            {busy === "keep-going" ? <LoaderCircle className="size-3.5 motion-safe:animate-spin" aria-hidden="true" /> : null}
            Keep going
          </button>
        </div>
      </div>
      {children}
    </div>
  );
}

/**
 * Closing is always the trader's choice, and both ways keep the focus in their history. Opens where
 * it was asked for, and takes focus to its first choice so a keyboard or a phone lands on it.
 */
function CloseChoice({ id, trigger, open, completes, busy, disabled, onChoose, onCancel }: { id: string; trigger: string; open: boolean; completes: boolean; busy: LifecycleAction | null; disabled: boolean; onChoose: (a: LifecycleAction) => void; onCancel: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  /* Closing without choosing hands focus back to what opened it, so a keyboard never lands on the page itself. */
  const cancel = () => {
    onCancel();
    document.getElementById(trigger)?.focus();
  };
  useEffect(() => {
    if (!open) return;
    const el = box.current;
    if (!el) return;
    el.querySelector<HTMLButtonElement>("button")?.focus({ preventScroll: true });
    el.scrollIntoView({ block: "nearest", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [open]);
  return (
    <div
      id={id}
      ref={box}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          cancel();
        }
      }}
      className={cn("grid transition-[grid-template-rows,opacity] duration-[220ms] ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none", open ? "grid-rows-[1fr]" : "grid-rows-[0fr] opacity-0")}
      inert={!open}
    >
      <div className="min-h-0 overflow-hidden">
        <div className="border-line mt-5 border-t pt-5">
          <p className="text-text text-small font-medium">How do you want to close this focus?</p>
          <p className="text-muted mt-1 max-w-[60ch] text-small leading-relaxed">Either way it stays in your history, with everything Vertsai counted. Then you can choose what to work on next.</p>
          <div className="mt-4 flex flex-col gap-2.5 sm:flex-row sm:flex-wrap">
            <button type="button" disabled={disabled} onClick={() => onChoose("complete")} className={buttonClassName({ variant: completes ? "primary" : "secondary", size: "md", className: "w-full transition-[background-color,scale] active:scale-[0.97] sm:w-auto" })}>
              {busy === "complete" ? <LoaderCircle className="size-4 motion-safe:animate-spin" aria-hidden="true" /> : null}
              Mark as done
            </button>
            <button type="button" disabled={disabled} onClick={() => onChoose("set-aside")} className={buttonClassName({ variant: "secondary", size: "md", className: "w-full transition-[background-color,scale] active:scale-[0.97] sm:w-auto" })}>
              {busy === "set-aside" ? <LoaderCircle className="size-4 motion-safe:animate-spin" aria-hidden="true" /> : null}
              Set it aside
            </button>
            <button type="button" onClick={cancel} className="text-muted hover:text-text focus-visible:outline-accent-ink inline-flex min-h-10 items-center justify-center rounded-md px-2 text-small font-medium transition-colors duration-150 focus-visible:outline-2">
              Cancel
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * The starting point no longer matches the trader's history. The decision sits under the sentence
 * that names it, and re-recording takes a second step that shows what changes: the rate recorded
 * then, and the rate the same rule gives from the history as it is now.
 */
function BaselineDecision({ decision, busy, disabled, onReset }: { decision: NonNullable<FocusView["baselineDecision"]>; busy: LifecycleAction | null; disabled: boolean; onReset: () => void }) {
  const [confirming, setConfirming] = useState(false);
  const confirm = useRef<HTMLButtonElement>(null);
  const start = useRef<HTMLButtonElement>(null);
  /* Focus follows the step: onto the confirmation when it appears, back to the first step when declined. */
  const [moved, setMoved] = useState(false);
  useEffect(() => {
    if (!moved) return;
    (confirming ? confirm : start).current?.focus();
  }, [confirming, moved]);
  const step = (next: boolean) => {
    setMoved(true);
    setConfirming(next);
  };
  return (
    <div className="mt-5 max-w-[56ch]">
      <p className="text-muted text-small leading-relaxed">
        {decision.differing} {decision.differing === 1 ? "situation" : "situations"} from before you started changed afterwards: trades edited, removed or imported. Until you re-record, Vertsai keeps counting but does not compare.
      </p>
      {confirming ? (
        <div className="border-line mt-4 border-t pt-4">
          <p className="text-text text-small">
            Recorded on {decision.recordedOn}: <span className="font-semibold tabular-nums">{decision.recorded}</span>. From your history as it is now: <span className="font-semibold tabular-nums">{decision.now ?? "no starting point"}</span>.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button ref={confirm} type="button" disabled={disabled} onClick={onReset} className={buttonClassName({ variant: "primary", size: "md", className: "transition-[background-color,scale] active:scale-[0.97]" })}>
              {busy === "reset-baseline" ? <LoaderCircle className="size-4 motion-safe:animate-spin" aria-hidden="true" /> : null}
              Re-record from my history now
            </button>
            <button type="button" onClick={() => step(false)} className="text-muted hover:text-text focus-visible:outline-accent-ink inline-flex min-h-10 items-center rounded-md px-1 text-small font-medium transition-colors duration-150 focus-visible:outline-2">
              Not now
            </button>
          </div>
        </div>
      ) : (
        <button ref={start} type="button" onClick={() => step(true)} className={buttonClassName({ variant: "primary", size: "md", className: "mt-4 transition-[background-color,scale] active:scale-[0.97]" })}>
          <RotateCcw className="size-4" strokeWidth={2} aria-hidden="true" />
          Re-record starting point
        </button>
      )}
    </div>
  );
}

function Ledger({ view }: { view: FocusView }) {
  return (
    <aside aria-label="About this focus" className={cn(SURFACE_CLASS, "flex flex-col")}>
      {view.notices.length ? (
        <ul className="border-line flex flex-col gap-3 border-b px-6 py-5">
          {view.notices.map((notice) => (
            <li key={notice.text} className={cn("text-small leading-relaxed", notice.tone === "attention" ? "text-text/85" : "text-muted")}>
              {notice.tone === "attention" ? <TriangleAlert className="text-caution mr-2 inline size-3.5 -translate-y-px" strokeWidth={2} aria-hidden="true" /> : null}
              {notice.text}
            </li>
          ))}
        </ul>
      ) : null}

      <section className="px-6 py-5">
        <h3 className="text-text text-[0.9375rem] font-semibold">What changed</h3>
        <p className="text-muted mt-2 text-small leading-relaxed">{view.latest ?? (view.since ? "Nothing new since the latest situation. This updates when your trades change." : `Nothing yet. This updates when your next ${view.situation.one} is in your trades.`)}</p>
        {view.history.length > 1 ? (
          <ol className="mt-4 flex flex-col gap-2.5">
            {view.history.map((h, i) => (
              <li key={`${h.at}-${i}`} className="flex items-baseline gap-3 text-small">
                <span className="text-faint w-12 shrink-0 tabular-nums">{h.at}</span>
                <span className="text-text/85 min-w-0 flex-1">{h.label}</span>
                <span className="text-faint shrink-0 tabular-nums">{h.detail}</span>
              </li>
            ))}
          </ol>
        ) : null}
      </section>

      {view.outcome ? (
        <section className="border-line border-t px-6 py-5">
          <h3 className="text-text text-[0.9375rem] font-semibold">How those trades turned out</h3>
          <dl className="mt-3 flex flex-col gap-3">
            {view.outcome.rows.map((row) => (
              <OutcomeLine key={row.label} row={row} />
            ))}
          </dl>
          <p className="text-faint mt-3 text-[0.75rem] leading-relaxed">{view.outcome.note}</p>
        </section>
      ) : null}

      <details className="group border-line border-t">
        <summary className="text-text focus-visible:outline-accent-ink flex cursor-pointer list-none items-center justify-between gap-2 px-6 py-4 text-[0.9375rem] font-semibold focus-visible:outline-2 focus-visible:-outline-offset-2 [&::-webkit-details-marker]:hidden">
          How Vertsai measures this
          <ChevronDown className="text-muted size-4 transition-transform duration-200 group-open:rotate-180" aria-hidden="true" />
        </summary>
        <div className="flex flex-col gap-4 px-6 pb-6 text-small leading-relaxed transition-opacity duration-200 motion-safe:starting:opacity-0">
          <p className="text-text/85">{view.definition}</p>
          <div>
            <p className="text-faint text-[0.75rem]">Starting point</p>
            <p className="text-muted mt-0.5">{view.baselineNote}</p>
          </div>
          <div>
            <p className="text-faint text-[0.75rem]">Accounts</p>
            <p className="text-muted mt-0.5">{view.scope.long}</p>
          </div>
        </div>
      </details>

      <section className="border-line border-t px-6 py-5">
        {view.source ? (
          <>
            <p className="text-text text-small font-medium">{view.source.title}</p>
            <p className="text-faint mt-0.5 text-[0.75rem]">The Insight this focus came from, {view.source.publishedOn}</p>
            <Link href={view.source.insightsHref} className="text-muted hover:text-text focus-visible:outline-accent-ink mt-2 inline-flex min-h-10 items-center gap-1.5 rounded-md text-small font-medium transition-colors duration-150 focus-visible:outline-2">
              Open in Insights
              <ArrowUpRight className="size-3.5" strokeWidth={2} aria-hidden="true" />
            </Link>
          </>
        ) : (
          <Link href="/app/insights" className="text-muted hover:text-text focus-visible:outline-accent-ink inline-flex min-h-10 items-center gap-1.5 rounded-md text-small font-medium transition-colors duration-150 focus-visible:outline-2">
            See what else Insights found
            <ArrowRight className="size-3.5" strokeWidth={2} aria-hidden="true" />
          </Link>
        )}
      </section>
    </aside>
  );
}

function OutcomeLine({ row }: { row: OutcomeRow }) {
  return (
    <div className={cn("flex items-baseline justify-between gap-4", row.few && "opacity-70")}>
      <dt className="text-muted min-w-0 text-small">
        {row.label}
        <span className="text-faint ml-1.5 text-[0.75rem] tabular-nums">
          {row.trades} {row.trades === 1 ? "trade" : "trades"}
          {row.few ? ", too few to read into" : ""}
        </span>
      </dt>
      <dd className="text-text shrink-0 text-right text-small font-medium tabular-nums">
        won {row.winRate}
        {row.money.map((m) => (
          <span key={m.currency} className={cn("ml-2", m.minor > 0 ? "text-accent-ink" : m.minor < 0 ? "text-error" : "text-muted")}>
            {formatPnl(money(m.minor, m.currency))}
            {m.average ? <span className="text-faint ml-0.5 text-[0.75rem] font-normal">avg</span> : null}
          </span>
        ))}
      </dd>
    </div>
  );
}
