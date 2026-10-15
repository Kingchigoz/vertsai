"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { Activity, ArrowRight, ArrowUpRight, Check, ChevronDown, CircleDashed, CircleSlash, CornerUpRight, Equal, Flag, History, LoaderCircle, MessageCircle, Minus, Pause, Play, RotateCcw, Sparkles, TrendingDown, TrendingUp, TriangleAlert, type LucideIcon } from "lucide-react";

import { changeFocusAction } from "@/app/app/development/actions";
import { StartForm } from "@/components/app/coach/room/StartForm";
import { cn } from "@/lib/cn";
import type { LifecycleAction } from "@/lib/development/store";
import type { Progress } from "@/lib/development/types";
import type { FocusView, OutcomeRow, Tone } from "@/lib/development/view";
import { formatPnl, money } from "@/lib/trading/money";

import { CARD } from "./card-styles";
import { FocusRing } from "./FocusRing";
import { Figure, Track } from "./FocusParts";

/**
 * Development, with a focus: option C's current-focus screen (King approved 2026-10-13; preview
 * `app/app/zz-dev-focus`), the counted case (King, 2026-10-14: "start building the counted parts now").
 *
 * ─── The composition ────────────────────────────────────────────────────────────────
 *
 *   the focus        the skill beside its ring, the goal and the rule, how it is counted; Ask Coach
 *                    and Manage beside it
 *   why              the Insight it came from, or the trader's own choice
 *   how it's going   the status, where they started against since, every situation either side of
 *                    the start, and the one sentence that says how it is going
 *   beside it        how Vertsai counts it, the latest days, how those trades turned out (context,
 *                    never the verdict)
 *
 * Every figure is Vertsai's (lib/development/view); nothing here calls a model.
 *
 * ─── What every control does ────────────────────────────────────────────────────────
 *
 *   Ask Coach            starts (or reopens, for the same evidence) a Coach conversation about this
 *                        focus; Coach reads the stored focus itself (lib/development/coach-handoff)
 *   Manage › Pause       situations while paused are not counted; Resume counts again
 *   Manage › Finish it,  open the review (/app/development/review), where the trader decides;
 *   Work on something    Vertsai never closes a focus by itself
 *   else
 *   Manage › Past        the trader's history (/app/development/history)
 *   Review it / Keep     when a review is suggested
 *   going
 *   Re-record            when older history changed enough that the comparison no longer holds; a
 *                        second step shows the recorded and the current starting rate first
 *
 * Not here yet, waiting on the brief's section 8 (Codex): the "Does this connect to anything beyond
 * trading?" question, check-in focuses, and Coach's suggested questions.
 */
export function FocusWorkspace({ view, revision }: { view: FocusView; revision: number }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [busy, setBusy] = useState<LifecycleAction | null>(null);
  const [error, setError] = useState<string | null>(null);

  const act = (action: LifecycleAction) => {
    setBusy(action);
    setError(null);
    startTransition(async () => {
      const result = await changeFocusAction(view.id, revision, action);
      if (!result.ok) setError(result.error);
      setBusy(null);
      router.refresh();
    });
  };

  const paused = view.lifecycle === "paused";
  const unavailable = view.progress === "scope-unavailable";

  return (
    <div className="flex flex-col gap-7">
      {/* ── what you're working on ─────────────────────────────────────────── */}
      <header className="flex flex-wrap items-start justify-between gap-x-10 gap-y-5">
        <div className="max-w-4xl min-w-0 flex-1 basis-[28rem]">
          <div className="flex items-center gap-5">
            <FocusRing value={view.ring} />
            <div className="min-w-0">
              <h1 className="text-text text-[clamp(2rem,1.4rem+1.8vw,3rem)] leading-none font-semibold tracking-[-0.035em]">{view.skill}</h1>
              <p className="text-muted mt-2 text-[0.9375rem]">Your one focus for this period</p>
            </div>
          </div>
          <p className="text-text mt-6 text-[1.25rem] leading-snug font-medium text-balance [overflow-wrap:anywhere]">{view.goal}</p>
          <p className="text-muted mt-1 text-[1rem]">{view.ruleLine}</p>
          <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
            <span className="bg-accent/10 text-accent-ink inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[0.6875rem] font-medium">
              <Check className="size-3" strokeWidth={2.5} aria-hidden="true" />
              Counted by Vertsai
            </span>
            <span className="text-faint text-[0.75rem]">Started {view.startedOn}</span>
            <span className="text-faint min-w-0 truncate text-[0.75rem]" title={view.scope.long}>
              {view.scope.short}
            </span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {view.coachStamp ? (
            <StartForm subject={{ kind: "development", focusId: view.id, stamp: view.coachStamp }}>
              {({ pending: opening, error: coachError }) => (
                <>
                  <button
                    type="submit"
                    disabled={opening}
                    className="border-line-strong text-text hover:bg-surface-raised focus-visible:outline-accent-ink inline-flex h-11 cursor-pointer items-center gap-2 rounded-xl border px-4 text-small font-medium transition-[background-color,scale] duration-150 focus-visible:outline-2 active:scale-[0.97] disabled:cursor-wait"
                  >
                    {opening ? <LoaderCircle className="size-4 motion-safe:animate-spin" aria-hidden="true" /> : <MessageCircle className="size-4" strokeWidth={1.75} aria-hidden="true" />}
                    {opening ? "Opening Coach" : "Ask Coach about this"}
                  </button>
                  {coachError ? <p className="text-error mt-2 text-small">{coachError}</p> : null}
                </>
              )}
            </StartForm>
          ) : null}
          <ManageMenu paused={paused} canPause={!unavailable} busy={busy} disabled={pending} onPause={() => act(paused ? "resume" : "pause")} />
        </div>
      </header>

      {error ? (
        <p role="alert" className="text-error -mt-2 text-small">
          {error}
        </p>
      ) : null}

      {view.review ? (
        <section className={cn(CARD, "border-accent/45 flex flex-wrap items-center justify-between gap-4 px-6 py-5")} aria-label="Review suggested">
          <div className="max-w-[70ch] min-w-0">
            <p className="text-text inline-flex items-center gap-2 text-[0.9375rem] font-semibold">
              <Sparkles className="text-accent-ink size-4" strokeWidth={1.75} aria-hidden="true" />
              {view.review.title}
            </p>
            <p className="text-text/80 mt-1 text-small leading-relaxed">{view.review.body}</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Link href="/app/development/review" className={PRIMARY}>
              Review it
              <ArrowRight className="size-4" strokeWidth={2.25} aria-hidden="true" />
            </Link>
            <button type="button" onClick={() => act("keep-going")} disabled={pending} className={QUIET}>
              {busy === "keep-going" ? <LoaderCircle className="size-3.5 motion-safe:animate-spin" aria-hidden="true" /> : null}
              Keep going
            </button>
          </div>
        </section>
      ) : null}

      {paused ? (
        <div className="border-line bg-surface-raised/60 flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-5 py-4">
          <p className="text-text/85 inline-flex items-center gap-2.5 text-small">
            <Pause className="text-muted size-4 shrink-0" strokeWidth={2} aria-hidden="true" />
            Paused since {view.pausedSince ?? "today"}. Days while it&apos;s paused aren&apos;t counted.
          </p>
          <button type="button" onClick={() => act("resume")} disabled={pending} className={PILL}>
            {busy === "resume" ? <LoaderCircle className="size-3.5 motion-safe:animate-spin" aria-hidden="true" /> : <Play className="size-3.5" strokeWidth={2} aria-hidden="true" />}
            Resume
          </button>
        </div>
      ) : null}

      {/* ── why ─────────────────────────────────────────────────────────── */}
      <section className={cn(CARD, "p-6")} aria-label="Why this focus">
        <p className="text-text text-[0.9375rem] font-semibold">Why this focus</p>
        <p className="text-accent-ink mt-3 text-[0.75rem] font-medium">{view.why.source}</p>
        <p className="text-text/85 mt-1 max-w-[70ch] text-[0.9375rem] leading-relaxed [overflow-wrap:anywhere]">{view.why.text}</p>
        {view.source ? (
          <Link href={view.source.insightsHref} className="text-muted hover:text-text focus-visible:outline-accent-ink mt-3 inline-flex min-h-10 items-center gap-1.5 rounded-md text-small font-medium transition-colors duration-150 focus-visible:outline-2">
            Open in Insights
            <ArrowUpRight className="size-3.5" strokeWidth={2} aria-hidden="true" />
          </Link>
        ) : null}
      </section>

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,24rem)] 2xl:grid-cols-[minmax(0,1fr)_minmax(0,27rem)]">
        {/* ── how it's going ─────────────────────────────────────────── */}
        <section className={cn(CARD, "p-6 sm:p-7", paused && "opacity-75")} aria-label="How it's going">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <StatusChip label={view.label} tone={view.tone} progress={view.progress} paused={paused} />
            <span className="text-faint text-[0.75rem]">Counted from your trades</span>
          </div>
          <div className="mt-6 flex flex-wrap items-end gap-x-12 gap-y-4">
            {view.start ? <Figure label="Where you started" value={view.start.value} detail={view.start.detail} muted /> : null}
            <Figure label="Since you started" value={view.since?.value ?? "None yet"} detail={view.since?.detail ?? `Your next ${view.situation.one} starts the count`} muted={!view.since} />
          </div>
          <Track view={view} />
          <div className="border-line mt-6 border-t pt-5">
            <p className="text-text text-[0.9375rem] leading-relaxed text-pretty">{view.headline}</p>
            {view.comparison ? <p className="text-muted mt-1 text-small leading-relaxed text-pretty">{view.comparison}</p> : null}
            {view.change ? <p className={cn("mt-2 text-small font-semibold", view.tone === "accent" ? "text-accent-ink" : view.tone === "attention" ? "text-caution" : "text-text/85")}>{view.change}.</p> : null}
            {view.latest ? <p className="text-faint mt-3 text-[0.75rem] leading-relaxed">{view.latest}</p> : null}
          </div>
          {view.baselineDecision ? <BaselineDecision decision={view.baselineDecision} busy={busy} disabled={pending} onReset={() => act("reset-baseline")} /> : null}
        </section>

        {/* ── beside it ───────────────────────────────────────────────── */}
        <div className="flex min-w-0 flex-col gap-5">
          {view.notices.length ? (
            <ul className={cn(CARD, "flex flex-col gap-3 p-6")} aria-label="Notes on the count">
              {view.notices.map((notice) => (
                <li key={notice.text} className={cn("text-small leading-relaxed", notice.tone === "attention" ? "text-text/85" : "text-muted")}>
                  {notice.tone === "attention" ? <TriangleAlert className="text-caution mr-2 inline size-3.5 -translate-y-px" strokeWidth={2} aria-hidden="true" /> : null}
                  {notice.text}
                </li>
              ))}
            </ul>
          ) : null}

          <section className={cn(CARD, "p-6")} aria-label="How Vertsai counts this">
            <p className="text-text text-[0.9375rem] font-semibold">How Vertsai counts this</p>
            <p className="text-muted mt-2 text-small leading-relaxed">{view.definition} Nothing for you to do.</p>
            <details className="group mt-3">
              <summary className="text-muted hover:text-text focus-visible:outline-accent-ink inline-flex min-h-10 cursor-pointer list-none items-center gap-1.5 rounded-md text-small font-medium focus-visible:outline-2 [&::-webkit-details-marker]:hidden">
                Starting point and accounts
                <ChevronDown className="size-3.5 transition-transform duration-200 group-open:rotate-180" strokeWidth={2} aria-hidden="true" />
              </summary>
              <div className="mt-2 flex flex-col gap-3 text-small leading-relaxed">
                <p className="text-muted">{view.baselineNote}</p>
                <p className="text-muted [overflow-wrap:anywhere]">{view.scope.long}</p>
              </div>
            </details>
          </section>

          <section className={cn(CARD, "p-6")} aria-label="Recent">
            <p className="text-text text-[0.9375rem] font-semibold">Recent {view.situation.many}</p>
            {view.recent.length ? (
              <ul className="mt-3 flex flex-col">
                {view.recent.map((r) => (
                  <li key={r.key} className="border-line flex items-center justify-between gap-4 border-b py-2.5 text-small last:border-b-0">
                    <span className="min-w-0">
                      <span className="text-text/85 block">{r.day}</span>
                      <span className="text-faint block truncate text-[0.6875rem]">{r.account}</span>
                    </span>
                    <span className={cn("inline-flex shrink-0 items-center gap-1.5 text-right", r.followed ? "text-accent-ink" : "text-error")}>
                      {r.followed ? <Check className="size-3.5" strokeWidth={2.5} aria-hidden="true" /> : <Minus className="size-3.5" strokeWidth={2.5} aria-hidden="true" />}
                      {r.label}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted mt-2 text-small leading-relaxed">Nothing yet. Your next {view.situation.one} will appear here once it&apos;s in your trades.</p>
            )}
          </section>

          {view.outcome ? (
            <section className={cn(CARD, "p-6")} aria-label="How those trades turned out">
              <p className="text-text text-[0.9375rem] font-semibold">How those trades turned out</p>
              <p className="text-faint mt-1 text-[0.75rem] leading-relaxed">{view.outcome.note}</p>
              <dl className="mt-4 flex flex-col gap-3">
                {view.outcome.rows.map((row) => (
                  <OutcomeLine key={row.label} row={row} />
                ))}
              </dl>
            </section>
          ) : null}

          {paused ? null : (
            <p className="text-faint inline-flex items-center gap-2 px-1 text-[0.75rem]">
              <Pause className="size-3.5 shrink-0" strokeWidth={2} aria-hidden="true" />
              Taking a break? Pause it from Manage. Paused days aren&apos;t counted.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

const PRIMARY =
  "from-accent-light to-accent text-on-accent focus-visible:outline-accent-ink inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-linear-to-r px-5 text-small font-semibold transition-transform duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 active:scale-[0.98]";
const QUIET = "text-muted hover:text-text focus-visible:outline-accent-ink inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-md px-1 text-small font-medium transition-colors duration-150 focus-visible:outline-2 disabled:cursor-wait";
const PILL = "border-line-strong text-text hover:bg-surface-raised focus-visible:outline-accent-ink inline-flex h-10 cursor-pointer items-center gap-2 rounded-full border px-4 text-small font-medium focus-visible:outline-2 disabled:cursor-wait";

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
    <span className={cn("inline-flex items-center gap-2 rounded-full py-1 pr-3 pl-1.5 text-small font-medium", tone === "accent" ? "bg-accent/12 text-accent-ink" : tone === "attention" ? "bg-caution/12 text-caution" : "bg-surface-raised text-text/85")}>
      <span aria-hidden="true" className={cn("grid size-5 place-items-center rounded-full", tone === "accent" ? "bg-accent/15" : tone === "attention" ? "bg-caution/15" : "bg-text/[0.07]")}>
        <Icon className="size-3" strokeWidth={2.25} />
      </span>
      {label}
    </span>
  );
}

/*
 * Manage: everything a trader can do to the focus itself. A menu under its button; Escape or a click
 * outside closes it. Finishing and switching go through the review, so nothing ends by accident.
 */
function ManageMenu({ paused, canPause, busy, disabled, onPause }: { paused: boolean; canPause: boolean; busy: LifecycleAction | null; disabled: boolean; onPause: () => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    box.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const away = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        trigger.current?.focus();
      }
    };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  const item = "text-text/90 hover:bg-surface-raised focus-visible:bg-surface-raised flex w-full cursor-pointer items-start gap-3 rounded-lg px-3 py-2.5 text-left outline-none disabled:cursor-not-allowed disabled:opacity-50";
  const pausing = busy === "pause" || busy === "resume";
  return (
    <div ref={box} className="relative">
      <button
        ref={trigger}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className={cn("text-muted hover:text-text hover:bg-surface-raised focus-visible:outline-accent-ink inline-flex h-11 cursor-pointer items-center gap-1.5 rounded-xl px-3 text-small font-medium focus-visible:outline-2", open && "bg-surface-raised text-text")}
      >
        {pausing ? <LoaderCircle className="size-3.5 motion-safe:animate-spin" aria-hidden="true" /> : null}
        Manage
        <ChevronDown className={cn("size-4 transition-transform duration-150", open && "rotate-180")} strokeWidth={2} aria-hidden="true" />
      </button>
      {open ? (
        <div
          role="menu"
          aria-label="Manage this focus"
          className="border-line bg-surface absolute top-full right-0 z-20 mt-2 w-72 max-w-[calc(100vw-2.5rem)] origin-top-right rounded-xl border p-1.5 shadow-[0_24px_48px_-20px_rgb(0_0_0/0.6)] transition-[opacity,scale] duration-150 ease-out motion-safe:starting:scale-95 motion-safe:starting:opacity-0"
        >
          <button
            role="menuitem"
            type="button"
            className={item}
            disabled={disabled || (!paused && !canPause)}
            onClick={() => {
              onPause();
              setOpen(false);
            }}
          >
            {paused ? <Play className="text-muted mt-0.5 size-4 shrink-0" strokeWidth={2} aria-hidden="true" /> : <Pause className="text-muted mt-0.5 size-4 shrink-0" strokeWidth={2} aria-hidden="true" />}
            <span>
              <span className="block text-small font-medium">{paused ? "Resume" : "Pause"}</span>
              <span className="text-faint block text-[0.75rem]">{paused ? "Start counting days again." : "Taking a break. Paused days aren't counted."}</span>
            </span>
          </button>
          <Link role="menuitem" href="/app/development/review?choice=finish" className={item}>
            <Flag className="text-muted mt-0.5 size-4 shrink-0" strokeWidth={2} aria-hidden="true" />
            <span>
              <span className="block text-small font-medium">Finish it</span>
              <span className="text-faint block text-[0.75rem]">Review how it went, then mark it done.</span>
            </span>
          </Link>
          <Link role="menuitem" href="/app/development/review?choice=switch" className={item}>
            <CornerUpRight className="text-muted mt-0.5 size-4 shrink-0" strokeWidth={2} aria-hidden="true" />
            <span>
              <span className="block text-small font-medium">Work on something else</span>
              <span className="text-faint block text-[0.75rem]">Set this aside. It stays in your history.</span>
            </span>
          </Link>
          <div className="bg-line my-1 h-px" />
          <Link role="menuitem" href="/app/development/history" className={item}>
            <History className="text-muted mt-0.5 size-4 shrink-0" strokeWidth={2} aria-hidden="true" />
            <span className="block text-small font-medium">Past focuses</span>
          </Link>
        </div>
      ) : null}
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
    <div className="border-line mt-5 max-w-[56ch] border-t pt-5">
      <p className="text-muted text-small leading-relaxed">
        {decision.differing} {decision.differing === 1 ? "situation" : "situations"} from before you started changed afterwards: trades edited, removed or imported. Until you re-record, Vertsai keeps counting but does not compare.
      </p>
      {confirming ? (
        <div className="mt-4">
          <p className="text-text text-small">
            Recorded on {decision.recordedOn}: <span className="font-semibold tabular-nums">{decision.recorded}</span>. From your history as it is now: <span className="font-semibold tabular-nums">{decision.now ?? "no starting point"}</span>.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button ref={confirm} type="button" disabled={disabled} onClick={onReset} className={PRIMARY}>
              {busy === "reset-baseline" ? <LoaderCircle className="size-4 motion-safe:animate-spin" aria-hidden="true" /> : null}
              Re-record from my history now
            </button>
            <button type="button" onClick={() => step(false)} className={QUIET}>
              Not now
            </button>
          </div>
        </div>
      ) : (
        <button ref={start} type="button" onClick={() => step(true)} className={cn(PRIMARY, "mt-4")}>
          <RotateCcw className="size-4" strokeWidth={2} aria-hidden="true" />
          Re-record starting point
        </button>
      )}
    </div>
  );
}

function OutcomeLine({ row }: { row: OutcomeRow }) {
  return (
    <div className={cn("flex items-baseline justify-between gap-4", row.few && "opacity-70")}>
      <dt className="text-muted min-w-0 text-small">
        {row.label}
        <span className="text-faint mt-0.5 block text-[0.75rem] tabular-nums">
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
