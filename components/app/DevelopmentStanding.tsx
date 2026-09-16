import { DotField } from "@/components/app/InsightsMarks";
import { ButtonLink } from "@/components/ui/Button";
import type { Next, Standing } from "@/lib/trading/development-presentation";

/**
 * The one thing Vertsai says about a Development.
 *
 * ─── Why one reason and not a list ─────────────────────────────────────────────────
 *
 * Phase 5A collects every veto, which is right for an engine. A trader reading five reasons
 * at once learns none of them, so exactly one leads — chosen upstream, where the choice can
 * be argued with in a test — and this renders whichever arrived.
 *
 * ─── Why every branch looks almost the same ────────────────────────────────────────
 *
 * Because they are all the same kind of statement. A finding is not a reward and a refusal
 * is not a penalty; both are Vertsai reporting what it can and cannot support from the
 * trader's own record. Making the answered case louder — larger, greener, animated — would
 * turn a rate moving into praise, which is precisely what this product refuses to do. The
 * only thing a finding gets that a refusal does not is one extra line of arithmetic.
 */
export function DevelopmentStanding({ standing }: { standing: Standing }) {
  if (standing.kind === "moved") {
    return (
      <div>
        <p className="max-w-[46ch] text-[clamp(1.25rem,2.2vw,1.625rem)] leading-[1.25] font-light tracking-[-0.022em] text-balance">
          {standing.statement}
        </p>
        <p className="text-accent/80 mt-3 text-small tabular-nums">{standing.separation}</p>
        <p className="text-faint mt-2 text-small">{standing.intent}</p>
      </div>
    );
  }

  if (standing.kind === "settled") {
    return (
      <div>
        <p className="label text-faint">{standing.headline}</p>
        <p className="mt-5 max-w-[46ch] text-[clamp(1.25rem,2.2vw,1.625rem)] leading-[1.25] font-light tracking-[-0.022em] text-balance">
          {standing.statement}
        </p>
        <p className="text-muted mt-4 max-w-[58ch] text-small">{standing.body}</p>
      </div>
    );
  }

  if (standing.kind === "waiting") {
    const left = Math.max(standing.needs - standing.have, 0);
    return (
      <div>
        <p className="max-w-[34ch] text-[clamp(1.25rem,2.2vw,1.625rem)] leading-[1.25] font-light tracking-[-0.022em] text-balance">
          {standing.headline}
        </p>

        {/*
         * One mark per review, so the wait is countable and visibly shrinking. The only
         * state on this page with forward motion in it, and the reason it is drawn at all:
         * a sentence that reads identically on every visit teaches a trader that nothing is
         * happening, when in fact something is.
         */}
        <div className="mt-8">
          <DotField
            groups={[
              { key: "done", tone: "held", n: standing.have },
              { key: "left", tone: "wanting", n: left },
            ]}
            columns={standing.columns}
          />
          <p className="text-muted mt-6 text-small tabular-nums">
            {standing.have} of {standing.needs} reviews since you started.
          </p>
        </div>

        <p className="text-faint mt-5 max-w-[58ch] text-small">{standing.body}</p>
        <p className="text-faint mt-2 max-w-[58ch] text-small">{standing.beforeNote}</p>

        <WhatMoves next={standing.next} />
      </div>
    );
  }

  /* no-before, recounting and unmeasured: a statement and its reason, and no figure. */
  return (
    <div>
      <p className="max-w-[34ch] text-[clamp(1.25rem,2.2vw,1.625rem)] leading-[1.25] font-light tracking-[-0.022em] text-balance">
        {standing.headline}
      </p>
      <p className="text-muted mt-5 max-w-[58ch] text-small">{standing.body}</p>

      {standing.kind === "no-before" ? <WhatMoves next={standing.next} /> : null}

      {standing.kind === "unmeasured" ? (
        <p className="text-faint mt-6 max-w-[58ch] text-small">{standing.bridge}</p>
      ) : null}
    </div>
  );
}

/**
 * What the trader does next, and what it moves.
 *
 * ─── Why it is one sentence and a link ─────────────────────────────────────────────
 *
 * A trader who has just committed to something and been shown two honest refusals is not
 * missing instructions — they already know how to trade and how to review. What they are
 * missing is the connection between the thing they just did and the two things they already
 * do, and a connection is named in a sentence, not taught in a checklist.
 *
 * The link is what stops it being a slogan. "Review the trades you take" with nowhere to go
 * is advice; with a way through to them it is the next step.
 */
function WhatMoves({ next }: { next: Next }) {
  return (
    <div className="border-line mt-9 border-t pt-7">
      <p className="text-muted max-w-[62ch] text-small">{next.sentence}</p>
      {next.action ? (
        <div className="mt-5">
          <ButtonLink href={next.action.href} variant="secondary" size="sm">
            {next.action.label}
          </ButtonLink>
        </div>
      ) : null}
    </div>
  );
}
