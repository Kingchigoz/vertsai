import {
  BarChart3,
  BookOpen,
  MessagesSquare,
  Target,
  Trophy,
  Zap,
  type LucideIcon,
} from "lucide-react";

import { cookies } from "next/headers";

import { CoachChooser } from "@/components/app/CoachChooser";
import { getSessionUser } from "@/lib/auth/session";
import { readCoachId } from "@/lib/coach";
import { getThemePreference } from "@/lib/firestore/preferences";
import { THEME_COOKIE, readTheme, resolveTheme } from "@/lib/theme";

export const metadata = { title: "Vertsai Coach" };

/**
 * The first thing a trader sees in Vertsai Coach: who they would like beside them.
 *
 * ─── Why the page is only a composition ───────────────────────────────────────────
 *
 * Everything that changes lives in CoachChooser; this lays it out and reads the incoming
 * choice. The choice arrives as a query string today and will arrive from a stored
 * preference later, and because the page already has to validate an untrusted string, that
 * later change is a different source for one value rather than a different screen.
 *
 * ─── The right-hand column ────────────────────────────────────────────────────────
 *
 * It says what the coach is for, so the decision is not made blind. It sits beside the
 * choice rather than above it because it is reference material — read once, glanced at
 * after — and it drops below the cards on a narrow screen, where there is no beside.
 */
const BENEFITS: { icon: LucideIcon; label: string }[] = [
  { icon: MessagesSquare, label: "Get personalized guidance" },
  { icon: BarChart3, label: "Ask questions anytime" },
  { icon: BookOpen, label: "Learn from your trades" },
  { icon: Target, label: "Build better habits" },
  { icon: Zap, label: "Stay consistent" },
  { icon: Trophy, label: "Reach your goals" },
];

export default async function AICoachPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const chosen = readCoachId(query.coach);
  const cookieTheme = (await cookies()).get(THEME_COOKIE)?.value;
  const cookieChoice = readTheme(cookieTheme);
  const user = cookieChoice ? null : await getSessionUser();
  const theme = resolveTheme(
    cookieTheme,
    user ? await getThemePreference(user.uid) : null,
  );

  return (
    /*
     * A single emerald breath behind the choice, the way the design lights the middle of the
     * page. It is a background, so it is behind everything and catches no clicks.
     */
    /*
     * The whole choice, inside one screen.
     *
     * Once the two columns are side by side there is a known height to work with, so the page
     * takes exactly the viewport — cancelling the shell's bottom padding, which is meant for
     * pages that scroll — and hands the leftover to the cards.
     *
     * The fit is tied to the same breakpoint as the two-column grid, and that is the whole
     * point rather than a detail. A percentage height can only resolve against a track that
     * has a height of its own. In one column the cards' row and the reference column's row
     * are both sized by their content, so `h-full` asks a track how tall it is while that
     * track is still waiting on this answer; the chain bottoms out at nothing and the cards
     * disappear. Two columns means one row, the row is the viewport, and every height below
     * it resolves. Narrower than that, the page is an ordinary scrolling column again.
     *
     * Nothing here clips, either. If the arithmetic ever fails to fit, the page must overflow
     * where it can be scrolled to rather than swallow the thing it exists to show.
     */
    <div className="relative xl:-mb-24 xl:h-dvh">
      <div
        aria-hidden="true"
        className="from-accent/6 pointer-events-none absolute inset-x-0 -top-10 h-[34rem] bg-[radial-gradient(60%_60%_at_50%_0%,var(--tw-gradient-from),transparent_70%)]"
      />

      <div className="relative mx-auto grid w-full max-w-[1340px] gap-8 pt-6 pb-10 xl:h-full xl:grid-cols-[minmax(0,1fr)_13rem] xl:grid-rows-[minmax(0,1fr)] xl:gap-14 xl:pb-4">
        <div className="flex min-h-0 min-w-0 flex-col xl:h-full">
          <header className="shrink-0 text-center">
            <p className="label text-faint">Welcome to</p>
            <h1 className="mt-2 text-[clamp(2rem,3.6vw+0.5rem,3.75rem)] leading-[1.02] font-bold tracking-[-0.035em]">
              Vertsai <span className="text-accent">Coach</span>
            </h1>
            <p className="text-muted mt-2.5 text-body">
              Your personal AI trading coach, available 24/7.
            </p>
            <p className="mt-1.5 text-body">
              Choose the coach you&rsquo;d like beside you as you develop as a trader.
            </p>
          </header>

          <div className="mx-auto mt-6 flex min-h-0 w-full max-w-[58rem] flex-1 flex-col">
            <CoachChooser initial={chosen} theme={theme} />
          </div>
        </div>

        {/* ── what the coach is for ──────────────────────────────────────── */}
        <aside className="min-w-0 overflow-hidden xl:pt-4">
          <p className="font-hand text-text text-[2.125rem] leading-[1.12]">
            Same Discipline.
            <br />A Brighter
            <br />
            Tomorrow.
          </p>
          <Underscore />

          <ul className="mt-10 space-y-[1.4rem]">
            {BENEFITS.map(({ icon: Icon, label }) => (
              <li key={label} className="flex items-start gap-3.5">
                <Icon className="text-accent mt-px size-[22px] shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span className="text-small leading-snug">{label}</span>
              </li>
            ))}
          </ul>

          <figure className="mt-12 m-0">
            <blockquote className="font-hand text-muted text-[1.625rem] leading-[1.22]">
              &ldquo;A better trader is a more intentional you.&rdquo;
            </blockquote>
            <figcaption className="label text-faint mt-3">— Vertsai</figcaption>
          </figure>
        </aside>
      </div>
    </div>
  );
}

/**
 * The brand's underline stroke.
 *
 * Two quick tapering sweeps, the mark that sits beneath the hand-lettering everywhere in
 * Vertsai's artwork. Drawn rather than imported because it is two curves, and an image of
 * two curves would not take the accent colour.
 */
function Underscore() {
  return (
    <svg viewBox="0 0 120 18" className="text-accent mt-2.5 h-5 w-[8.5rem]" aria-hidden="true" fill="none">
      <path d="M2 11C26 4 74 2 114 5" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" />
      <path d="M16 16C38 11 76 10 104 12" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" opacity="0.75" />
    </svg>
  );
}
