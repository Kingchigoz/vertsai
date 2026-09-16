import { DevelopmentBoundary } from "@/components/app/DevelopmentBoundary";
import { DevelopmentProvenance } from "@/components/app/DevelopmentProvenance";
import { DevelopmentStanding } from "@/components/app/DevelopmentStanding";
import { ButtonLink } from "@/components/ui/Button";
import { SectionLabel } from "@/components/ui/SectionLabel";
import type { ActiveView, EmptyView } from "@/lib/trading/development-presentation";

/**
 * Development — what you are working on, and what has happened since.
 *
 * ─── What this screen is, and what it is deliberately not ──────────────────────────
 *
 * Insights is plural and passive: five rooms, a register across the top, scoped to one
 * account, answering "what does my record support". Development is singular and authored.
 * The trader chose this, at a moment they chose, and they are the subject of the page.
 *
 * So there is no navigation inside it. No register, no chapters, no tabs, no account
 * picker. One subject, one screen, read top to bottom. That structural difference is what
 * stops Development reading as a second Insights before a single styling decision is made,
 * and the absence of the account picker is the most legible half of it.
 *
 * ─── The trader writes the headline ────────────────────────────────────────────────
 *
 * On every other page in this product the largest words are ours. Here they are theirs. A
 * page about developing the trader behind the trade that led with a figure Vertsai computed
 * would be making the wrong thing the subject, however good the figure.
 *
 * ─── Why this is a component and not the route ─────────────────────────────────────
 *
 * The route establishes who is asking and reads the record; this renders it. Keeping them
 * apart means the screen is a total function of its props — no session, no database, no
 * request — so every state below can be rendered in a test from a plain object.
 */

export function Shell({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto w-full max-w-[72rem] pb-24">{children}</div>;
}

/* ────────────────────────────────────────────────────────── what is running ───── */

/**
 * The Development a trader is working on.
 *
 * ─── The order is the argument ─────────────────────────────────────────────────────
 *
 * What they committed to, where the line falls, what the record on each side of it says,
 * and only then how that was arrived at. A page that led with the figure would be a report
 * about a number; this leads with the sentence they wrote, which is the thing the number is
 * about.
 *
 * ─── Measured and unmeasured share every line of this ──────────────────────────────
 *
 * Same heading, same weight, same position, same provenance rule. The only difference is
 * what occupies the evidence region, and for an unmeasured Development that region says what
 * Vertsai is doing instead rather than apologising for what it cannot do. Two layouts would
 * have made one of them the real page and the other the consolation.
 */
export function DevelopmentActive({
  view,
  announcement,
  rename,
  ending,
}: {
  view: ActiveView;
  /** What just happened, for a screen reader. Never rendered visually. */
  announcement?: string | null;
  /** The one edit a running Development allows. Sits with the words it changes. */
  rename?: React.ReactNode;
  /** How this Development can be brought to an end. Rendered last, and quietly. */
  ending?: React.ReactNode;
}) {
  return (
    <>
      {announcement ? (
        <p role="status" aria-live="polite" className="sr-only">
          {announcement}
        </p>
      ) : null}

      <header className="pt-12 lg:pt-14">
        <SectionLabel as="p">Development</SectionLabel>

        {/*
         * The trader's own words, and the largest thing on the page.
         *
         * On every other screen in this product the biggest type is ours. Here it is theirs,
         * because a page about developing the trader behind the trade that led with a figure
         * Vertsai computed would have made the wrong thing the subject.
         */}
        <h1 className="mt-5 max-w-[26ch] text-[clamp(1.75rem,3.2vw,2.5rem)] leading-[1.05] font-light tracking-[-0.032em] break-words text-balance">
          {view.header.title}
        </h1>

        {/* Everything fixed about it, in one quiet line. None of it is a control. */}
        <p className="text-faint mt-5 text-small">
          <span className="whitespace-nowrap">Started {view.header.startedOn}</span>
          <Dot />
          <span>{view.header.scope}</span>
          {view.header.measure ? (
            <>
              <Dot />
              <span>{view.header.measure}</span>
            </>
          ) : null}
        </p>

        {rename}
      </header>

      <section
        aria-label="What your record says on each side of the day you started"
        className="border-line mt-10 border-t pt-10 sm:mt-12 sm:pt-12"
      >
        {view.boundary.before || view.boundary.since ? (
          <DevelopmentBoundary
            boundary={view.boundary}
            beforeNote={
              view.boundary.before ? undefined : "No reviews from before the day you started."
            }
            sinceNote={view.boundary.since ? undefined : "Being counted again."}
            className="mb-12"
          />
        ) : null}

        <DevelopmentStanding standing={view.standing} />

        {view.provenance ? <DevelopmentProvenance provenance={view.provenance} /> : null}
      </section>

      {ending ? <section className="mt-16">{ending}</section> : null}
    </>
  );
}

/** The product's own separator between facts that are not a list. */
function Dot() {
  return (
    <span className="text-line-strong mx-2" aria-hidden="true">
      ·
    </span>
  );
}

/* ───────────────────────────────────────────────────────────── nothing yet ───── */

/**
 * The page before there is anything on it.
 *
 * ─── Why this is an argument rather than an empty state ────────────────────────────
 *
 * "One at a time" is the product's position, not a limitation of the storage. A screen that
 * merely said "no current development" would leave a trader to infer that Vertsai had not
 * got round to letting them have several, which is the opposite of what is meant.
 *
 * ─── The diagram is the promise ────────────────────────────────────────────────────
 *
 * The same instrument that will carry the figures is drawn here carrying its explanation
 * instead. It is not a gauge reading zero — there is no reading on it at all — and it
 * teaches, in one glance and before any commitment, exactly what starting a Development
 * does: it puts a line in your record, and afterwards the two sides can be told apart.
 */
export function DevelopmentEmpty({
  view,
  ended,
}: {
  view: EmptyView;
  /** Continuity after finishing something, so six weeks of work does not simply vanish. */
  ended?: React.ReactNode;
}) {
  return (
    <>
      <header className="pt-12 lg:pt-14">
        <SectionLabel as="p">Development</SectionLabel>

        <h1 className="mt-5 max-w-[18ch] text-[clamp(1.75rem,3.2vw,2.5rem)] leading-[1.05] font-light tracking-[-0.032em] text-balance">
          {view.headline}
        </h1>

        {/*
         * Said to somebody who has just finished one, and to nobody else.
         *
         * Without it, ending a Development drops the trader onto a screen identical to the
         * one a brand-new account sees — which reads as though what they just finished never
         * happened, and leaves the most useful fact of all, that the next one can begin,
         * entirely unsaid.
         */}
        {view.justEnded ? (
          <p className="border-accent/40 text-muted mt-6 max-w-[58ch] border-l-2 py-1 pl-5 text-small">
            {view.justEnded}
          </p>
        ) : null}

        <p className="text-muted mt-6 max-w-[54ch] text-body">{view.argument}</p>

        <div className="mt-8">
          <ButtonLink href="/app/development/new" variant="primary" size="lg">
            Start something
          </ButtonLink>
        </div>
      </header>

      <section
        aria-label="How a Development is measured"
        className="border-line mt-12 border-t pt-12"
      >
        <DevelopmentBoundary
          boundary={{ before: null, since: null }}
          beforeNote={view.beforeNote}
          sinceNote={view.sinceNote}
        />

        <p className="text-faint mt-8 max-w-[66ch] text-small">{view.apart}</p>

        {view.withoutHistory ? (
          <p className="text-faint mt-3 max-w-[66ch] text-small">{view.withoutHistory}</p>
        ) : null}
      </section>

      {ended}
    </>
  );
}
