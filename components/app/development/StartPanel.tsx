"use client";

/*
 * "Check and start" on Start a focus (option C, approved 2026-10-13; preview `app/app/zz-dev-start`):
 * the focus as it will be saved (the skill it builds as the title beside its ring, the goal, the rule,
 * how it is tracked), where the trader starts (from their trades, now), the accounts, and Start.
 *
 * The start itself is exactly the existing one (startFocusAction): the form carries references and
 * the proposal's basis only; the server recomputes everything and refuses anything other than what
 * is shown here. With a focus already current, starting says plainly that it will be set aside.
 */

import { useRouter } from "next/navigation";
import Link from "next/link";
import { useActionState, useEffect, useState } from "react";
import { ArrowRight, Check, LoaderCircle } from "lucide-react";

import { startFocusAction, type StartFocusState } from "@/app/app/development/actions";
import { cn } from "@/lib/cn";
import { CARD } from "./card-styles";
import { FocusRing } from "./FocusRing";

const INITIAL: StartFocusState = { error: null };

export interface StartPanelData {
  skill: string;
  title: string;
  rule: string;
  /** The starting point from the trader's trades, or null when there are too few situations. */
  start: { rate: number; value: string; detail: string; marks: ("followed" | "missed")[] } | null;
  /** Said when there is no starting point, or when the starting point leaves little room. */
  note: string | null;
  fit: string | null;
  scope: { short: string; long: string };
}

export function StartPanel({
  data,
  fields,
  basis,
  current,
  alreadyCurrent = false,
}: {
  data: StartPanelData;
  fields: Record<string, string>;
  basis: string;
  current: { id: string; title: string } | null;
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
    <section aria-labelledby="start-skill" className={cn(CARD, "mt-4 overflow-hidden")}>
      <div className="p-6">
        <div className="flex items-center gap-4">
          <FocusRing value={data.start?.rate ?? 0} size="md" />
          <div className="min-w-0">
            <p id="start-skill" className="text-text text-[1.625rem] leading-tight font-semibold tracking-[-0.02em]">
              {data.skill}
            </p>
            <p className="text-faint mt-0.5 text-small">Your one focus for this period</p>
          </div>
        </div>
        <p className="text-text mt-5 text-[1.0625rem] leading-snug font-medium [overflow-wrap:anywhere]">{data.title}</p>
        <p className="text-muted mt-1 text-[0.9375rem] leading-relaxed [overflow-wrap:anywhere]">{data.rule}</p>
        <span className="mt-4 flex">
          <span className="bg-accent/10 text-accent-ink inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[0.6875rem] font-medium">
            <Check className="size-3" strokeWidth={2.5} aria-hidden="true" />
            Counted by Vertsai
          </span>
        </span>
      </div>

      {alreadyCurrent ? null : (
        <div className="border-line border-t p-6">
          <p className="text-muted text-small font-medium">Where you start</p>
          {data.start ? (
            <>
              <p className="text-text mt-2 text-[2.25rem] leading-none font-semibold tracking-[-0.03em] tabular-nums">{data.start.value}</p>
              <p className="text-faint mt-1.5 text-[0.75rem]">{data.start.detail}. Counted from your trades.</p>
              {data.start.marks.length ? (
                <div className="mt-4 flex h-10 items-end gap-[3px]" role="img" aria-label={`Starting point: ${data.start.detail}`}>
                  {data.start.marks.map((m, i) => (
                    <span key={i} className={cn("flex-1 rounded-[2px]", m === "followed" ? "bg-accent h-full" : "bg-text/25 h-2/5")} />
                  ))}
                </div>
              ) : null}
            </>
          ) : null}
          {data.note ? <p className="text-muted mt-3 text-small leading-relaxed">{data.note}</p> : null}
          {data.fit ? <p className="border-caution/50 text-text/85 mt-4 border-l pl-3 text-small leading-relaxed">{data.fit}</p> : null}
        </div>
      )}

      <div className="border-line flex items-baseline justify-between gap-4 border-t px-6 py-4 text-small">
        <span className="text-faint text-[0.75rem]">Accounts</span>
        <span className="text-text/85 min-w-0 truncate text-right" title={data.scope.long}>
          {data.scope.short}
        </span>
      </div>

      {alreadyCurrent ? (
        <div className="border-line border-t p-6">
          <p className="text-text/85 text-small">You are already working on this. Starting it again would only reset its evidence.</p>
          <Link href="/app/development" className={cn(PRIMARY, "mt-4")}>
            View your focus
            <ArrowRight className="size-4" strokeWidth={2.25} aria-hidden="true" />
          </Link>
        </div>
      ) : (
        <form action={action} className="border-line border-t p-6">
          {Object.entries(fields).map(([name, value]) => (
            <input key={name} type="hidden" name={name} value={value} />
          ))}
          <input type="hidden" name="basis" value={basis} />
          {current ? (
            <>
              <input type="hidden" name="replace" value={replace ? current.id : ""} />
              <label id="replace-label" className="mb-4 flex cursor-pointer items-start gap-3 text-small leading-relaxed">
                <input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} className="mt-1 size-4 shrink-0 cursor-pointer accent-[var(--color-accent)]" />
                <span className="text-text/85">
                  You are working on <span className="text-text font-medium">{current.title}</span>. Set it aside to start this one. It stays in your history.
                </span>
              </label>
            </>
          ) : null}
          <button type="submit" disabled={pending || (current !== null && !replace)} aria-describedby={current ? "replace-label" : undefined} className={cn(PRIMARY, "active:scale-[0.98]")}>
            {pending ? <LoaderCircle className="size-4 motion-safe:animate-spin" aria-hidden="true" /> : null}
            {pending ? "Starting" : current ? "Set aside and start" : "Start this focus"}
            {pending ? null : <ArrowRight className="size-4" strokeWidth={2.25} aria-hidden="true" />}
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

const PRIMARY =
  "from-accent-light to-accent text-on-accent focus-visible:outline-accent-ink inline-flex h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-linear-to-r text-[0.9375rem] font-semibold transition-transform duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-45";
