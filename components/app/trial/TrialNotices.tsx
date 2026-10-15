"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { CreditCard, Lock, Settings, Sparkles, Upload, X } from "lucide-react";

import { CoachPortrait } from "@/components/app/coach/CoachPortrait";
import { glass } from "@/components/app/trades/glass";
import { ButtonLink, buttonClassName } from "@/components/ui/Button";
import { writeTrialNoteAction } from "@/app/app/trial-note-actions";
import { cn } from "@/lib/cn";
import { coachById, type CoachId } from "@/lib/coach";
import { insightsAppCheckToken } from "@/lib/insights/app-check-client";
import { PRICE, TRIAL } from "@/lib/pricing";

/*
 * The trial, inside the app (King, 2026-10-14). PREVIEW: presentation only. The state comes
 * from the billing work in `vertsai-billing` (getBillingState: trial day, days left, notices,
 * expired, payment issue); Subscribe and Manage billing are POST forms to its Stripe routes
 * (/api/billing/checkout, /api/billing/portal), so card details only ever go to Stripe.
 *
 * The idea (King, "something that could hold them and bring them back"): leaving should feel
 * like leaving something that already knows you. So the trial speaks in the trader's own
 * numbers and their coach's voice: Day 3 shows what they have built and the next step; Day 6
 * brings the coach and what she has found; the screen after the trial is the coach's note on
 * their real week, the week itself and the findings waiting, then one way to keep going.
 * Never a pressure tactic and never an automatic charge. Motion plays once and holds.
 */

const PRICE_TEXT = `${PRICE.symbol}${PRICE.amount} a ${PRICE.period}`;
const DAY = 86_400_000;
const weekday = new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: "UTC" });
const dayNumber = new Intl.DateTimeFormat("en-GB", { day: "numeric", timeZone: "UTC" });
const longDate = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

/** The trial's last day, written the way the notices say it (e.g. "Tue 21 Oct"). */
export const lastTrialDay = (startMs: number) => longDate.format(new Date(startMs + (TRIAL.days - 1) * DAY)).replace(",", "");

const MOTION = `
.tw-cell { animation: tw-in 420ms cubic-bezier(0.23,1,0.32,1) calc(var(--i) * 45ms) both; }
.tw-today { animation: tw-ring 360ms cubic-bezier(0.23,1,0.32,1) calc(${TRIAL.days} * 45ms + 120ms) both; }
.tw-arrive { animation: tw-arrive 320ms cubic-bezier(0.23,1,0.32,1) both; }
@keyframes tw-in { from { opacity: 0; transform: translateY(4px); } }
@keyframes tw-ring { from { box-shadow: 0 0 0 1px var(--color-line); } }
@keyframes tw-arrive { from { opacity: 0; transform: translateY(-4px); } }
@media (prefers-reduced-motion: reduce) { .tw-cell, .tw-today, .tw-arrive { animation: none; } }
`;

/**
 * The trial week. `today` is the 0-based day the trader is on; TRIAL.days means it is over.
 * Small for the notices, large for the screen after the trial.
 */
export function TrialWeek({ startMs, today, size = "sm", className }: { startMs: number; today: number; size?: "sm" | "lg"; className?: string }) {
  const over = today >= TRIAL.days;
  return (
    <ol aria-label={over ? `Your ${TRIAL.days} trial days, all used` : `Day ${today + 1} of your ${TRIAL.days}-day trial`} className={cn("flex", size === "sm" ? "gap-1" : "gap-1.5 sm:gap-2", className)}>
      {Array.from({ length: TRIAL.days }, (_, i) => {
        const at = new Date(startMs + i * DAY);
        const past = i < today;
        const isToday = i === today;
        const last = i === TRIAL.days - 1;
        return (
          <li
            key={i}
            aria-current={isToday ? "date" : undefined}
            style={{ "--i": i } as React.CSSProperties}
            className={cn(
              "tw-cell relative flex flex-col justify-between rounded-lg tabular-nums",
              size === "sm" ? "h-11 w-9 px-1 py-1 text-center" : "h-[4.5rem] min-w-0 flex-1 px-2 py-1.5 sm:h-20 sm:px-2.5",
              past && "bg-surface-raised text-muted",
              isToday && "tw-today bg-accent/[0.07] text-text shadow-[0_0_0_1.5px_var(--color-accent)]",
              !past && !isToday && "text-faint shadow-[0_0_0_1px_var(--color-line)]",
            )}
          >
            <span className={cn("block leading-none", size === "sm" ? "text-[0.5625rem]" : "text-[0.6875rem]")}>
              {size === "sm" ? (
                weekday.format(at).slice(0, 1)
              ) : (
                <>
                  <span className="sm:hidden">{weekday.format(at).slice(0, 1)}</span>
                  <span className="max-sm:hidden">{weekday.format(at)}</span>
                </>
              )}
            </span>
            <span className="flex items-end justify-between gap-1">
              <span className={cn("block leading-none font-medium", size === "sm" ? "text-[0.8125rem]" : "text-[1.125rem]", isToday && "text-accent-ink")}>
                {dayNumber.format(at)}
              </span>
              {size === "lg" && last ? (
                <span className={cn("truncate text-[0.625rem] leading-none max-sm:hidden", over ? "text-muted" : "text-caution")}>{over ? "Ended" : "Last day"}</span>
              ) : null}
            </span>
            {size === "sm" && last && !isToday ? <span aria-hidden="true" className="bg-caution absolute top-1 right-1 size-1 rounded-full" /> : null}
          </li>
        );
      })}
    </ol>
  );
}

/** Subscribe: to Stripe Checkout, from the billing routes. In the preview it goes nowhere. */
export function SubscribeButton({ preview, variant = "primary", size = "sm", className, children = "Subscribe" }: { preview?: boolean; variant?: "primary" | "secondary" | "ghost"; size?: "sm" | "md" | "lg"; className?: string; children?: React.ReactNode }) {
  return (
    <form method="post" action="/api/billing/checkout" className={className} onSubmit={preview ? (event) => event.preventDefault() : undefined}>
      <button type="submit" className={buttonClassName({ variant, size, className: "w-full justify-center" })}>
        {children}
      </button>
    </form>
  );
}

function Dismiss({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className="text-faint hover:text-text focus-visible:outline-accent-ink inline-flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-lg transition-colors duration-150 focus-visible:outline-2"
    >
      <X className="size-4" strokeWidth={2} aria-hidden="true" />
    </button>
  );
}

/* A notice above the page: the week, one line of fact, the next step. Glass, like the Trades and Calendar cards. */
function Notice({ week, title, body, actions, onDismiss, dismissLabel, tone }: { week?: React.ReactNode; title: string; body: React.ReactNode; actions: React.ReactNode; onDismiss?: () => void; dismissLabel?: string; tone?: "accent" | "caution" }) {
  return (
    <section
      aria-label="Your subscription"
      className={cn(
        glass.tile,
        "tw-arrive flex flex-col gap-4 p-4 sm:p-5 xl:flex-row xl:items-center xl:gap-6",
        tone === "accent" && "shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--color-accent)_35%,transparent)]",
        tone === "caution" && "shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--color-caution)_40%,transparent)]",
      )}
    >
      <style>{MOTION}</style>
      {week ? <div className="shrink-0">{week}</div> : null}
      <div className="min-w-0 flex-1">
        <p className="text-text text-[0.9375rem] font-semibold [overflow-wrap:anywhere]">{title}</p>
        <p className="text-muted mt-1 max-w-[68ch] text-[0.9375rem] leading-snug [overflow-wrap:anywhere]">{body}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2 xl:shrink-0">
        {actions}
        {onDismiss ? <Dismiss onClick={onDismiss} label={dismissLabel ?? "Dismiss"} /> : null}
      </div>
    </section>
  );
}

/** What the trader has built so far, counted from their own records. */
export type TrialBuilt = { accounts: number; trades: number; findings: number };

/**
 * Day 3: progress, not a pitch. What they have built so far in their own numbers, and the one
 * next step that makes the rest of the week worth it (their findings, or their trades first).
 */
export function TrialDayThree({
  startMs,
  built,
  findingsHref,
  importHref,
  onDismiss,
  preview,
}: {
  startMs: number;
  /** What the trader has built, when counted; null shows the general reminder. */
  built: TrialBuilt | null;
  findingsHref: string;
  importHref: string;
  /** Records the dismissal so it shows once (lib/billing/actions dismissTrialNotice). */
  onDismiss?: () => void;
  preview?: boolean;
}) {
  const [shown, setShown] = useState(true);
  if (!shown) return null;
  const traded = built !== null && built.trades > 0;
  return (
    <Notice
      week={<TrialWeek startMs={startMs} today={2} />}
      title={traded ? `Day 3 of 7. You've brought in ${built.trades.toLocaleString("en-US")} trades.` : built === null ? "Day 3 of 7." : "Day 3 of 7. Bring in your trades."}
      body={
        traded && built.findings > 0 ? (
          <>
            Insights has already found {built.findings === 1 ? "1 thing" : `${built.findings} things`} in them. See what {built.findings === 1 ? "it is" : "they are"} while your trial runs until {lastTrialDay(startMs)}.
          </>
        ) : built === null || traded ? (
          <>Import your trades and see what Insights finds in them. Your trial runs until {lastTrialDay(startMs)}.</>
        ) : (
          <>Import them and Insights shows you what is really in your trading, while your trial runs until {lastTrialDay(startMs)}.</>
        )
      }
      actions={
        <>
          {traded && built.findings > 0 ? (
            <ButtonLink href={findingsHref} variant="secondary" size="sm">
              <Sparkles className="size-3.5" strokeWidth={2} aria-hidden="true" />
              See your findings
            </ButtonLink>
          ) : (
            <ButtonLink href={importHref} variant="secondary" size="sm">
              <Upload className="size-3.5" strokeWidth={2} aria-hidden="true" />
              Import trades
            </ButtonLink>
          )}
          <SubscribeButton preview={preview} variant="ghost" />
        </>
      }
      onDismiss={() => {
        setShown(false);
        onDismiss?.();
      }}
      dismissLabel="Dismiss the trial reminder"
    />
  );
}

/** Day 6: the coach, what she has found so far, and the plain terms of keeping her. */
export function TrialLastDayTomorrow({ startMs, coachId, built, onDismiss, preview }: { startMs: number; coachId: CoachId; built: TrialBuilt | null; onDismiss?: () => void; preview?: boolean }) {
  const coach = coachById(coachId)!;
  const [shown, setShown] = useState(true);
  if (!shown) return null;
  return (
    <Notice
      tone="accent"
      week={<CoachPortrait coach={coach} size={44} />}
      title="Tomorrow is the last day of your trial."
      body={
        <>
          {built && built.findings > 0 ? `${coach.displayName} has found ${built.findings === 1 ? "1 thing" : `${built.findings} things`} in your trading so far. ` : ""}
          To keep going after {lastTrialDay(startMs)}, subscribe for {PRICE_TEXT}. Nothing is charged unless you do, and your data stays either way.
        </>
      }
      actions={<SubscribeButton preview={preview}>Keep going with {coach.displayName}</SubscribeButton>}
      onDismiss={() => {
        setShown(false);
        onDismiss?.();
      }}
      dismissLabel="Not now"
    />
  );
}

/** A subscriber whose renewal failed: still open while Stripe retries. Plain about the date and the fix. */
export function PaymentIssue({ retryOn, preview }: { retryOn: string; preview?: boolean }) {
  return (
    <Notice
      tone="caution"
      week={
        <span className="bg-caution/12 text-caution flex size-11 items-center justify-center rounded-xl">
          <CreditCard className="size-5" strokeWidth={1.75} aria-hidden="true" />
        </span>
      }
      title="Your last payment didn't go through."
      body={<>Stripe will try your card again on {retryOn}. Update it to keep your access without a break.</>}
      actions={
        <form method="post" action="/api/billing/portal" onSubmit={preview ? (event) => event.preventDefault() : undefined}>
          <button type="submit" className={buttonClassName({ variant: "secondary", size: "sm" })}>
            Update card
          </button>
        </form>
      }
    />
  );
}

/* Until the coach's note exists (written once by AI from counted facts: CODEX-HANDOFF 4ai), the coach says only this, which is true for everyone. */
const FALLBACK_NOTE = ["Everything you added during your trial is still here, exactly as you left it.", "Whenever you're ready, we'll pick up where we left off."];

/** A trading day's result in the account's money, short enough for a day cell (+$420, −$185.50, +$1.2k). */
function cellMoney(n: number, symbol: string) {
  const sign = n > 0 ? "+" : n < 0 ? "−" : "";
  const abs = Math.abs(n);
  if (abs >= 1000) return `${sign}${symbol}${(abs / 1000).toFixed(1).replace(/\.0$/, "")}k`;
  return `${sign}${symbol}${abs.toLocaleString("en-US", { minimumFractionDigits: Number.isInteger(abs) ? 0 : 2, maximumFractionDigits: 2 })}`;
}
const fullMoney = (n: number, symbol: string) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${symbol}${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** The trial week as the trader traded it: each day's result, the week's total, the best and hardest day. */
function WeekReplay({ startMs, results, symbol }: { startMs: number; results: (number | null)[]; symbol: string }) {
  const traded = results.map((r, i) => ({ r, i })).filter((d): d is { r: number; i: number } => d.r !== null);
  const total = traded.reduce((sum, d) => sum + d.r, 0);
  const best = traded.length ? traded.reduce((a, b) => (b.r > a.r ? b : a)) : null;
  const hardest = traded.length ? traded.reduce((a, b) => (b.r < a.r ? b : a)) : null;
  const dayName = (i: number) => longDate.format(new Date(startMs + i * DAY)).split(",")[0];
  return (
    <section aria-label="Your week" className={cn(glass.tile, "tw-arrive p-5 sm:p-6")} style={{ animationDelay: "120ms" }}>
      <div className="flex items-baseline justify-between gap-4">
        <p className="text-text text-[0.9375rem] font-semibold">Your week</p>
        <p className={cn("text-[1.0625rem] font-semibold tabular-nums", total >= 0 ? "text-accent-ink" : "text-error")}>{fullMoney(total, symbol)}</p>
      </div>
      <ol className="mt-4 grid grid-cols-7 gap-1.5">
        {results.map((r, i) => {
          const at = new Date(startMs + i * DAY);
          return (
            <li key={i} style={{ "--i": i } as React.CSSProperties} className={cn("tw-cell flex h-[4.25rem] min-w-0 flex-col justify-between rounded-lg px-1.5 py-1.5 tabular-nums", r === null ? "shadow-[0_0_0_1px_var(--color-line)]" : "bg-surface-raised")}>
              <span className="text-faint block text-[0.625rem] leading-none">{weekday.format(at)}</span>
              <span className="text-muted block text-[0.8125rem] leading-none">{dayNumber.format(at)}</span>
              <span className={cn("block truncate text-[0.6875rem] leading-none font-medium", r === null ? "text-faint" : r >= 0 ? "text-accent-ink" : "text-error")}>{r === null ? "No trades" : cellMoney(r, symbol)}</span>
            </li>
          );
        })}
      </ol>
      {best && hardest && best.i !== hardest.i ? (
        <p className="text-muted mt-4 text-small">
          Best day {dayName(best.i)} <span className="text-accent-ink tabular-nums">{fullMoney(best.r, symbol)}</span>
          <span className="text-faint mx-2" aria-hidden="true">/</span>
          Hardest {dayName(hardest.i)} <span className={cn("tabular-nums", hardest.r < 0 ? "text-error" : "text-accent-ink")}>{fullMoney(hardest.r, symbol)}</span>
        </p>
      ) : null}
    </section>
  );
}

/** What Insights found in the trial: the first titles in full, the rest held for subscribers. */
function FindingsWaiting({ titles, shown = 2 }: { titles: string[]; shown?: number }) {
  if (!titles.length) return null;
  return (
    <section aria-label="What Vertsai found" className={cn(glass.tile, "tw-arrive p-5 sm:p-6")} style={{ animationDelay: "220ms" }}>
      <p className="text-text text-[0.9375rem] font-semibold">
        {titles.length === 1 ? "1 thing Vertsai found" : `${titles.length} things Vertsai found`}
      </p>
      <ul className="mt-3">
        {titles.map((title, i) => {
          const held = i >= shown;
          return (
            <li key={title} style={{ "--i": i + 3 } as React.CSSProperties} className="tw-cell border-line flex items-center gap-3 border-t py-3 first:border-t-0">
              <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-lg", held ? "bg-surface-raised text-faint" : "bg-accent/12 text-accent-ink")}>
                {held ? <Lock className="size-3.5" strokeWidth={2} aria-hidden="true" /> : <Sparkles className="size-3.5" strokeWidth={2} aria-hidden="true" />}
              </span>
              {held ? (
                <span className="min-w-0 flex-1">
                  <span aria-hidden="true" className="text-text block truncate text-[0.9375rem] [mask-image:linear-gradient(90deg,#000_8%,transparent_42%)]">{title}</span>
                  <span className="text-faint block text-small">Subscribe to read it</span>
                </span>
              ) : (
                <span className="text-text min-w-0 flex-1 text-[0.9375rem] leading-snug [overflow-wrap:anywhere]">{title}</span>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/**
 * After the trial (or a subscription that ended): the screen a paid page shows instead. The
 * coach speaks first, in a note built from the trader's own week (counted facts, no model call);
 * beside it the proof, their week and what Vertsai found. The way to keep going sits beside the
 * heading, in view without scrolling on a laptop. Nothing was charged, and Billing stays in reach.
 */
export function TrialEnded({
  coachId,
  requestNote = false,
  traderName,
  note,
  week,
  findings,
  reason,
  billingHref,
  preview,
}: {
  /** Which coach speaks (an id: a coach's lines hold functions, which a server page cannot hand to this client component). */
  coachId: CoachId;
  traderName: string;
  /** The coach's note when it has been written (written once by AI from counted facts, then stored). */
  note: string[];
  /** Ask for the note now (app/app/trial-note-actions): it has not been written and there are trades to write it from. */
  requestNote?: boolean;
  /** The trial week's results by day in the account's money; null for a day without trades. Null to leave the week out. */
  week: { startMs: number; results: (number | null)[]; symbol: string } | null;
  /** Titles of what Insights found during the trial, most important first. */
  findings: string[];
  reason: "trial_ended" | "subscription_ended";
  billingHref: string;
  preview?: boolean;
}) {
  const trial = reason === "trial_ended";
  const coach = coachById(coachId)!;
  const [written, setWritten] = useState<string[]>(note);
  const [waiting, setWaiting] = useState(!note.length && requestNote && !preview);
  const asked = useRef(false);
  useEffect(() => {
    if (note.length || !requestNote || preview || asked.current) return;
    asked.current = true;
    let live = true;
    (async () => {
      const token = await insightsAppCheckToken();
      const result = await writeTrialNoteAction(token).catch(() => null);
      if (!live) return;
      if (result?.ok) setWritten([result.text]);
      setWaiting(false);
    })();
    return () => {
      live = false;
    };
  }, [note.length, requestNote, preview]);
  /* The week and the findings, when there is anything to show; the coach's card stands alone otherwise. */
  const hasProof = week !== null || findings.length > 0;
  return (
    <section aria-labelledby="trial-ended" className="flex flex-col gap-6 pt-6 pb-16">
      <style>{MOTION}</style>
      {/* The heading and the way to keep going, side by side: Subscribe is in view on a laptop without scrolling. */}
      <div className="grid items-end gap-x-10 gap-y-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,20rem)]">
        <header>
          <p className="label text-muted">{trial ? "Your trial" : "Your subscription"}</p>
          <h1 id="trial-ended" className="mt-5 text-[clamp(2.125rem,2.8vw,3.25rem)] leading-[1.02] font-semibold tracking-[-0.04em]">
            {trial ? "Your trial has ended." : "Your subscription has ended."}
            <span className="text-muted block">{trial ? "Here's what your week showed." : "Here's where you left off."}</span>
          </h1>
        </header>

        <div className={cn(glass.tile, "tw-arrive p-5 shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--color-accent)_30%,transparent)]")}>
          <div className="flex items-center gap-3">
            <CoachPortrait coach={coach} size={36} />
            <div className="min-w-0">
              <p className="text-text text-[0.9375rem] font-semibold">Keep going with {coach.displayName}.</p>
              <p className="text-muted text-small">
                {PRICE.symbol}
                {PRICE.amount} a {PRICE.period}, cancel any time.
              </p>
            </div>
          </div>
          <SubscribeButton preview={preview} size="md" className="mt-4">
            {trial ? "Subscribe" : "Subscribe again"}
          </SubscribeButton>
          <p className="text-faint mt-3 text-center text-[0.75rem]">{trial ? "Nothing was charged when your trial ended." : "Nothing more is charged unless you subscribe again."}</p>
        </div>
      </div>

      <div className={cn("grid items-start gap-5", hasProof ? "xl:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]" : "max-w-3xl")}>
        {/* The coach, first: a relationship, not a feature list. */}
        <figure className={cn(glass.tile, "tw-arrive m-0 p-6 sm:p-8")}>
          <div className="flex items-center gap-3.5">
            <CoachPortrait coach={coach} size={52} />
            <span>
              <span className="text-text block text-[1rem] font-semibold">{coach.displayName}</span>
              <span className="text-faint block text-small">Your coach</span>
            </span>
          </div>
          <blockquote className="relative m-0 mt-7">
            <span aria-hidden="true" className="text-line-strong absolute -top-4 -left-1 text-[3.5rem] leading-none font-semibold select-none">&ldquo;</span>
            <div className="text-text/90 relative space-y-3 pl-6 text-[1.125rem] leading-[1.65] [overflow-wrap:anywhere] sm:text-[1.1875rem]">
              {waiting ? (
                <p className="text-muted">{coach.displayName} is reading your week.</p>
              ) : (
                (written.length ? written : FALLBACK_NOTE).map((sentence) => <p key={sentence}>{sentence}</p>)
              )}
            </div>
          </blockquote>
          <figcaption className="text-muted mt-6 pl-6 text-[0.9375rem] [overflow-wrap:anywhere]">{coach.lines.signOff(traderName)}</figcaption>
        </figure>

        {hasProof ? (
        <div className="grid min-w-0 gap-5">
          {week ? <WeekReplay startMs={week.startMs} results={week.results} symbol={week.symbol} /> : null}
          <FindingsWaiting titles={findings} />
        </div>
        ) : null}
      </div>

      <Link href={billingHref} className="text-faint hover:text-text focus-visible:outline-accent-ink inline-flex min-h-10 w-fit items-center gap-2 rounded-md text-small transition-colors duration-150 focus-visible:outline-2">
        <Settings className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
        Billing
      </Link>
    </section>
  );
}

/** Under Coach's composer during the trial: the replies as a quiet meter, the count in words. */
export function CoachRepliesLeft({ used }: { used: number }) {
  const left = Math.max(0, TRIAL.coachReplies - used);
  const low = left <= 3;
  return (
    <div className="flex items-center gap-3">
      <span className="flex gap-[3px]" aria-hidden="true">
        {Array.from({ length: TRIAL.coachReplies }, (_, i) => (
          <span key={i} className={cn("h-2.5 w-[3px] rounded-full", i < used ? "bg-line-strong" : low ? "bg-caution/80" : "bg-accent/70")} />
        ))}
      </span>
      <span className={cn("text-small", low ? "text-caution" : "text-faint")}>{left === 1 ? "1 reply left in your trial" : `${left} replies left in your trial`}</span>
    </div>
  );
}

/** In place of Coach's composer once the trial's replies are used. The coach, waiting; the conversations kept. */
export function CoachRepliesUsed({ coachId, preview }: { coachId: CoachId; preview?: boolean }) {
  const coach = coachById(coachId)!;
  return (
    <div className={cn(glass.tile, "flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:gap-5 sm:p-5")}>
      <CoachPortrait coach={coach} size={48} className="shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="text-text text-[0.9375rem] font-semibold">You&apos;ve used the {TRIAL.coachReplies} replies in your trial.</p>
        <p className="text-muted mt-1 text-[0.9375rem] leading-snug">
          Subscribe and {coach.displayName} picks up where you left off. Every conversation is saved.
        </p>
      </div>
      <SubscribeButton preview={preview} className="sm:shrink-0" />
    </div>
  );
}
