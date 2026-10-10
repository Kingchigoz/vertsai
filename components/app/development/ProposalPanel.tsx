"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect, useState } from "react";
import { ArrowRight, ChevronDown, LoaderCircle } from "lucide-react";
import Link from "next/link";

import { startFocusAction, type StartFocusState } from "@/app/app/development/actions";
import { buttonClassName } from "@/components/ui/Button";
import { cn } from "@/lib/cn";
import type { TrackView } from "@/lib/development/view";

import { SituationTrack } from "./SituationTrack";
import { SURFACE_CLASS } from "./surface";

export interface ProposalData {
  title: string;
  behaviour: string;
  definition: string;
  legend: { followed: string; missed: string };
  situationMany: string;
  start: { value: string; detail: string } | null;
  startNote: string;
  track: TrackView;
  steps: string[];
  /** Short ("All accounts (9)", an account's name) and long (every name). */
  scope: { short: string; long: string };
  unjudged: number;
  /** Said when the starting point leaves little room to change. */
  fit: string | null;
}

const INITIAL: StartFocusState = { error: null };

/**
 * What will be recorded, before anything is: the behaviour, where the trader is starting (from
 * their trades, now), what counts, how progress is judged, and which accounts. One confirmation
 * starts it; with a focus already current, the confirmation says plainly that it will be set aside
 * (kept in history), and nothing happens by accident.
 *
 * The form carries references and the proposal's basis only; the server recomputes everything and
 * refuses if it would record something other than what is shown here.
 */
export function ProposalPanel({
  proposal,
  fields,
  basis,
  current,
  alreadyCurrent = false,
}: {
  proposal: ProposalData;
  fields: Record<string, string>;
  basis: string;
  current: { id: string; title: string } | null;
  /** The trader's current focus is exactly this one: nothing to start, only to view. */
  alreadyCurrent?: boolean;
}) {
  const router = useRouter();
  const [state, action, pending] = useActionState(startFocusAction, INITIAL);
  const [replace, setReplace] = useState(false);

  /* The history moved under the proposal: draw it again from the trades as they are now. */
  useEffect(() => {
    if (state.changed) router.refresh();
  }, [state, router]);

  return (
    <section aria-labelledby="proposal-title" className={cn(SURFACE_CLASS, "flex flex-col transition-[opacity,translate] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] motion-safe:starting:translate-y-1 motion-safe:starting:opacity-0")}>
      <div className="px-6 pt-6 pb-5 sm:px-7">
        <h2 id="proposal-title" className="text-text text-[1.5rem] leading-tight font-semibold tracking-[-0.02em]">
          {proposal.title}
        </h2>
        <p className="text-text/80 mt-2 text-[0.9375rem] leading-relaxed">{proposal.behaviour}</p>
      </div>

      {alreadyCurrent ? null : (
      <div className="border-line border-t px-6 py-5 sm:px-7">
        <p className="text-muted text-small font-medium">Where you are starting</p>
        {proposal.track.start.length ? (
          <SituationTrack
            className="mt-3"
            track={proposal.track}
            legend={proposal.legend}
            showSince={false}
            figures={{ start: proposal.start, since: null }}
            label={proposal.start ? `Starting point: ${proposal.start.detail} followed.` : "Too few earlier situations for a starting point."}
          />
        ) : null}
        <p className="text-muted mt-4 text-small leading-relaxed">{proposal.startNote}</p>
        {proposal.fit ? (
          <p className="border-caution/50 text-text/85 mt-4 border-l pl-3 text-small leading-relaxed">{proposal.fit}</p>
        ) : null}
      </div>
      )}

      <div className="border-line border-t px-6 py-4 text-small sm:px-7">
        <p className="flex items-baseline justify-between gap-4">
          <span className="text-faint text-[0.75rem]">Accounts</span>
          <span className="text-text/85 min-w-0 truncate text-right" title={proposal.scope.long}>
            {proposal.scope.short}
          </span>
        </p>
      </div>

      <details className="group border-line border-t">
        <summary className="text-text focus-visible:outline-accent-ink flex cursor-pointer list-none items-center justify-between gap-2 px-6 py-4 text-small font-medium focus-visible:outline-2 focus-visible:-outline-offset-2 sm:px-7 [&::-webkit-details-marker]:hidden">
          What counts, and how progress is judged
          <ChevronDown className="text-muted size-4 transition-transform duration-200 group-open:rotate-180" aria-hidden="true" />
        </summary>
        <div className="flex flex-col gap-4 px-6 pb-5 text-small leading-relaxed transition-opacity duration-200 motion-safe:starting:opacity-0 sm:px-7">
          <p className="text-text/85">{proposal.definition}</p>
          <ol className="text-muted flex list-decimal flex-col gap-1 pl-4 marker:text-[0.75rem] marker:text-[var(--color-faint)]">
            {proposal.steps.map((step) => (
              <li key={step} className="pl-1">
                {step}
              </li>
            ))}
          </ol>
          {proposal.scope.long !== proposal.scope.short ? <p className="text-muted">Accounts: {proposal.scope.long}</p> : null}
          {proposal.unjudged > 0 ? <p className="text-faint text-[0.75rem]">{proposal.unjudged} closed {proposal.unjudged === 1 ? "trade has" : "trades have"} no result yet and {proposal.unjudged === 1 ? "is" : "are"} not counted either way.</p> : null}
        </div>
      </details>

      {alreadyCurrent ? (
        <div className="border-line border-t px-6 py-5 sm:px-7">
          <p className="text-text/85 text-small">You are already working on this. Starting it again would only reset its evidence.</p>
          <Link href="/app/development" className={buttonClassName({ variant: "secondary", size: "md", className: "mt-4 w-full" })}>
            View your focus
            <ArrowRight className="size-4" strokeWidth={2} aria-hidden="true" />
          </Link>
        </div>
      ) : (
      <form action={action} className="border-line border-t px-6 py-5 sm:px-7">
        {Object.entries(fields).map(([name, value]) => (
          <input key={name} type="hidden" name={name} value={value} />
        ))}
        <input type="hidden" name="basis" value={basis} />
        {current ? (
          <>
            <input type="hidden" name="replace" value={replace ? current.id : ""} />
            <label id="replace-label" className="flex cursor-pointer items-start gap-3 text-small leading-relaxed">
              <input
                type="checkbox"
                checked={replace}
                onChange={(e) => setReplace(e.target.checked)}
                className="accent-[var(--color-accent)] mt-1 size-4 shrink-0 cursor-pointer"
              />
              <span className="text-text/85">
                You are working on <span className="text-text font-medium">{current.title}</span>. Set it aside to start this one. It stays in your history.
              </span>
            </label>
          </>
        ) : null}
        <button
          type="submit"
          disabled={pending || (current !== null && !replace)}
          aria-describedby={current ? "replace-label" : undefined}
          className={buttonClassName({ variant: "primary", size: "lg", className: cn("w-full active:scale-[0.98]", current && "mt-4") })}
        >
          {pending ? <LoaderCircle className="size-4 motion-safe:animate-spin" aria-hidden="true" /> : null}
          {pending ? "Starting" : current ? "Set aside and start" : "Start this focus"}
        </button>
        {state.error ? (
          <p role="alert" className="text-error mt-3 text-small">
            {state.error}
          </p>
        ) : (
          <p className="text-faint mt-3 text-center text-[0.75rem]">Your starting point is recorded when you start.</p>
        )}
      </form>
      )}
    </section>
  );
}
