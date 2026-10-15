"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { ArrowLeft, ArrowRight, Check, CornerUpRight, Flag, LoaderCircle, MessageCircle, Play, Sparkles, type LucideIcon } from "lucide-react";

import { changeFocusAction } from "@/app/app/development/actions";
import { StartForm } from "@/components/app/coach/room/StartForm";
import { cn } from "@/lib/cn";
import type { FocusView } from "@/lib/development/view";

import { CARD, CARD_SELECTED } from "./card-styles";
import { Figure, Track } from "./FocusParts";
import { FocusRing } from "./FocusRing";

export type ReviewChoice = "finish" | "keep" | "switch";

/**
 * Review, then finish (option C, King approved 2026-10-13; preview `app/app/zz-dev-review`), the
 * counted case. What the evidence says, then the trader's decision: finish it, keep going (only when
 * Vertsai suggested the review), or work on something else. Vertsai never closes a focus on its own.
 *
 * Each choice is the existing lifecycle action (changeFocusAction: complete, keep-going, set-aside),
 * against the revision this page was drawn from. Finishing then shows the finished focus in place,
 * from the figures already here; switching goes on to Start a focus.
 *
 * Not here yet, waiting on the brief's section 8 (Codex): asking once more whether it connects to
 * anything beyond trading, and the trader's private "What helped?" note.
 */
export function ReviewWorkspace({
  view,
  revision,
  initial,
  next,
}: {
  view: FocusView;
  revision: number;
  initial: ReviewChoice | null;
  /** Insights' first suggestion, offered after finishing. */
  next: { title: string; href: string } | null;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const canKeep = view.review !== null;
  const [choice, setChoice] = useState<ReviewChoice | null>(initial === "keep" && !canKeep ? null : initial);
  const [error, setError] = useState<string | null>(null);
  const [finished, setFinished] = useState(false);

  const decide = () => {
    if (!choice) return;
    setError(null);
    startTransition(async () => {
      const result = await changeFocusAction(view.id, revision, choice === "finish" ? "complete" : choice === "keep" ? "keep-going" : "set-aside");
      if (!result.ok) {
        setError(result.error);
        return;
      }
      if (choice === "finish") setFinished(true);
      else router.push(choice === "switch" ? "/app/development/new" : "/app/development");
    });
  };

  if (finished) return <Finished view={view} next={next} />;

  return (
    <div className="flex flex-col gap-7">
      <Link href="/app/development" className="text-muted hover:text-text focus-visible:outline-accent-ink -mb-3 -ml-1 inline-flex min-h-10 w-fit items-center gap-1.5 rounded-md px-1 text-small font-medium transition-colors duration-150 focus-visible:outline-2">
        <ArrowLeft className="size-3.5" strokeWidth={2} aria-hidden="true" />
        Your focus
      </Link>
      <header className="flex min-w-0 items-center gap-5">
        <FocusRing value={view.ring} />
        <div className="min-w-0">
          <p className="text-accent-ink text-small font-medium">{view.review ? "Time to review" : "Before you decide"}</p>
          <h1 className="text-text mt-1 text-[clamp(2rem,1.4rem+1.8vw,3rem)] leading-none font-semibold tracking-[-0.035em]">{view.skill}</h1>
          <p className="text-muted mt-2 text-[1rem] [overflow-wrap:anywhere]">
            {view.goal}. {view.ruleLine}
          </p>
        </div>
      </header>

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,27rem)]">
        {/* ── what the evidence says ─────────────────────────────── */}
        <section className={cn(CARD, "p-6 sm:p-7")} aria-label="What changed">
          <p className="text-text text-[0.9375rem] font-semibold">What changed</p>
          <div className="mt-5 flex flex-wrap items-end gap-x-12 gap-y-4">
            {view.start ? (
              <>
                <Figure label="Where you started" value={view.start.value} detail={view.start.detail} muted />
                <ArrowRight className="text-faint mb-8 size-5" strokeWidth={1.75} aria-hidden="true" />
              </>
            ) : null}
            <Figure label="Since you started" value={view.since?.value ?? "None yet"} detail={view.since?.detail ?? `No ${view.situation.many} counted yet`} muted={!view.since} />
          </div>
          <Track view={view} />
          <div className="border-line mt-6 border-t pt-5">
            <p className="text-text/85 text-[0.9375rem] leading-relaxed">
              {view.headline} {view.comparison}
            </p>
            {view.review ? <p className="text-muted mt-2 text-small leading-relaxed">{view.review.body}</p> : null}
            <p className="text-faint mt-2 text-[0.75rem]">Counted from your trades.</p>
          </div>
        </section>

        {/* ── the decision is the trader's ─────────────────────────────── */}
        <aside className={cn(CARD, "p-6 xl:sticky xl:top-6")} aria-label="What next">
          <p className="text-text text-[0.9375rem] font-semibold">What would you like to do?</p>
          <p className="text-faint mt-1 text-[0.75rem]">Vertsai never closes a focus on its own.</p>
          <ul className="mt-4 flex flex-col gap-2">
            <Option on={choice === "finish"} onClick={() => setChoice("finish")} icon={Flag} title="Finish it" body={`Mark ${view.skill.toLowerCase()} as done. It stays in your history.`} />
            {canKeep ? <Option on={choice === "keep"} onClick={() => setChoice("keep")} icon={Play} title="Keep going" body="Carry on. Vertsai won't suggest a review again for a while." /> : null}
            <Option on={choice === "switch"} onClick={() => setChoice("switch")} icon={CornerUpRight} title="Work on something else" body="Set this aside and choose a new focus. It stays in your history." />
          </ul>
          <button
            type="button"
            disabled={!choice || pending}
            onClick={decide}
            className="from-accent-light to-accent text-on-accent focus-visible:outline-accent-ink mt-5 inline-flex h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-linear-to-r text-[0.9375rem] font-semibold transition-transform duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45"
          >
            {pending ? <LoaderCircle className="size-4 motion-safe:animate-spin" aria-hidden="true" /> : null}
            {choice === "keep" ? "Keep going" : choice === "switch" ? "Set aside and choose" : `Finish ${view.skill.toLowerCase()}`}
          </button>
          {error ? (
            <p role="alert" className="text-error mt-3 text-small">
              {error}
            </p>
          ) : null}
          {view.coachStamp ? (
            <StartForm subject={{ kind: "development", focusId: view.id, stamp: view.coachStamp }} className="mt-3">
              {({ pending: opening, error: coachError }) => (
                <>
                  <button type="submit" disabled={opening} className="text-muted hover:text-text focus-visible:outline-accent-ink inline-flex min-h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-md text-small focus-visible:outline-2 disabled:cursor-wait">
                    {opening ? <LoaderCircle className="size-4 motion-safe:animate-spin" aria-hidden="true" /> : <MessageCircle className="size-4" strokeWidth={1.75} aria-hidden="true" />}
                    {opening ? "Opening Coach" : "Talk it through with Coach first"}
                  </button>
                  {coachError ? <p className="text-error mt-1 text-center text-small">{coachError}</p> : null}
                </>
              )}
            </StartForm>
          ) : null}
        </aside>
      </div>
    </div>
  );
}

function Option({ on, onClick, icon: Icon, title, body }: { on: boolean; onClick: () => void; icon: LucideIcon; title: string; body: string }) {
  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        aria-pressed={on}
        className={cn("focus-visible:outline-accent-ink flex w-full cursor-pointer items-start gap-3 rounded-xl border p-4 text-left transition-colors duration-150 focus-visible:outline-2", on ? "border-accent/55 bg-accent/[0.06]" : "border-line hover:border-line-strong")}
      >
        <Icon className={cn("mt-0.5 size-4 shrink-0", on ? "text-accent-ink" : "text-muted")} strokeWidth={2} aria-hidden="true" />
        <span className="min-w-0">
          <span className="text-text block text-[0.9375rem] font-semibold">{title}</span>
          <span className="text-muted mt-0.5 block text-small leading-snug">{body}</span>
        </span>
      </button>
    </li>
  );
}

/* Finished: the focus as it ended, then what's next. Drawn from the figures the review already had. */
function Finished({ view, next }: { view: FocusView; next: { title: string; href: string } | null }) {
  return (
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,27rem)]">
      <section className={cn(CARD, "overflow-hidden")} aria-label="Finished">
        <div className="p-7 sm:p-9">
          <span role="status" className="bg-accent/12 text-accent-ink inline-flex items-center gap-2 rounded-full py-1 pr-3 pl-2 text-small font-medium">
            <Check className="size-4" strokeWidth={2.5} aria-hidden="true" />
            Finished
          </span>
          <h1 className="text-text mt-5 text-[clamp(2rem,1.4rem+1.8vw,3rem)] leading-[1.05] font-semibold tracking-[-0.035em]">You finished {view.skill.toLowerCase()}.</h1>
          <p className="text-muted mt-3 max-w-[56ch] text-[1.0625rem] leading-relaxed [overflow-wrap:anywhere]">
            {view.goal}, since {view.startedOn}.{" "}
            {view.start && view.since ? `You went from ${view.start.value} to ${view.since.value} of ${view.situation.many}.` : view.since ? `${view.since.value}: ${view.since.detail}.` : ""}
          </p>
          <Track view={view} />
          <p className="text-faint mt-2 text-[0.75rem]">Counted from your trades.</p>
        </div>
      </section>

      <aside className="flex min-w-0 flex-col gap-3">
        <p className="text-text text-[0.9375rem] font-semibold">What&apos;s next?</p>
        {next ? (
          <Link href={next.href} className={cn(CARD, "hover:border-line-strong focus-visible:outline-accent-ink flex w-full items-center gap-4 p-5 text-left focus-visible:outline-2")}>
            <span className="bg-accent/12 text-accent-ink flex size-10 shrink-0 items-center justify-center rounded-xl">
              <Sparkles className="size-[18px]" strokeWidth={1.75} aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="text-accent-ink block text-[0.75rem] font-medium">Insights noticed</span>
              <span className="text-text block text-[0.9375rem] font-semibold [overflow-wrap:anywhere]">{next.title}</span>
            </span>
            <ArrowRight className="text-muted size-4 shrink-0" strokeWidth={2} aria-hidden="true" />
          </Link>
        ) : null}
        <Link href="/app/development/new" className={cn(next ? CARD : CARD_SELECTED, "hover:border-line-strong focus-visible:outline-accent-ink flex w-full items-center justify-between gap-4 p-5 text-left focus-visible:outline-2")}>
          <span className="text-text text-[0.9375rem] font-semibold">Choose a new focus</span>
          <ArrowRight className="text-muted size-4 shrink-0" strokeWidth={2} aria-hidden="true" />
        </Link>
        <Link href="/app/development/history" className="text-muted hover:text-text focus-visible:outline-accent-ink mt-1 inline-flex min-h-10 w-fit items-center rounded-md text-small focus-visible:outline-2">
          See all your past focuses
        </Link>
      </aside>
    </div>
  );
}
