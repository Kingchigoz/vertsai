/*
 * Development before a focus: "One habit. Counted for you." (King approved 2026-10-14, "yes build it
 * into the real page"; preview was `app/app/zz-devfr-next`), redrawn in the Development design now
 * built (option C, the counted habits): "the ring fills". In the first-run family of Calendar,
 * Finance, Playbook and Insights: the words and the one action on the left, an example on the right.
 *
 * The example is a small Development screen: a counted goal is picked, it becomes a focus (skill
 * beside its ring, goal, rule, Counted by Vertsai), the starting point is drawn, the days since
 * arrive and the ring fills, then "Improving". It plays once and holds; pure CSS (no timers), and
 * reduced motion shows it finished. Every figure follows Development's rules: 19 of 30 sessions at
 * the start (63%), 18 of 20 since (90%): 27 points up and p = 0.035 (lib/development/stats
 * twoProportionP), past both the 15 points and the 0.1 a change needs before Vertsai calls it
 * improving. It promises only what is built: no check-ins, no "beyond trading" question yet.
 *
 * Two cases: no account yet (Add an account); an account and no focus (Insights' top suggestion
 * when it has one, then Start a focus). Shared by the page and its loading frame, which passes
 * `hasAccount: null` while it does not know the trader. No client code.
 */

import Link from "next/link";
import { ArrowRight, Check, CornerUpRight, Flag, Minus, Play, Plus, Sparkles } from "lucide-react";

import { CARD } from "@/components/app/development/card-styles";
import { ART, FirstRunCursor, FirstRunSteps } from "@/components/app/FirstRunSteps";
import { AppPage } from "@/components/layout/AppPage";
import { ButtonLink, buttonClassName } from "@/components/ui/Button";
import { FirstRunMotion } from "@/components/app/FirstRunMotion";
import { cn } from "@/lib/cn";

/* The example: 1 = a session kept to 4 trades or fewer. Counts below are computed from these. */
const START = [1, 0, 1, 1, 0, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 0, 1, 1, 1, 0, 1, 0, 1, 1, 0, 1, 0, 1];
const SINCE = [1, 1, 0, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1];
const kept = (row: number[]) => row.filter(Boolean).length;
const rate = (row: number[]) => kept(row) / row.length;
const pct = (row: number[]) => `${Math.round(rate(row) * 100)}%`;

const GOALS = ["Overtrading", "Jumping straight back in after a loss", "Trading at my worst hour"];

/* The one sequence, in ms from the example's arrival. */
const T = { card: 150, cursor: 250, pick: 1250, focus: 1700, tag: 2150, status: 2500, start: 2650, divider: 3400, since: 3500, step: 85, ring: 3500, figure: 5200, verdict: 5450 };

const RING_R = 30;
const RING_C = 2 * Math.PI * RING_R;

const MOTION = `
.fr-in { animation: fr-rise 520ms cubic-bezier(0.23,1,0.32,1) both; animation-delay: var(--d, 0ms); }
.fr-bar { transform-origin: bottom; animation: fr-grow 360ms cubic-bezier(0.23,1,0.32,1) both; animation-delay: var(--d); }
.fr-pick { animation: fr-pick 300ms cubic-bezier(0.23,1,0.32,1) both; animation-delay: var(--d); }
.fr-dot { animation: fr-dot 300ms cubic-bezier(0.23,1,0.32,1) both; animation-delay: var(--d); }
.fr-ring { stroke-dasharray: ${RING_C} ${RING_C}; animation: fr-ring 1700ms cubic-bezier(0.65,0,0.35,1) both; animation-delay: var(--d); }
@keyframes fr-rise { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
@keyframes fr-grow { from { opacity: 0; transform: scaleY(0.2); } to { opacity: 1; transform: none; } }
@keyframes fr-pick { from { border-color: var(--color-line); background: transparent; } to { border-color: color-mix(in oklab, var(--color-accent) 55%, transparent); background: color-mix(in oklab, var(--color-accent) 8%, transparent); } }
@keyframes fr-dot { from { transform: scale(0); } to { transform: scale(1); } }
@keyframes fr-ring { from { stroke-dashoffset: ${RING_C}; } to { stroke-dashoffset: var(--to); } }
@media (prefers-reduced-motion: reduce) { .fr-in, .fr-bar, .fr-pick, .fr-dot, .fr-ring { animation-duration: 1ms; animation-delay: 0ms; } }
`;

const d = (ms: number) => ({ "--d": `${ms}ms` }) as React.CSSProperties;
const SHORT = "[@media(max-height:700px)]";

/**
 * What follows from the trader: whether they have an account (null while loading, when it is not
 * known yet, so the action is drawn without a destination) and Insights' top suggestion, if any.
 */
export interface FirstRunStart {
  hasAccount: boolean | null;
  suggestion: { title: string; href: string } | null;
}

export function DevelopmentFirstRun({ start }: { start: FirstRunStart }) {
  const noAccount = start.hasAccount === false;
  return (
    <FirstRunMotion screen="development">
      <AppPage className="py-6">
        <section key={noAccount ? "none" : "ready"} className={cn("relative pt-6 pb-16", `${SHORT}:pt-2 ${SHORT}:pb-6`)}>
          <style>{MOTION}</style>
          <p className="label text-muted">Development</p>
          {/* Top-aligned (King, 2026-10-14): the heading stays put when Insights' card arrives with the page; centred, it rose 53px. */}
          <div className="mt-6 grid items-start gap-x-16 gap-y-12 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] 2xl:gap-x-24 xl:min-[2200px]:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
            <div className="max-w-xl min-w-0">
              <h1 className={cn("text-[clamp(2.5rem,4vw,4.25rem)] leading-[0.98] font-semibold tracking-[-0.045em] whitespace-nowrap", `${SHORT}:text-[clamp(2.25rem,3.6vw,3.25rem)]`)}>
                One habit.
                <span className="text-muted block">Counted for you.</span>
              </h1>
              <p className={cn("text-muted mt-7 text-[1.0625rem] leading-relaxed", `${SHORT}:mt-4`)}>
                Pick one thing to work on, like stopping after 4 trades a day. Vertsai counts it from your trades, so there&apos;s nothing to log. It records where you start, then shows whether the habit changes, never judged by your P&amp;L.
              </p>

              {!noAccount && start.suggestion ? (
                <Link
                  href={start.suggestion.href}
                  className={cn(CARD, "group hover:border-line-strong focus-visible:outline-accent-ink mt-7 flex items-center gap-4 p-4 focus-visible:outline-2", `${SHORT}:mt-4 ${SHORT}:p-3`)}
                >
                  <span className="bg-accent/12 text-accent-ink flex size-10 shrink-0 items-center justify-center rounded-xl">
                    <Sparkles className="size-[18px]" strokeWidth={1.75} aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="text-accent-ink block text-[0.75rem] font-medium">Recommended from Insights</span>
                    <span className="text-text line-clamp-2 text-[0.9375rem] font-semibold [overflow-wrap:anywhere]">{start.suggestion.title}</span>
                  </span>
                  <ArrowRight className="text-faint group-hover:text-text size-4 shrink-0 transition-colors duration-150" aria-hidden="true" />
                </Link>
              ) : null}

              <div className={cn("mt-8 flex flex-wrap items-center gap-x-6 gap-y-3", `${SHORT}:mt-5`)}>
                {noAccount ? (
                  <ButtonLink href="/app/accounts/new" variant="primary" size="lg">
                    <Plus className="size-4" strokeWidth={2.5} aria-hidden="true" />
                    Add an account
                  </ButtonLink>
                ) : start.hasAccount ? (
                  <ButtonLink href="/app/development/new" variant="primary" size="lg">
                    <Flag className="size-4" strokeWidth={2.25} aria-hidden="true" />
                    Start a focus
                  </ButtonLink>
                ) : (
                  <span aria-hidden="true" className={buttonClassName({ variant: "primary", size: "lg", className: "pointer-events-none" })}>
                    <Flag className="size-4" strokeWidth={2.25} aria-hidden="true" />
                    Start a focus
                  </span>
                )}
              </div>
              {noAccount ? <p className="text-faint mt-5 text-small">Development counts from your trades, so it starts with an account.</p> : null}
            </div>
            <FocusExample />
          </div>
          <FirstRunSteps
            steps={[
              { title: "Where you start, recorded once", text: "From your trades before the focus, so the starting point is real. It never moves after that.", art: <StepStart /> },
              { title: "Every session after, counted", text: "Kept or not, each one is marked from your trades. Days while it's paused aren't counted.", art: <StepCounted /> },
              { title: "A review when the change holds", text: "When the change is clear and holds, Vertsai suggests a review. You decide when it's done.", art: <StepReview /> },
            ]}
            note="Every figure on this page is an example."
          />
        </section>
      </AppPage>
    </FirstRunMotion>
  );
}

/* Development, small: a counted goal becomes a focus, its start is drawn, the days since arrive and the ring fills. */
function FocusExample() {
  const since = rate(SINCE);
  return (
    <figure className="fr-in m-0 w-full min-w-0 xl:max-w-[46rem] xl:justify-self-end 2xl:max-w-[54rem] 2xl:min-[2200px]:max-w-[66rem]" style={d(T.card)}>
      <div aria-hidden="true" className={cn(CARD, "overflow-hidden [container-type:inline-size]")}>
        <FirstRunCursor x="4.6rem" y="3.5rem" at={T.cursor} />
        {/* 1. A counted goal is picked */}
        <div className={cn("px-5 pt-5 pb-4 sm:px-6", `${SHORT}:pt-4 ${SHORT}:pb-3`)}>
          <p className="text-faint text-[0.75rem]">What are you working on?</p>
          <div className="mt-2.5 flex flex-wrap gap-2">
            {GOALS.map((g, i) => (
              <span key={g} className={cn("border-line text-text/85 inline-flex h-9 items-center gap-2 rounded-full border px-3.5 text-small", i === 0 && "fr-pick text-text")} style={i === 0 ? d(T.pick) : undefined}>
                {i === 0 ? (
                  <span className="border-accent grid size-3.5 place-items-center rounded-full border">
                    <span className="fr-dot bg-accent size-1.5 rounded-full" style={d(T.pick)} />
                  </span>
                ) : null}
                {g}
              </span>
            ))}
          </div>
        </div>

        {/* 2. It becomes the focus */}
        <div className={cn("border-line grid gap-x-6 gap-y-4 border-t px-5 py-5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:px-6", `${SHORT}:py-3`)}>
          <div className="fr-in flex min-w-0 items-center gap-4" style={d(T.focus)}>
            <svg viewBox="0 0 72 72" className="size-16 shrink-0 -rotate-90">
              <circle cx="36" cy="36" r={RING_R} fill="none" stroke="var(--color-line-strong)" strokeWidth="6" />
              <circle className="fr-ring" cx="36" cy="36" r={RING_R} fill="none" stroke="var(--color-accent)" strokeWidth="6" strokeLinecap="round" style={{ ...d(T.ring), "--to": `${RING_C * (1 - since)}` } as React.CSSProperties} />
            </svg>
            <div className="min-w-0">
              <p className="text-text text-[1.625rem] leading-none font-semibold tracking-[-0.02em]">Patience</p>
              <p className="text-text mt-2 text-[0.9375rem] font-medium">Overtrading</p>
              <p className="text-muted text-small">I stop after 4 trades a day.</p>
            </div>
          </div>
          <span className="fr-in bg-accent/10 text-accent-ink inline-flex h-fit w-fit items-center gap-1.5 rounded-full px-2.5 py-1 text-[0.6875rem] font-medium" style={d(T.tag)}>
            <Check className="size-3" strokeWidth={2.5} />
            Counted by Vertsai
          </span>
        </div>

        {/* 3. Where it started, and every session since */}
        <div className={cn("fr-in border-line border-t px-5 py-5 sm:px-6", `${SHORT}:py-3`)} style={d(T.status)}>
          <div className="flex flex-wrap items-end gap-x-10 gap-y-3">
            <div>
              <p className="text-muted text-[0.75rem]">Where you started</p>
              <p className="text-text/60 mt-1 text-[1.5rem] leading-none font-semibold tracking-[-0.03em] tabular-nums">{pct(START)}</p>
              <p className="text-faint mt-1.5 text-[0.6875rem] tabular-nums">
                {kept(START)} of {START.length} sessions
              </p>
            </div>
            <div className="fr-in" style={d(T.figure)}>
              <p className="text-muted text-[0.75rem]">Since you started</p>
              <p className="text-accent-ink mt-1 text-[2.25rem] leading-none font-semibold tracking-[-0.03em] tabular-nums">{pct(SINCE)}</p>
              <p className="text-faint mt-1.5 text-[0.6875rem] tabular-nums">
                {kept(SINCE)} of {SINCE.length} sessions
              </p>
            </div>
            <span className="fr-in bg-accent/12 text-accent-ink ml-auto inline-flex items-center gap-2 rounded-full py-1 pr-3 pl-2 text-small font-medium" style={d(T.verdict)}>
              <span className="bg-accent size-2 rounded-full" />
              Improving
            </span>
          </div>
          <div className="mt-5 flex h-12 items-end gap-[3px]">
            {START.map((k, i) => (
              <span key={`s${i}`} className={cn("fr-bar min-w-px flex-1 rounded-[2px]", k ? "bg-accent/45 h-10" : "bg-text/20 h-3.5")} style={d(T.start + i * 20)} />
            ))}
            <span className="fr-bar bg-accent mx-1.5 h-12 w-0.5 shrink-0 rounded-full" style={d(T.divider)} />
            {SINCE.map((k, i) => (
              <span key={`n${i}`} className={cn("fr-bar min-w-px flex-1 rounded-[2px]", k ? "bg-accent h-10" : "bg-error/80 h-3.5")} style={d(T.since + i * T.step)} />
            ))}
          </div>
          <div className="text-faint mt-2 flex justify-between text-[0.6875rem]">
            <span>Before you started</span>
            <span>Since</span>
          </div>
        </div>
      </div>
      <figcaption className={cn("text-faint mt-3 text-small", `${SHORT}:mt-2`)}>Example focus. Yours is counted from your own trades, from the day you start.</figcaption>
    </figure>
  );
}

/* The strip's pictures: the same example focus as above, so every figure agrees. */
function StepStart() {
  return (
    <div className={ART}>
      <p className="text-faint text-[0.6875rem]">Where you started</p>
      <p className="text-text/70 mt-1 text-[1.75rem] leading-none font-semibold tracking-[-0.03em] tabular-nums">{pct(START)}</p>
      <p className="text-faint mt-1.5 text-[0.6875rem] tabular-nums">
        {kept(START)} of {START.length} sessions before you started
      </p>
      <div className="mt-4 flex h-9 items-end gap-[2px]">
        {START.map((k, i) => (
          <span key={i} className={cn("min-w-px flex-1 rounded-[2px]", k ? "bg-accent/45 h-8" : "bg-text/20 h-3")} />
        ))}
      </div>
    </div>
  );
}

function StepCounted() {
  const days = [
    { day: "Mon 12 Oct", kept: true },
    { day: "Fri 9 Oct", kept: true },
    { day: "Thu 8 Oct", kept: false },
    { day: "Wed 7 Oct", kept: true },
  ];
  return (
    <div className={ART}>
      <ul className="flex flex-col">
        {days.map((r) => (
          <li key={r.day} className="border-line flex items-center justify-between gap-4 border-b py-2 text-small last:border-b-0">
            <span className="text-text/85">{r.day}</span>
            <span className={cn("inline-flex items-center gap-1.5", r.kept ? "text-accent-ink" : "text-error")}>
              {r.kept ? <Check className="size-3.5" strokeWidth={2.5} /> : <Minus className="size-3.5" strokeWidth={2.5} />}
              {r.kept ? "4 or fewer" : "More than 4"}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function StepReview() {
  return (
    <div className={ART}>
      <p className="text-text inline-flex items-center gap-2 text-small font-semibold">
        <Sparkles className="text-accent-ink size-3.5" strokeWidth={1.75} />
        Ready to review
      </p>
      <p className="text-muted mt-1 text-[0.75rem] leading-snug tabular-nums">
        {pct(START)} at the start, {pct(SINCE)} since.
      </p>
      <div className="mt-3 flex flex-col gap-1.5">
        {[
          { icon: Flag, label: "Finish it", on: true },
          { icon: Play, label: "Keep going", on: false },
          { icon: CornerUpRight, label: "Work on something else", on: false },
        ].map(({ icon: Icon, label, on }) => (
          <span key={label} className={cn("flex items-center gap-2 rounded-lg border px-3 py-1.5 text-[0.75rem]", on ? "border-accent/55 bg-accent/[0.06] text-text" : "border-line text-text/80")}>
            <Icon className={cn("size-3.5", on ? "text-accent-ink" : "text-muted")} strokeWidth={2} />
            {label}
          </span>
        ))}
      </div>
    </div>
  );
}
