"use client";

import { useActionState } from "react";

import { SectionLabel } from "@/components/ui/SectionLabel";
import { cn } from "@/lib/cn";
import { MAX_CLOSING_NOTE } from "@/lib/trading/development";
import {
  EMPTY_DEVELOPMENT_FORM_STATE,
  type DevelopmentFormState,
} from "@/lib/trading/development-presentation";

/**
 * Bringing a Development to an end.
 *
 * ─── Two endings, and neither is a failure ─────────────────────────────────────────
 *
 * Completed is "I worked on this and I am calling it done". Retired is "I am stopping this
 * without calling it done". A trader who stops because the thing stopped mattering has made
 * a trading decision, not failed to finish something, and the wording has to carry that or
 * the second button becomes one nobody presses — which would leave traders stuck under
 * commitments they have outgrown.
 *
 * Two bare buttons did not carry it. They named an action without naming what it meant, so
 * the difference lived only in the verb and a trader had to work out which of two similar
 * sentences applied to them. Each ending now states what it claims, in the panel, before it
 * is pressed — and the panel says what both have in common, which is the thing a trader
 * most wants to know: the slot frees and the next one can begin.
 *
 * ─── Why it is down here and behind a disclosure ───────────────────────────────────
 *
 * Someone returning to check on their work should meet their evidence before they meet a way
 * to end it. Ending is deliberate and infrequent; it does not need to be findable at a
 * glance, only findable.
 *
 * ─── Why there is no second confirmation ───────────────────────────────────────────
 *
 * Opening a disclosure and pressing a button that names exactly what it does is already two
 * deliberate acts. A modal asking "are you sure?" would add friction to something that is
 * not destructive — nothing is deleted, the record is kept — and this product does not
 * pretend that ending a commitment is dangerous. What it does instead is say plainly, in
 * the panel, that this one cannot be reopened.
 */
export function DevelopmentClose({
  id,
  revision,
  action,
}: {
  id: string;
  revision: number;
  action: (state: DevelopmentFormState, formData: FormData) => Promise<DevelopmentFormState>;
}) {
  const [state, formAction, pending] = useActionState(action, EMPTY_DEVELOPMENT_FORM_STATE);

  return (
    <details className="group border-line border-t pt-6">
      <summary className="label text-faint hover:text-muted marker:content-none inline-flex cursor-pointer list-none items-center gap-2 transition-colors duration-150">
        <span className="group-open:hidden">End this Development</span>
        <span className="hidden group-open:inline">Leave it running</span>
      </summary>

      <form action={formAction} className="mt-7 max-w-[46rem]">
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="revision" value={revision} />

        <SectionLabel tone="faint">Either way</SectionLabel>
        <p className="text-muted mt-4 max-w-[58ch] text-small">
          This one stops here and cannot be restarted — though everything about it is kept,
          and you will still see it on this page afterwards. You are then working on nothing
          in particular, so you can begin the next thing whenever you are ready.
        </p>

        <label htmlFor="closingNote" className="label text-faint mt-8 block">
          Anything you want to remember about it
        </label>
        <textarea
          id="closingNote"
          name="closingNote"
          rows={3}
          maxLength={MAX_CLOSING_NOTE}
          placeholder="Optional."
          className="bg-surface border-line text-text placeholder:text-faint hover:border-line-strong focus:border-accent/60 mt-3 w-full resize-none rounded-xl border px-4 py-3.5 text-small transition-colors duration-150 outline-none"
        />

        {state.message ? (
          <p role="alert" className="text-error mt-3 text-small">
            {state.message}
          </p>
        ) : null}

        {/*
         * Two submits on one form, each naming its own ending and what that ending claims.
         * A radio group followed by a generic "Confirm" would put the decision one step away
         * from the act that performs it — here the thing a trader presses is the sentence
         * they mean, and the line beneath it is what they are saying by pressing it.
         */}
        <div className="border-line mt-8 grid overflow-hidden rounded-xl border sm:grid-cols-2">
          <Ending
            value="completed"
            label="Complete it"
            meaning="You worked on it, and you are calling it done."
            pending={pending}
          />
          <Ending
            value="retired"
            label="Retire it"
            meaning="You are stopping it without calling it done. That is a decision, not a failure."
            pending={pending}
            second
          />
        </div>
      </form>
    </details>
  );
}

/**
 * One way a Development can end, with what it claims written underneath it.
 *
 * The whole button is the control, so the meaning is inside the hit area rather than beside
 * it — a trader reading the line is already pointing at the thing that acts on it.
 */
function Ending({
  value,
  label,
  meaning,
  pending,
  second = false,
}: {
  value: "completed" | "retired";
  label: string;
  meaning: string;
  pending: boolean;
  second?: boolean;
}) {
  return (
    <button
      type="submit"
      name="ending"
      value={value}
      disabled={pending}
      className={cn(
        "hover:bg-surface focus-visible:ring-accent/50 flex flex-col items-start p-5 text-left transition-colors duration-150 outline-none focus-visible:ring-2 focus-visible:-ring-offset-1 disabled:opacity-50 sm:p-6",
        second ? "border-line border-t sm:border-t-0 sm:border-l" : null,
      )}
    >
      <span className="text-text text-body">{label}</span>
      <span className="text-faint mt-1.5 max-w-[34ch] text-small">{meaning}</span>
    </button>
  );
}
