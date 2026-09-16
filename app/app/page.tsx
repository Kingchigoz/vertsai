import {
  BarChart3,
  CalendarDays,
  Compass,
  LineChart,
  NotebookPen,
  Sparkles,
  Target,
} from "lucide-react";

import { AppHeroField } from "@/components/app/AppHeroField";
import { ConsistencyFrame } from "@/components/app/ConsistencyFrame";
import { CurrentDevelopmentPanel } from "@/components/app/CurrentDevelopmentPanel";
import { DashPanel, StatSlot, Unstarted } from "@/components/app/DashPanel";
import { RecentTradesTable } from "@/components/app/RecentTradesTable";
import { StartSteps } from "@/components/app/StartSteps";
import { ButtonLink } from "@/components/ui/Button";
import { SectionLabel } from "@/components/ui/SectionLabel";
import { getSessionUser } from "@/lib/auth/session";
import { listAccounts } from "@/lib/firestore/accounts";
import { readCurrentDevelopment } from "@/lib/firestore/development";
import { listTradePage } from "@/lib/firestore/trades";
import { panelView } from "@/lib/trading/development-presentation";
import {
  SECONDARY_CALL,
  onboardingStage,
  primaryCall,
  showsStartHere,
} from "@/lib/trading/onboarding";

export const metadata = { title: "Home" };

/**
 * Home — the daily starting point, per DESIGN-03 on the product roadmap: current
 * development focus, recent trades, reflection, performance context and AI insight.
 *
 * Built from the foundational-overview mockup's information architecture, not its
 * visual style. That mockup predates this brand — another product's name, a
 * photographic sidebar — so what carries across is which regions exist, what each is
 * for, and their relative weight.
 *
 * ─── Why it does not look like a stack of cards ────────────────────────────────────
 *
 * The first pass was seven identical surfaces in a grid, which is the default shape a
 * dashboard falls into and reads as a template rather than a product. Three things
 * fix that here, none of them decoration:
 *
 *   · The greeting sits on the product's own instrument — the drawn distance between a
 *     trader's plan and their execution — so signing in lands you inside the same
 *     argument the marketing site makes, rather than in a generic shell behind it.
 *   · Current development is materially different from its neighbours: cut into the
 *     page rather than lifted off it, with an emerald edge. It is also the one region
 *     here that reads its own state, which is what gives the grid a subject.
 *   · An ordered three-step rail sits above the grid, because an empty dashboard's real
 *     job is to stop being empty, and its order is the product's own dependency:
 *     account, then trade, then setup.
 *
 * ─── Nothing on this page is invented ──────────────────────────────────────────────
 *
 * Current development now reads what a trader is actually working on. Every other panel
 * still renders unstarted, because it still has no data layer: the trades table shows its
 * real column headers over an empty body, the performance slots show real labels against em
 * dashes, and the consistency plot draws its own axes with no series. Showing the shape of a
 * measurement without inventing its value teaches the reader what the panel will tell them;
 * a plausible-looking number in a product built on a trader's own history would poison
 * everything else here.
 *
 * The development dial went for that reason rather than despite it. A ring promises a
 * percentage of something being finished, and Phase 5A defines no such figure — a change in
 * a behavioural rate is not a fraction of a trader being complete. Keeping the ring would
 * have meant finding a number to fill it.
 *
 * ─── What this page reads ──────────────────────────────────────────────────────────
 *
 * Two booleans — does this trader have an account, and do they have a trade — which decide
 * the action the page leads with and whether the getting-started rail is still worth showing.
 * And what they are currently working on, which is the subject of the leading panel.
 *
 * All three are asked for together and as cheaply as the question allows: the accounts list
 * is already a small collection, the trade question is answered by asking the paged reader
 * for a single record rather than by counting a history nobody is going to read, and the
 * Development is two flat documents whose cost does not grow with how long it has been
 * running.
 *
 * Every link points at a route that exists. There are no dead controls: no search that
 * searches nothing, no reflection field that saves nowhere, no market-status badge
 * reporting a session nobody is connected to.
 */
export default async function HomePage() {
  // The layout has already rejected an unauthenticated request; this is the same
  // verified session, read again for the greeting. No new auth behaviour.
  const user = await getSessionUser();
  const firstName = user?.name?.trim().split(/\s+/)[0] ?? null;

  /*
   * A layout-rejected request never reaches here, so a missing user is impossible in
   * practice; the guard exists so this page never queries with an undefined uid.
   */
  const [accounts, firstPage, current] = user
    ? await Promise.all([
        listAccounts(user.uid),
        // One record answers "is there any history"; a count would read the lot.
        listTradePage(user.uid, { limit: 1 }),
        /*
         * Two flat documents, asked for alongside the other two questions rather than after
         * them. What a trader is working on is the subject of this page's leading panel, so
         * it is the one region here that reads its own state.
         */
        readCurrentDevelopment(user.uid),
      ])
    : [[], { trades: [] }, null];

  const facts = {
    hasAccounts: accounts.length > 0,
    hasTrades: firstPage.trades.length > 0,
  };
  const stage = onboardingStage(facts);
  const call = primaryCall(stage);

  return (
    <div className="mx-auto w-full max-w-[1400px] pb-4">
      {/* ──────────────────────────────────────────────────────────── the greeting */}
      <header className="bg-hero-ground border-line relative mt-6 overflow-hidden rounded-2xl border">
        <AppHeroField />

        <div
          aria-hidden="true"
          className="from-hero-ground via-hero-ground/80 absolute inset-0 bg-linear-to-r to-transparent to-92%"
        />

        <div className="relative px-6 py-10 sm:px-10 sm:py-12">
          <SectionLabel as="p" tone="accent">
            Discipline today. A better tomorrow.
          </SectionLabel>

          <h1 className="mt-5 text-[clamp(1.75rem,3.4vw,2.75rem)] leading-[1.04] font-semibold tracking-[-0.03em]">
            Welcome back
            {firstName ? (
              <>
                ,{" "}
                <span className="from-accent-light via-accent to-accent-deep bg-linear-to-r bg-clip-text text-transparent">
                  {firstName}
                </span>
              </>
            ) : null}
            .
          </h1>

          <p className="text-muted mt-4 max-w-lg text-small">
            {stage === "no-accounts"
              ? "Every trade belongs to an account — evaluation, funded or cash — because that is what decides whose money was at risk. Start there and the rest follows."
              : "Vertsai works from your own history. Once there are trades to read, this becomes the page you start the day on."}
          </p>

          <div className="mt-8 flex flex-wrap gap-3">
            <ButtonLink href={call.href} variant="primary" size="lg">
              {call.label}
            </ButtonLink>
            <ButtonLink href={SECONDARY_CALL.href} variant="secondary" size="lg">
              {SECONDARY_CALL.label}
            </ButtonLink>
          </div>
        </div>
      </header>

      {/*
       * ───────────────────────────────────────────────────────── what to do now
       *
       * Onboarding, and only onboarding. It disappears the moment a trader has an
       * account and a trade, because a dashboard that keeps instructing someone who
       * has been using it for a month has stopped paying attention to them.
       */}
      {showsStartHere(stage) ? (
        <div className="border-line mt-4 rounded-2xl border bg-surface/40 px-6 py-7 sm:px-8">
          <SectionLabel as="h2" className="mb-7 block">
            Start here
          </SectionLabel>
          <StartSteps facts={facts} />
        </div>
      ) : null}

      {/* ──────────────────────────────────────────────────────────────── dashboard */}
      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* ── the working column ── */}
        <div className="flex flex-col gap-4 lg:col-span-8">
          <DashPanel
            icon={Compass}
            title="Current development"
            tone="deep"
            action={{ label: "Development", href: "/app/development" }}
          >
            <CurrentDevelopmentPanel
              view={panelView(current?.development ?? null, current?.reading ?? null)}
            />

            {/* The two halves this product measures a focus against. */}
            <div className="border-line mt-8 grid gap-4 border-t pt-6 sm:grid-cols-2">
              <div>
                <SectionLabel tone="faint">In trading</SectionLabel>
                <p className="text-faint mt-2.5 text-small">
                  Whether the behaviour changed in your execution.
                </p>
              </div>
              <div>
                <SectionLabel tone="faint">In life</SectionLabel>
                <p className="text-faint mt-2.5 text-small">
                  Whether it resonates anywhere outside the screen.
                </p>
              </div>
            </div>
          </DashPanel>

          <DashPanel
            icon={LineChart}
            title="Recent trades"
            action={{ label: "All trades", href: "/app/trades" }}
          >
            <RecentTradesTable />
          </DashPanel>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <DashPanel icon={BarChart3} title="This week">
              <div className="grid grid-cols-2 gap-x-6 gap-y-7">
                <StatSlot label="P&L" />
                <StatSlot label="Win rate" />
                <StatSlot label="Trades" />
                <StatSlot label="Avg R:R" />
              </div>
              <p className="text-faint mt-7 text-small">
                Context, not a scoreboard. P&amp;L is one column here, never the
                headline.
              </p>
            </DashPanel>

            <DashPanel
              icon={CalendarDays}
              title="Consistency"
              action={{ label: "Calendar", href: "/app/calendar" }}
            >
              <ConsistencyFrame />
              <p className="text-faint mt-5 text-small">
                How steadily you followed your own plan across the week.
              </p>
            </DashPanel>
          </div>
        </div>

        {/* ── the daily column ── */}
        <div className="flex flex-col gap-4 lg:col-span-4">
          <DashPanel icon={Target} title="Today's focus">
            <Unstarted
              title="A plan, before the open."
              body="The one behaviour you intend to practise this session, written while you are calm. It is set from your current development focus."
            />
          </DashPanel>

          <DashPanel
            icon={Sparkles}
            title="Insight from your trades"
            action={{ label: "Insights", href: "/app/insights" }}
          >
            <Unstarted
              title="Evidence first, always."
              body="Vertsai will only raise a pattern once it appears across enough of your own history to be a pattern rather than a story — and it will show you the trades it read it from. Nothing appears here before then."
            />
          </DashPanel>

          <DashPanel
            icon={NotebookPen}
            title="Today's reflection"
            action={{ label: "Vertsai Coach", href: "/app/ai-coach" }}
          >
            <Unstarted
              title="What did today teach you?"
              body="A short note at the end of a session is what the data cannot capture on its own — intent, doubt, pressure. Reflections become part of what Vertsai reads back to you later."
            />
          </DashPanel>
        </div>
      </div>
    </div>
  );
}
