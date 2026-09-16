"use client";

import { useActionState } from "react";

import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/cn";
import { MAX_DEVELOPMENT_TITLE } from "@/lib/trading/development";
import {
  EMPTY_DEVELOPMENT_FORM_STATE,
  type DevelopmentFormState,
} from "@/lib/trading/development-presentation";

/**
 * Rewording what you are working on.
 *
 * ─── Why the words are the only thing that moves ───────────────────────────────────
 *
 * The measure, the scope, the boundary and the baseline are what the running count is
 * counted against; changing any of them would silently reinterpret an aggregate already
 * accumulated. The words are checked against nothing, so they are free to improve — a trader
 * whose commitment gets sharper after three weeks of living with it should be able to say so
 * without starting again and losing their before.
 *
 * ─── Why it opens rather than sits there ───────────────────────────────────────────
 *
 * This page is somewhere a trader returns to read, not to edit. A textarea permanently
 * beside the heading would make the page feel like a form. A disclosure keeps the heading a
 * heading, and opens with no JavaScript.
 */
export function DevelopmentRename({
  id,
  title,
  revision,
  action,
}: {
  id: string;
  title: string;
  revision: number;
  action: (state: DevelopmentFormState, formData: FormData) => Promise<DevelopmentFormState>;
}) {
  const [state, formAction, pending] = useActionState(action, EMPTY_DEVELOPMENT_FORM_STATE);

  return (
    <details className="group mt-6">
      <summary className="label text-faint hover:text-muted marker:content-none inline-flex cursor-pointer list-none items-center gap-2 transition-colors duration-150">
        <span className="group-open:hidden">Reword this</span>
        <span className="hidden group-open:inline">Keep it as it is</span>
      </summary>

      <form action={formAction} className="mt-5 max-w-[46rem]">
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="revision" value={revision} />

        <label htmlFor="rename-title" className="label text-faint block">
          What are you working on?
        </label>
        <textarea
          id="rename-title"
          name="title"
          rows={2}
          defaultValue={title}
          maxLength={MAX_DEVELOPMENT_TITLE}
          required
          aria-invalid={state.errors.title ? true : undefined}
          className={cn(
            "bg-surface text-text mt-3 w-full resize-none rounded-xl border px-4 py-3.5 text-body transition-colors duration-150 outline-none",
            state.errors.title
              ? "border-error"
              : "border-line hover:border-line-strong focus:border-accent/60",
          )}
        />

        {state.errors.title ? (
          <p role="alert" className="text-error mt-2 text-small">
            {state.errors.title}
          </p>
        ) : null}
        {state.message ? (
          <p role="alert" className="text-error mt-2 text-small">
            {state.message}
          </p>
        ) : null}

        <p className="text-faint mt-4 max-w-[58ch] text-small">
          Only the words change. What Vertsai counts, where it counts it and the day you
          started all stay exactly as they are.
        </p>

        <div className="mt-5">
          <Button type="submit" variant="secondary" size="sm" disabled={pending}>
            {pending ? "Saving…" : "Save"}
          </Button>
        </div>
      </form>
    </details>
  );
}
