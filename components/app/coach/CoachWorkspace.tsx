import Link from "next/link";
import {
  ArrowRight,
  BookOpen,
  CalendarDays,
  CandlestickChart,
  Compass,
  Moon,
  NotebookPen,
  Sunrise,
  CalendarRange,
  type LucideIcon,
} from "lucide-react";

import { cn } from "@/lib/cn";
import { briefSummary, type Coach, type CoachProfile } from "@/lib/coach";

import { CoachBriefLink } from "./CoachBriefEntry";
import { CoachBriefSheet } from "./CoachBriefSheet";
import { CoachPortrait } from "./CoachPortrait";

const ACCENT_TEXT = "text-accent in-[[data-environment=depth][data-theme=light]]:text-accent-deep";
const SURFACE = "border-line bg-surface min-w-0 rounded-2xl border";

/*
 * What coaching will be made of. Each is a session with a purpose and a moment in the
 * trading day, not a chat: the product is the coaching, the context it draws on and what the
 * trader does next. None of them is open yet, and they say so rather than offering a box to
 * type into that nothing would answer.
 */
const SESSIONS: { icon: LucideIcon; title: string; purpose: string }[] = [
  { icon: Sunrise, title: "Prepare for the day", purpose: "Your plan, your focus and your rules, before the open." },
  { icon: NotebookPen, title: "Review a trade", purpose: "One trade, against its setup and what you meant to do." },
  { icon: Moon, title: "Review the day", purpose: "What went to plan, what didn't, and what to carry forward." },
  { icon: CalendarRange, title: "Weekly review", purpose: "The week as a whole: patterns, progress and next week's focus." },
];

/* Where the coach's context will come from: the trader's own Vertsai, linked rather than copied. */
const CONTEXT: { icon: LucideIcon; label: string; href: string; detail: string }[] = [
  { icon: CandlestickChart, label: "Trades", href: "/app/trades", detail: "Every trade you record, and its review." },
  { icon: BookOpen, label: "Playbook", href: "/app/playbook", detail: "Your setups and the rules you trade them by." },
  { icon: Compass, label: "Development", href: "/app/development", detail: "The behaviour you're working on, and its evidence." },
  { icon: CalendarDays, label: "Calendar", href: "/app/calendar", detail: "Your trading days over time." },
];

/**
 * Vertsai Coach, once the trader has set up their coach.
 *
 * Coaching, the trader's context, and action, in that order of attention: the sessions
 * coaching will happen in, the brief that shapes them, and the parts of Vertsai the coach
 * will work from. The coach is a portrait and a name at the top; the work is the page.
 */
export function CoachWorkspace({ coach, profile }: { coach: Coach; profile: CoachProfile }) {
  return <WorkspaceComposition loaded={{ coach, profile }} />;
}

/**
 * The workspace while it loads: the same composition, with only the trader's own content
 * still to arrive.
 *
 * Everything that is the same for every trader is drawn for real here (the headings, the
 * four sessions, the brief's sections, the context rows, the "Your brief" control), so the
 * frame a trader sees first is the frame they keep. Only what belongs to them (their coach's
 * face and name, their summary, the sentences of their brief) is a placeholder, and only
 * the placeholders breathe. Nothing in the skeleton is interactive.
 */
export function CoachWorkspaceSkeleton() {
  return (
    <div data-route-loading="Vertsai Coach" role="status" aria-live="polite">
      <span className="sr-only">Loading…</span>
      <div aria-hidden="true" inert>
        <WorkspaceComposition loaded={null} />
      </div>
    </div>
  );
}

/* Placeholders sit on the panel surface, so they take the step above it to be seen. */
const PLACEHOLDER = "bg-surface-raised rounded-md motion-safe:animate-pulse";

/** A placeholder occupying exactly one line box of the text it stands in for. */
function Line({ width, className }: { width: string; className?: string }) {
  return (
    <span className={cn("flex items-center", className)}>
      <span className={cn(PLACEHOLDER, "block h-[0.62em]", width)} />
    </span>
  );
}

/** A word-sized placeholder inside running text, such as the coach's name. */
function Word({ width = "w-[2.2em]" }: { width?: string }) {
  return <span className={cn(PLACEHOLDER, "inline-block h-[0.72em] align-[-0.06em]", width)} />;
}

/*
 * The compact brief's sections, and the lines each typically wraps to at each width: the
 * brief sits in a narrow column on a phone and from `lg` up (a little wider from `2xl`), and
 * spans the page between, where its sentences run to a single line each.
 */
const BRIEF_SECTIONS = [
  { label: "About you", lines: [["w-full", ""], ["w-full", "md:hidden lg:flex"], ["w-3/5", "md:hidden lg:flex 2xl:hidden"]] },
  { label: "Focus", lines: [["w-4/5", ""]] },
  { label: "Rhythm", lines: [["w-full", ""], ["w-2/5", "md:hidden lg:flex"], ["w-1/3", "md:hidden"]] },
];

function WorkspaceComposition({ loaded }: { loaded: { coach: Coach; profile: CoachProfile } | null }) {
  const name = loaded ? loaded.coach.displayName : null;
  return (
    <div className="mx-auto w-full max-w-[80rem] pt-10 pb-12 lg:pt-12">
      {/* ── heading ─────────────────────────────────────────────────────────── */}
      <header className="flex flex-wrap items-end justify-between gap-x-8 gap-y-5">
        <div className="flex min-w-0 items-center gap-4 sm:gap-5">
          {loaded ? (
            <CoachPortrait coach={loaded.coach} size={64} />
          ) : (
            /* The portrait's own frame (CoachPortrait): a 64px circle with its ring. Not PLACEHOLDER, whose corners would square it. */
            <span className="ring-line-strong bg-surface-raised inline-block size-16 shrink-0 rounded-full ring-1 motion-safe:animate-pulse" />
          )}
          <div className="min-w-0">
            <p className="label text-muted">Vertsai Coach</p>
            <h1 className="mt-2 text-[clamp(1.875rem,2.6vw+0.5rem,2.625rem)] leading-[1.05] font-semibold tracking-[-0.03em]">
              Coaching with{" "}
              {name ? <span className={ACCENT_TEXT}>{name}</span> : <Word />}
            </h1>
            {loaded ? (
              <p className="text-muted mt-2 text-body">{briefSummary(loaded.profile)}</p>
            ) : (
              /* The summary wraps to a second line on a phone, as the real one does. */
              <div className="mt-2 text-body">
                <Line width="w-[18rem] max-w-full" className="h-[1.65em]" />
                <Line width="w-[9rem]" className="h-[1.65em] sm:hidden" />
              </div>
            )}
          </div>
        </div>
        {loaded ? (
          <CoachBriefLink className={BRIEF_BUTTON}>Your brief</CoachBriefLink>
        ) : (
          <span className={BRIEF_BUTTON}>Your brief</span>
        )}
      </header>

      <div className="mt-10 grid gap-6 lg:mt-12 lg:grid-cols-[minmax(0,8fr)_minmax(0,4fr)] xl:gap-8">
        {/* ── sessions ─────────────────────────────────────────────────────── */}
        <section aria-labelledby={loaded ? "coach-sessions" : undefined} className={cn(SURFACE, "p-6 sm:p-8")}>
          <h2 id={loaded ? "coach-sessions" : undefined} className="text-[1.25rem] font-semibold tracking-[-0.015em]">
            Sessions
          </h2>
          <p className="text-muted mt-1.5 max-w-[38rem] text-small">
            Coaching sessions open as Vertsai Coach comes online. Your brief is set, so {name ?? <Word />} will
            start from it.
          </p>
          <ul className="mt-6 grid gap-3 md:grid-cols-2">
            {SESSIONS.map(({ icon: Icon, title, purpose }) => (
              <li key={title} className="border-line rounded-xl border p-5">
                <div className="flex items-start justify-between gap-3">
                  <Icon className={cn("size-5 shrink-0", ACCENT_TEXT)} strokeWidth={1.75} aria-hidden="true" />
                  <span className="text-faint border-line rounded-full border px-2.5 py-0.5 text-[0.75rem]">Not open yet</span>
                </div>
                <h3 className="mt-4 text-body font-semibold">{title}</h3>
                <p className="text-muted mt-1 text-small leading-relaxed">{purpose}</p>
              </li>
            ))}
          </ul>
        </section>

        <div className="grid min-w-0 content-start gap-6">
          {/* ── the brief, in short ────────────────────────────────────────── */}
          <section aria-labelledby={loaded ? "coach-brief" : undefined} className={cn(SURFACE, "p-6")}>
            <div className="flex items-baseline justify-between gap-4">
              <h2 id={loaded ? "coach-brief" : undefined} className="text-body font-semibold">
                Your brief
              </h2>
              {loaded ? (
                <CoachBriefLink className={EDIT_LINK}>
                  Edit<span className="sr-only"> your brief</span>
                </CoachBriefLink>
              ) : (
                <span className={EDIT_LINK}>Edit</span>
              )}
            </div>
            {loaded ? (
              <CoachBriefSheet profile={loaded.profile} mode="compact" className="mt-4" />
            ) : (
              /* The compact brief's own structure: a label and its sentences per section. */
              <div className="divide-line mt-4 divide-y">
                {BRIEF_SECTIONS.map((section) => (
                  <section key={section.label} className="py-4 first:pt-0 last:pb-0">
                    <h3 className="label text-faint">{section.label}</h3>
                    <div className="mt-2 text-small leading-relaxed">
                      {section.lines.map(([width, visibility], index) => (
                        <Line key={index} width={width} className={cn("h-[1.625em]", visibility)} />
                      ))}
                    </div>
                  </section>
                ))}
              </div>
            )}
          </section>

          {/* ── what the coach will work from ──────────────────────────────── */}
          <section aria-labelledby={loaded ? "coach-context" : undefined} className={cn(SURFACE, "p-6")}>
            <h2 id={loaded ? "coach-context" : undefined} className="text-body font-semibold">
              What {name ?? <Word />} will work from
            </h2>
            <ul className="mt-3 -mx-2">
              {CONTEXT.map(({ icon: Icon, label, href, detail }) => {
                const row = (
                  <>
                    <Icon className="text-muted size-[18px] shrink-0" strokeWidth={1.75} aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-small font-medium">{label}</span>
                      <span className="text-faint block text-[0.75rem] leading-snug">{detail}</span>
                    </span>
                    <ArrowRight className="text-faint group-hover:text-text size-4 shrink-0 transition-colors" aria-hidden="true" />
                  </>
                );
                return (
                  <li key={href}>
                    {loaded ? (
                      <Link href={href} className={CONTEXT_ROW}>
                        {row}
                      </Link>
                    ) : (
                      <span className={CONTEXT_ROW}>{row}</span>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}

const BRIEF_BUTTON =
  "border-line-strong hover:bg-surface-raised focus-visible:ring-accent/60 bg-bg/60 inline-flex h-10 items-center gap-2 rounded-full border px-5 text-small font-medium backdrop-blur-sm transition-colors focus-visible:ring-2 focus-visible:outline-none";
const EDIT_LINK =
  "text-muted hover:text-text focus-visible:ring-accent/60 -my-3 inline-flex min-h-11 items-center rounded-md px-2 text-small underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:outline-none";
const CONTEXT_ROW =
  "hover:bg-surface-raised focus-visible:ring-accent/60 group flex items-center gap-3 rounded-lg px-2 py-2.5 transition-colors focus-visible:ring-2 focus-visible:outline-none";
