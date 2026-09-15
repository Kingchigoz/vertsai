import { Check, Minus, X } from "lucide-react";

import { DotField, DotKey } from "@/components/app/InsightsMarks";
import { cn } from "@/lib/cn";
import type { Gate, GateState, Population, Question } from "@/lib/trading/insight-presentation";

/**
 * One question Vertsai puts to a record, answered whole or refused whole.
 *
 * ─── The question stands whether or not it is answered ─────────────────────────────
 *
 * Phase 4A refuses far more often than it answers, so a chapter assembled only out of
 * findings is blank for months and then abruptly is not — which teaches a trader that Vertsai
 * has nothing to say rather than that it is not yet willing to say it. Both questions are
 * here from the first day, in the same places, carrying the same words.
 *
 * ─── A refused comparison surrenders every outcome figure ──────────────────────────
 *
 * Not greyed out, not behind a disclosure, not smaller — absent. The union it is handed makes
 * this structural rather than careful: a refusal carries no population, no money and no
 * separation, so there is nothing here to render even by mistake.
 *
 * ─── Compact on purpose ────────────────────────────────────────────────────────────
 *
 * Two findings should be readable in one screen, side by side, with the navigation above
 * them still in view. A discovery set at hero size and given a full measure turns the one
 * thing Vertsai has to say into a slide, and a reader who has to scroll between two findings
 * cannot hold them together. The hierarchy here is carried by weight and order, not by size:
 * the discovery is still the largest thing in the card, and the card is small.
 *
 * ─── Discovery, then evidence, then methodology ────────────────────────────────────
 *
 * Three layers, in that order, and the order is the whole design. First what Vertsai found,
 * in the plainest words its evidence supports. Then the same fact as counts, with one mark
 * per trade, so the claim can be checked without leaving the sentence. Then — behind a fold —
 * how far apart the sides came out, what the finding rests on, and the five tests it had to
 * pass.
 *
 * Reading a populated account back is what settled this. Leading with "You won 85 of 133
 * decided trades where you followed your plan, and 19 of 68 where you did not" is
 * unimpeachable and reads as a report; a trader has to do the discovering themselves. And
 * "36 points apart in win rate, against a floor of 10" beside the claim is the most
 * reassuring line on the screen to somebody who already trusts the engine and the most
 * alienating to somebody meeting it. Methodology stays auditable, one deliberate step away,
 * and opens with no JavaScript at all.
 */
export function InsightsFinding({ question }: { question: Question }) {
  const found = question.state === "found";
  const headingId = `finding-${question.id}`;

  return (
    <article
      aria-labelledby={headingId}
      className={cn(
        "relative overflow-hidden rounded-2xl border p-6 sm:p-8",
        found ? "bg-hero-ground border-accent/20" : "bg-surface border-line",
      )}
    >
      {/* The product's own signal for the region that leads a screen. */}
      {found ? (
        <span
          aria-hidden="true"
          className="from-accent/70 to-line absolute inset-x-0 top-0 h-px bg-linear-to-r"
        />
      ) : null}

      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
        <h3
          id={headingId}
          className="min-w-0 text-[1.0625rem] leading-snug font-medium tracking-[-0.01em]"
        >
          {question.question}
        </h3>
        <span className={cn("label shrink-0", found ? "text-accent" : "text-faint")}>
          {found ? question.tierLabel : "Not yet"}
        </span>
      </div>

      <p className="text-faint mt-2 max-w-[56ch] text-small">{question.about}</p>

      {question.state === "found" ? (
        <>
          <p className="mt-7 max-w-[44ch] text-[clamp(1.25rem,2.2vw,1.625rem)] leading-[1.25] font-light tracking-[-0.022em] text-balance">
            {question.statement}
          </p>
          <p className="text-accent/80 mt-3 text-small tabular-nums">{question.separation}</p>

          <dl className="mt-11 flex flex-wrap gap-x-16 gap-y-10">
            {question.populations.map((side) => (
              <Side key={side.label} side={side} columns={question.columns} />
            ))}
          </dl>

          {/*
           * One mark per trade is countable at nine and not at a hundred and thirty-five, so
           * the encoding is named rather than left to be inferred from the figures beside it.
           */}
          <DotKey
            level={question.populations.some((side) => side.level > 0)}
            className="border-line mt-9 border-t pt-5"
          />

          <p className="text-faint mt-6 max-w-[64ch] text-small">{question.basis}</p>
        </>
      ) : (
        <>
          <p
            className={cn(
              "mt-6 max-w-[56ch] text-body",
              question.tone === "fault" ? "text-text" : "text-muted",
            )}
          >
            {question.reason}
          </p>

          {question.progress ? (
            <div className="mt-8">
              <DotField groups={question.progress.dots} columns={question.progress.columns} />
              <p className="text-faint mt-5 text-small tabular-nums">
                {question.progress.have} of {question.progress.needs} reviews toward the first
                comparison.
              </p>
            </div>
          ) : null}
        </>
      )}

      {question.gates.length > 0 ? <Working gates={question.gates} found={found} /> : null}
    </article>
  );
}

/**
 * One side of a comparison: the field, then every figure it stands for.
 *
 * P&L follows the product's own convention and nothing more — a gain takes the accent, a loss
 * takes ordinary ink rather than a red this product does not use. The convention is about the
 * sign of a number, never about whether the behaviour beside it was good.
 */
function Side({ side, columns }: { side: Population; columns: number }) {
  return (
    /* One div per side and no deeper, so this stays a conforming definition list. */
    <div className="min-w-0">
      <DotField groups={side.dots} columns={columns} />

      <dt className="text-muted mt-6 text-small">{side.label}</dt>
      <dd className="mt-2 text-body tabular-nums">
        {side.reading}
        <span className="sr-only"> of {side.n} trades.</span>
      </dd>
      <dd className={cn("mt-1 text-small tabular-nums", side.gained ? "text-accent" : "text-faint")}>
        {side.money}
      </dd>
    </div>
  );
}

/* ───────────────────────────────────────────────────────────────── the working ───── */

const STATE: Record<GateState, { ink: string; icon: typeof Check; said: string }> = {
  met: { ink: "text-accent", icon: Check, said: "cleared" },
  blocking: { ink: "text-text", icon: X, said: "holding this back" },
  unmet: { ink: "text-muted", icon: X, said: "not cleared" },
  withheld: {
    ink: "text-faint",
    icon: Minus,
    said: "not reported for a comparison Vertsai threw out",
  },
};

function Working({ gates, found }: { gates: readonly Gate[]; found: boolean }) {
  return (
    <details className="group border-line mt-8 border-t pt-5">
      <summary className="text-muted hover:text-text marker:content-[''] flex cursor-pointer list-none items-center gap-2.5 text-small transition-colors duration-150">
        <span
          aria-hidden="true"
          className="border-line-strong text-faint flex size-4 items-center justify-center rounded border text-[0.625rem] leading-none group-open:hidden"
        >
          +
        </span>
        <span
          aria-hidden="true"
          className="border-line-strong text-faint hidden size-4 items-center justify-center rounded border text-[0.625rem] leading-none group-open:flex"
        >
          −
        </span>
        {found ? "What this had to clear" : "Where this stands"}
      </summary>

      <Gates gates={gates} />
    </details>
  );
}

function Gates({ gates }: { gates: readonly Gate[] }) {
  return (
    <dl className="divide-line mt-4 divide-y">
        {gates.map((gate) => {
          const look = STATE[gate.state];
          const Icon = look.icon;

          return (
            <div
              key={gate.id}
              className="grid grid-cols-[1rem_minmax(0,1fr)_auto] items-baseline gap-x-3 gap-y-1 py-3"
            >
              <Icon
                className={cn("size-3.5 shrink-0 translate-y-0.5", look.ink)}
                strokeWidth={2.5}
                aria-hidden="true"
              />
              <dt className="min-w-0 text-small">
                <span className={gate.state === "blocking" ? "text-text" : "text-muted"}>
                  {gate.label}
                </span>
                <span className="sr-only">: {look.said}. </span>
                <span className="text-faint mt-0.5 block text-[0.75rem] leading-snug">
                  {gate.threshold}
                </span>
              </dt>
              <dd className={cn("shrink-0 text-small tabular-nums", look.ink)}>
                {gate.reads ?? "not reported"}
              </dd>
            </div>
          );
        })}
    </dl>
  );
}
