import { ArrowRight, NotebookPen, Wallet } from "lucide-react";

import Link from "next/link";

import { InsightsAccountSelect } from "@/components/app/InsightsAccountSelect";
import { InsightsFinding } from "@/components/app/InsightsFinding";
import { TallyBand, TallyKey } from "@/components/app/InsightsMarks";
import { InsightsMonths } from "@/components/app/InsightsMonths";
import { InsightsRegister } from "@/components/app/InsightsRegister";
import { InsightsSetups } from "@/components/app/InsightsSetups";
import { ButtonLink } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { SectionLabel } from "@/components/ui/SectionLabel";
import { cn } from "@/lib/cn";
import {
  CAPITAL_KIND_LABELS,
  accountDisplayName,
  type TradingAccount,
} from "@/lib/trading/accounts";
import { MARKET_SPECS } from "@/lib/trading/markets";
import {
  chapters,
  findings,
  noticedView,
  recordView,
  resolveChapter,
  setupView,
  tallies,
  type Chapter,
  type ChapterId,
} from "@/lib/trading/insight-presentation";
import type { InsightFacts } from "@/lib/trading/insights";

/**
 * Insights — the trader a record describes.
 *
 * ─── What this screen is for ───────────────────────────────────────────────────────
 *
 * Not a report and not a scoreboard. A trader comes here with one of three questions — has
 * anything changed, how am I actually trading, which of my setups do I really run — and comes
 * back because the answers keep growing. So the evidence is organised into chapters, each a
 * room with its own instrument, and the register across the top carries every chapter's live
 * figure. One glance answers the check-in; one click opens the exploring.
 *
 * Every chapter is an address. It can be opened in a tab, bookmarked, sent to a coach and
 * reversed with Back, and none of it needs JavaScript — which a set of client-side tabs
 * holding the same state could not claim.
 *
 * ─── The line the whole screen holds ───────────────────────────────────────────────
 *
 * One chapter makes claims and carries the engine's guardrails with them. The rest are a
 * census — counts of answers the trader gave — and make no claim that would need a tier
 * behind it. The two are never dressed alike, and a census is never narrated into a trend:
 * drawing three years of activity is a fact about the record, and saying "your reviewing has
 * slipped" would be a claim about the person that Phase 4A has no eligibility rules for.
 *
 * ─── Sparse and mature, both on purpose ────────────────────────────────────────────
 *
 * A new account shows the same five chapters with their figures near nought, so a trader
 * learns on their first day exactly what this product is going to work out about them and
 * what it will take. A mature one fills every room and gains a setup to open, a census of
 * three years and findings with their working folded underneath. Nothing appears from
 * nowhere; the rooms were always there.
 *
 * ─── Why this is a component and not the route ─────────────────────────────────────
 *
 * The route's job is to establish who is asking, settle which account they may see and read
 * the evidence once; this component's job is the experience. Keeping them apart means the
 * screen is a total function of the facts it is handed — it reaches for no session, no
 * database and no request of its own — so what it renders depends on nothing but its props.
 */
export function InsightsExperience({
  account,
  accounts,
  facts,
  setupNames,
  view,
  setup,
}: {
  account: TradingAccount;
  /** Everything the picker may offer. Already narrowed to what this trader may see. */
  accounts: readonly TradingAccount[];
  facts: InsightFacts;
  /** Only ever populated for the chapter that shows a setup's name. */
  setupNames: ReadonlyMap<string, string>;
  /** The chapter asked for, unvalidated: it is resolved against what this account has. */
  view: string;
  /** The setup asked for, unvalidated, for the same reason. */
  setup: string;
}) {
  const all = chapters(facts);
  const open = resolveChapter(view, all);

  /** Every address keeps the account, and a chapter keeps its own scope. */
  const address = (chapter: ChapterId, selected?: string) => {
    const next = new URLSearchParams({ account: account.id, view: chapter });
    if (selected) next.set("setup", selected);
    return `/app/insights?${next.toString()}`;
  };

  return (
    <Shell>
      <Masthead account={account} accounts={accounts} view={open.id} />

      <InsightsRegister chapters={all} open={open.id} href={(chapter) => address(chapter)} />

      {/*
       * Switching account or chapter replaces the room below, which a sighted trader sees and
       * a screen-reader user would otherwise have to go looking for. One polite line naming
       * what changed — not the whole page, which would read out the evidence every time
       * somebody moved the picker.
       */}
      <p role="status" aria-live="polite" className="sr-only">
        {open.name} for {accountDisplayName(account)}.
      </p>

      <Room
        chapter={open}
        account={account}
        facts={facts}
        setupNames={setupNames}
        selectedSetup={setup}
        address={address}
      />
    </Shell>
  );
}

/** The screen before an account is settled: the same chrome, and one way forward. */
export function InsightsWithoutAccount({ archived }: { archived: boolean }) {
  return (
    <Shell>
      <Masthead />
      <div className="bg-surface border-line mt-8 rounded-2xl border p-8 sm:p-10">
        <EmptyState
          icon={Wallet}
          label="No active accounts"
          title="Insights begin with an account."
          description={
            archived
              ? "Every account you have is archived. Reopen one, or make another, and what you record in it will start showing up here."
              : "Make an account, record the trades you take in it, and review them. Vertsai will work out what your own record supports — and decline, with its working, everything it cannot."
          }
          action={
            <ButtonLink href="/app/accounts/new" variant="primary" size="sm">
              Create account
            </ButtonLink>
          }
        />
      </div>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto w-full max-w-[82rem] pb-24">{children}</div>;
}

/* ──────────────────────────────────────────────────────────────── the masthead ───── */

function Masthead({
  account,
  accounts,
  view,
}: {
  account?: TradingAccount;
  accounts?: readonly TradingAccount[];
  view?: ChapterId;
}) {
  return (
    <header className="flex flex-col gap-8 pt-12 sm:flex-row sm:items-start sm:justify-between sm:gap-10 lg:pt-14">
      <div className="min-w-0">
        <SectionLabel as="p">Insights</SectionLabel>
        <h1 className="mt-5 max-w-[22ch] text-[clamp(1.75rem,3.2vw,2.5rem)] leading-[1.05] font-light tracking-[-0.032em] text-balance">
          The trader your record describes
        </h1>
      </div>

      {/*
       * Top right, and staying there. Everything below is scoped to this one account, so the
       * thing that sets the scope sits where the eye lands before it starts reading rather
       * than somewhere it has to be found afterwards.
       */}
      {account && accounts && accounts.length > 0 && view ? (
        <div className="shrink-0 sm:text-right">
          <InsightsAccountSelect accounts={accounts} selectedId={account.id} view={view} />
          <p className="text-faint mt-3 text-small">
            {[
              CAPITAL_KIND_LABELS[account.capitalKind],
              account.markets.map((market) => MARKET_SPECS[market].label).join(", "),
              account.currency,
            ]
              .filter(Boolean)
              .map((part, index) => (
                <span key={part} className="whitespace-nowrap">
                  {index > 0 ? (
                    <span className="text-line-strong mx-2" aria-hidden="true">
                      ·
                    </span>
                  ) : null}
                  {part}
                </span>
              ))}
          </p>
        </div>
      ) : null}
    </header>
  );
}

/* ────────────────────────────────────────────────────────────────── the rooms ───── */

/**
 * The open chapter, with its own name and standing stated before its contents.
 *
 * Every room opens the same way — what it is, then what is in it — so moving between them is
 * moving through one document rather than between five screens that happen to share a header.
 */
function Room({
  chapter,
  account,
  facts,
  setupNames,
  selectedSetup,
  address,
}: {
  chapter: Chapter;
  account: TradingAccount;
  facts: InsightFacts;
  setupNames: ReadonlyMap<string, string>;
  selectedSetup: string;
  address: (view: ChapterId, setup?: string) => string;
}) {
  return (
    <section aria-labelledby="room" className="border-line mt-10 border-t pt-10 sm:mt-12 sm:pt-12">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-baseline sm:justify-between sm:gap-10">
        <h2
          id="room"
          className="text-[clamp(1.25rem,2vw,1.625rem)] leading-tight font-light tracking-[-0.025em]"
        >
          {chapter.name}
        </h2>
        <p className="text-faint max-w-[64ch] text-small sm:text-right">{chapter.about}</p>
      </div>

      <div className="mt-10 sm:mt-12">
        {chapter.id === "worth" ? <Worth facts={facts} /> : null}
        {chapter.id === "trading" ? <Trading facts={facts} account={account} /> : null}
        {chapter.id === "setups" ? (
          <Setups
            facts={facts}
            setupNames={setupNames}
            selectedSetup={selectedSetup}
            address={address}
          />
        ) : null}
        {chapter.id === "noticed" ? <Noticed facts={facts} /> : null}
        {chapter.id === "record" ? <Record facts={facts} account={account} /> : null}
      </div>
    </section>
  );
}

/** A room with nothing in it yet: what it is for, and the one thing that fills it. */
function Unstarted({
  title,
  body,
  action,
}: {
  title: string;
  body: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="border-line rounded-2xl border border-dashed p-8 sm:p-10">
      <p className="max-w-[34ch] text-[clamp(1.125rem,1.8vw,1.375rem)] leading-snug font-light tracking-[-0.02em]">
        {title}
      </p>
      <p className="text-muted mt-4 max-w-[58ch] text-small">{body}</p>
      {action ? <div className="mt-7">{action}</div> : null}
    </div>
  );
}

/* ──────────────────────────────────────────────────────────── what it's worth ───── */

/**
 * The only chapter that makes a claim.
 *
 * Both questions stand whether or not they are answered, so a trader learns on day one what
 * this product is watching for. A refused comparison shows why and how far off it is, and
 * surrenders every figure that describes an outcome.
 */
function Worth({ facts }: { facts: InsightFacts }) {
  const asked = findings(facts);
  if (asked.length === 0) {
    return (
      <Unstarted
        title="Vertsai has no comparison to make on this account."
        body="Comparisons are built from reviewed trades. Once there are reviews here, both questions below start filling themselves in."
      />
    );
  }

  return (
    <div className="grid gap-4 xl:grid-cols-2">
      {asked.map((question) => (
        <InsightsFinding key={question.id} question={question} />
      ))}
    </div>
  );
}

/* ──────────────────────────────────────────────────────────────── how you trade ───── */

/**
 * The two questions every review asks, counted.
 *
 * Deliberately side by side and never joined. They are answers to different questions, and
 * Vertsai has never compared one with the other — a single instrument holding both would
 * assert a relationship the engine does not hold the evidence for.
 */
function Trading({ facts, account }: { facts: InsightFacts; account: TradingAccount }) {
  const both = tallies(facts.quality);

  if (both.length === 0) {
    return (
      <Unstarted
        title="Nothing has been reviewed on this account yet."
        body="A review is three answers: whether you followed your setup, how cleanly you executed, and what you noticed at the time. They are the only things here Vertsai cannot work out for itself."
        action={
          <ButtonLink
            href={`/app/trades?account=${account.id}`}
            variant="primary"
            size="md"
          >
            <NotebookPen className="size-4" strokeWidth={2} aria-hidden="true" />
            Review a trade
          </ButtonLink>
        }
      />
    );
  }

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {both.map((tally) => (
        <div
          key={tally.id}
          className="bg-surface border-line flex flex-col rounded-2xl border p-6 sm:p-8"
        >
          <p className="label text-faint">{tally.question}</p>

          <p className="mt-6 max-w-[30ch] text-[clamp(1.25rem,2vw,1.5rem)] leading-[1.3] font-light tracking-[-0.022em] text-balance">
            {tally.sentence}
          </p>

          <TallyBand segments={tally.segments} drawn={tally.drawable} className="mt-8" />
          <TallyKey segments={tally.segments} shares={tally.drawable} className="mt-5" />

          {!tally.drawable ? (
            <p className="text-faint mt-5 text-small">
              Too few reviews to draw a proportion from. The counts are the whole reading.
            </p>
          ) : null}

          {/* How the engine treats the middle answer, said rather than left to be found. */}
          <p className="text-faint border-line mt-7 border-t pt-5 text-small">{tally.note}</p>
        </div>
      ))}
    </div>
  );
}

/* ────────────────────────────────────────────────────────────────── your setups ───── */

function Setups({
  facts,
  setupNames,
  selectedSetup,
  address,
}: {
  facts: InsightFacts;
  setupNames: ReadonlyMap<string, string>;
  selectedSetup: string;
  address: (view: ChapterId, setup?: string) => string;
}) {
  if (facts.setups.length === 0) {
    return (
      <Unstarted
        title="No review on this account can be attributed to a setup."
        body="A review counts toward a setup only where Vertsai can establish which setup it was answered against. File your trades under a setup from your playbook and this chapter fills in."
        action={
          <ButtonLink href="/app/playbook" variant="secondary" size="md">
            Open your playbook
          </ButtonLink>
        }
      />
    );
  }

  return (
    <InsightsSetups
      view={setupView(facts.setups, setupNames, facts.quality, selectedSetup)}
      href={(setupId) => address("setups", setupId)}
      closeHref={address("setups")}
    />
  );
}

/* ───────────────────────────────────────────────────────────── what you notice ───── */

/**
 * The trader's own account of what was going on.
 *
 * The bars carry exactly one meaning: how often each word was chosen. Not a severity, not a
 * cost, not a ranking of harm — Phase 4A attributes no money to a factor, and the longest bar
 * is the most frequently named, never the worst.
 */
function Noticed({ facts }: { facts: InsightFacts }) {
  const view = noticedView(facts.quality);

  if (view === null) {
    return (
      <Unstarted
        title="Nothing has been named on this account yet."
        body="The third answer in a review is what you noticed at the time — hesitation, impatience, a changed plan. It is the one thing on this page Vertsai could never work out for itself."
      />
    );
  }

  return (
    <div>
      {/*
       * Two columns of ranked answers across the full measure, then the notes beneath them.
       *
       * Thirteen named answers in a single column is a list to be scrolled; across the width
       * of a desktop it is a shape to be read, and the notes that qualify it belong under the
       * whole thing rather than in a rail beside half of it.
       */}
      <ol className="grid min-w-0 gap-x-10 sm:grid-cols-2">
        {view.rows.map((row, index) => (
          <li
            key={row.label}
            className="group border-line border-b py-4 first:border-t sm:nth-2:border-t"
          >
            <div className="flex items-baseline justify-between gap-6">
              <span className="min-w-0 truncate text-body">
                <span aria-hidden="true" className="text-faint mr-3.5 text-small tabular-nums">
                  {String(index + 1).padStart(2, "0")}
                </span>
                {row.label}
              </span>
              <span className="text-muted shrink-0 text-small tabular-nums">{row.n}</span>
            </div>

            <span aria-hidden="true" className="bg-line mt-3 block h-[3px] w-full">
              <span
                className="bg-text/45 group-hover:bg-accent/70 block h-full transition-colors duration-150"
                style={{ width: `${(row.share.value ?? 0) * 100}%` }}
              />
            </span>
          </li>
        ))}
      </ol>

      <div className="mt-10 space-y-5 text-small">
        {view.nothing ? (
          <p className="bg-surface border-line text-muted rounded-2xl border px-6 py-5">
            {view.nothing.sentence}
          </p>
        ) : null}
        <p className="text-faint">{view.basis}</p>
        {view.unanswered ? <p className="text-faint">{view.unanswered}</p> : null}
        <p className="text-faint max-w-[92ch]">
          Bars are drawn against the answer you named most often, and carry nothing else.
          Vertsai attaches no money and no cost to any of them.
        </p>
      </div>
    </div>
  );
}

/* ────────────────────────────────────────────────────────────────── the record ───── */

/**
 * What Vertsai actually read.
 *
 * ─── Why truncation is stated and never implied ────────────────────────────────────
 *
 * A figure drawn from the most recent four hundred trades of twelve hundred is a different
 * claim from one drawn from all of them, and a trader who is not told cannot know which they
 * have just read.
 *
 * ─── Why the chapter ends in the journal ───────────────────────────────────────────
 *
 * The whole argument of this product is that a trader can disagree with it, and disagreeing
 * starts with looking. The link carries the account and the window — exactly what the journal
 * can filter on and exactly what this page read. It is deliberately not a link per finding:
 * the journal cannot filter on how a trade was reviewed, and a link that quietly dropped half
 * the scope would send a trader to a list that is not the one they were promised.
 */
function Record({ facts, account }: { facts: InsightFacts; account: TradingAccount }) {
  const view = recordView(facts);

  if (facts.window.tradesTotal === 0) {
    return (
      <Unstarted
        title="This account has no record yet."
        body="Insights are built from the trades you record and then review. Add the first one and every chapter here starts filling itself in."
        action={
          <ButtonLink
            href={`/app/trades/new?account=${account.id}`}
            variant="primary"
            size="md"
          >
            Add a trade
          </ButtonLink>
        }
      />
    );
  }

  const params = new URLSearchParams({ account: account.id });
  /* Only ever a real range. An absent day is not narrowed to, it is simply not sent. */
  if (facts.window.oldestTradingDay) params.set("from", facts.window.oldestTradingDay);
  if (facts.window.newestTradingDay) params.set("to", facts.window.newestTradingDay);

  return (
    <div className="space-y-10">
      <dl className="grid gap-x-12 gap-y-8 sm:grid-cols-2">
        <div className="min-w-0">
          <dt className="label text-faint">Window</dt>
          <dd className="mt-3 text-body tabular-nums">{view.span ?? "No trading days read."}</dd>
        </div>
        <div className="min-w-0">
          <dt className="label text-faint">What was read</dt>
          <dd className="text-muted mt-3 max-w-[44ch] text-body">{view.scope}</dd>
        </div>
      </dl>

      <div className="bg-surface border-line rounded-2xl border p-6 sm:p-8">
        <div className="flex flex-wrap items-baseline justify-between gap-x-8 gap-y-2">
          <p className="label text-faint">How much you have told it about</p>
          {view.coverage.percent ? (
            <p className="text-muted text-small tabular-nums">{view.coverage.percent}</p>
          ) : null}
        </div>

        <p className="sr-only">{view.coverage.sentence}</p>
        <TallyBand
          segments={view.coverage.segments}
          drawn={view.coverage.drawable}
          className="mt-6"
        />
        <p aria-hidden="true" className="text-muted mt-4 text-small tabular-nums">
          {view.coverage.sentence}
        </p>
      </div>

      <div>
        <p className="label text-faint">When you were trading</p>
        {view.activity ? (
          <InsightsMonths shape={view.activity} />
        ) : (
          <p className="text-faint mt-4 max-w-[56ch] text-small">{view.activityNote}</p>
        )}
      </div>

      <Link
        href={`/app/trades?${params.toString()}`}
        className={cn(
          "group bg-surface border-line hover:border-line-strong flex items-center",
          "justify-between gap-6 rounded-2xl border px-6 py-5 transition-colors duration-150",
        )}
      >
        <span className="min-w-0">
          <span className="group-hover:text-accent block text-body transition-colors duration-150">
            Open these trades in your journal
          </span>
          <span className="text-faint mt-1 block text-small">
            Every figure on this page was read from them.
          </span>
        </span>
        <ArrowRight
          className="text-muted size-4 shrink-0 transition-transform duration-150 group-hover:translate-x-0.5"
          aria-hidden="true"
        />
      </Link>
    </div>
  );
}
