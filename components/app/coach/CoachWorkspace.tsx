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

import { SkeletonLine } from "@/components/ui/FormSkeleton";
import { cn } from "@/lib/cn";
import { briefSummary, type Coach, type CoachProfile } from "@/lib/coach";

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
  return (
    <div className="mx-auto w-full max-w-[80rem] pt-10 pb-12 lg:pt-12">
      {/* ── heading ─────────────────────────────────────────────────────────── */}
      <header className="flex flex-wrap items-end justify-between gap-x-8 gap-y-5">
        <div className="flex min-w-0 items-center gap-4 sm:gap-5">
          <CoachPortrait coach={coach} size={64} />
          <div className="min-w-0">
            <p className="label text-muted">Vertsai Coach</p>
            <h1 className="mt-2 text-[clamp(1.875rem,2.6vw+0.5rem,2.625rem)] leading-[1.05] font-semibold tracking-[-0.03em]">
              Coaching with <span className={ACCENT_TEXT}>{coach.displayName}</span>
            </h1>
            <p className="text-muted mt-2 text-body">{briefSummary(profile)}</p>
          </div>
        </div>
        <Link
          href="/app/ai-coach/brief"
          className="border-line-strong hover:bg-surface-raised focus-visible:ring-accent/60 bg-bg/60 inline-flex h-10 items-center gap-2 rounded-full border px-5 text-small font-medium backdrop-blur-sm transition-colors focus-visible:ring-2 focus-visible:outline-none"
        >
          Your brief
        </Link>
      </header>

      <div className="mt-10 grid gap-6 lg:mt-12 lg:grid-cols-[minmax(0,8fr)_minmax(0,4fr)] xl:gap-8">
        {/* ── sessions ─────────────────────────────────────────────────────── */}
        <section aria-labelledby="coach-sessions" className={cn(SURFACE, "p-6 sm:p-8")}>
          <h2 id="coach-sessions" className="text-[1.25rem] font-semibold tracking-[-0.015em]">
            Sessions
          </h2>
          <p className="text-muted mt-1.5 max-w-[38rem] text-small">
            Coaching sessions open as Vertsai Coach comes online. Your brief is set, so {coach.displayName} will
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
          <section aria-labelledby="coach-brief" className={cn(SURFACE, "p-6")}>
            <div className="flex items-baseline justify-between gap-4">
              <h2 id="coach-brief" className="text-body font-semibold">
                Your brief
              </h2>
              <Link
                href="/app/ai-coach/brief"
                className="text-muted hover:text-text focus-visible:ring-accent/60 -my-3 inline-flex min-h-11 items-center rounded-md px-2 text-small underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:outline-none"
              >
                Edit<span className="sr-only"> your brief</span>
              </Link>
            </div>
            <CoachBriefSheet profile={profile} mode="compact" className="mt-4" />
          </section>

          {/* ── what the coach will work from ──────────────────────────────── */}
          <section aria-labelledby="coach-context" className={cn(SURFACE, "p-6")}>
            <h2 id="coach-context" className="text-body font-semibold">
              What {coach.displayName} will work from
            </h2>
            <ul className="mt-3 -mx-2">
              {CONTEXT.map(({ icon: Icon, label, href, detail }) => (
                <li key={href}>
                  <Link
                    href={href}
                    className="hover:bg-surface-raised focus-visible:ring-accent/60 group flex items-center gap-3 rounded-lg px-2 py-2.5 transition-colors focus-visible:ring-2 focus-visible:outline-none"
                  >
                    <Icon className="text-muted size-[18px] shrink-0" strokeWidth={1.75} aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-small font-medium">{label}</span>
                      <span className="text-faint block text-[0.75rem] leading-snug">{detail}</span>
                    </span>
                    <ArrowRight className="text-faint group-hover:text-text size-4 shrink-0 transition-colors" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}

/** The workspace's footprint, for its loading boundary: heading, sessions, brief and context. */
export function CoachWorkspaceSkeleton() {
  return (
    <div data-route-loading="Vertsai Coach" role="status" aria-live="polite" className="mx-auto w-full max-w-[80rem] pt-10 pb-12 lg:pt-12">
      <span className="sr-only">Loading…</span>
      <div aria-hidden="true" className="motion-safe:animate-pulse">
        <div className="flex items-center gap-4 sm:gap-5">
          <SkeletonLine className="size-16 shrink-0 rounded-full" />
          <div className="min-w-0 flex-1 space-y-2.5">
            <SkeletonLine className="h-3 w-24" />
            <SkeletonLine className="h-9 w-full max-w-72" />
            <SkeletonLine className="h-4 w-full max-w-56" />
          </div>
        </div>
        <div className="mt-10 grid gap-6 lg:mt-12 lg:grid-cols-[minmax(0,8fr)_minmax(0,4fr)] xl:gap-8">
          <div className={cn(SURFACE, "h-[26rem]")} />
          <div className="grid content-start gap-6">
            <div className={cn(SURFACE, "h-56")} />
            <div className={cn(SURFACE, "h-64")} />
          </div>
        </div>
      </div>
    </div>
  );
}
