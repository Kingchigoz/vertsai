import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, ArrowRight } from "lucide-react";

import { getRequestSessionUser } from "@/lib/auth/session";
import { listAccounts } from "@/lib/firestore/accounts";
import { cn } from "@/lib/cn";
import { AppPage } from "@/components/layout/AppPage";
import { CARD } from "@/components/app/development/card-styles";
import { Figure, Track } from "@/components/app/development/FocusParts";
import { FocusRing } from "@/components/app/development/FocusRing";
import { insightRef } from "@/lib/insights/handoff-ref";
import { currentFocusId, focusById, pastFocuses } from "@/lib/development/store";
import { focusView, pastFocusView, pct, shortDate, type PastFocusView } from "@/lib/development/view";
import type { Focus, FocusRule } from "@/lib/development/types";
import { PREVIEW_NAMES, previewFocus, type PreviewState } from "../dev-preview";

export const metadata = { title: "Past focuses" };

/** How many past focuses the list reads at most: summaries only, most recent first. */
const HISTORY_MAX = 40;

/**
 * The trader's past focuses (option C; preview `app/app/zz-dev-review?view=history`), the counted
 * case: each one's skill, goal, period, where it started and where it ended, and whether it was
 * finished or set aside. `?focus=<id>` opens one, read by id under the trader's own path, so another
 * trader's focus can never be opened. A focus set aside before it counted anything is left out, as
 * on Development. Reads only; nothing here calls a model.
 *
 * Not here yet, waiting on the brief's section 8 (Codex): "Beyond trading" and "What helped, in your
 * words".
 */
export default async function HistoryPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await getRequestSessionUser();
  if (!user) redirect("/login");
  const params = await searchParams;
  const accounts = await listAccounts(user.uid);
  /* Development builds only: past focuses built in memory by the real engine, nothing read or written (dev-preview). */
  const preview = process.env.NODE_ENV === "development" && params.preview === "1" ? previewPast() : null;
  const names = { ...Object.fromEntries(accounts.map((a) => [a.id, a.name])), ...(preview ? PREVIEW_NAMES : {}) };
  const opened = typeof params.focus === "string" ? params.focus : null;

  if (opened) {
    const focus = preview ? (preview.find((f) => f.id === opened) ?? null) : await focusById(user.uid, opened).catch(() => null);
    if (focus && (focus.status === "completed" || focus.status === "set-aside")) {
      return (
        <AppPage className="py-6">
          <PastDetail focus={focus} names={names} back={preview ? "/app/development/history?preview=1" : "/app/development/history"} />
        </AppPage>
      );
    }
  }

  const current = preview ? null : await currentFocusId(user.uid).catch(() => null);
  const summaries = preview
    ? preview.map((f) => ({ id: f.id, status: f.status, rule: f.rule, scope: f.scope, sourceTitle: null, activatedAt: f.activatedAt, endedAt: f.endedAt, baselineRate: f.baseline.rate, tracked: f.evaluation?.tracked ?? null }))
    : await pastFocuses(user.uid, current, HISTORY_MAX).catch(() => []);
  const past: PastFocusView[] = summaries
    .filter((p) => p.status === "completed" || (p.tracked?.situations ?? 0) > 0)
    .map((p) => pastFocusView(p, names));

  return (
    <AppPage className="py-6">
      <div className="flex flex-col gap-7">
        <header>
          <Link href="/app/development" className="text-muted hover:text-text focus-visible:outline-accent-ink -ml-1 inline-flex min-h-10 items-center gap-1.5 rounded-md px-1 text-small font-medium transition-colors duration-150 focus-visible:outline-2">
            <ArrowLeft className="size-3.5" strokeWidth={2} aria-hidden="true" />
            Development
          </Link>
          <h1 className="text-text mt-1 text-[2rem] leading-tight font-semibold tracking-[-0.02em]">Your past focuses</h1>
          <p className="text-muted mt-1 text-[0.9375rem]">Everything you&apos;ve worked on, and how it went. Most recent first.</p>
        </header>
        {past.length ? (
          <ol className="flex max-w-6xl flex-col gap-3">
            {past.map((f) => (
              <li key={f.id}>
                <Link
                  href={`/app/development/history?${new URLSearchParams({ focus: f.id, ...(preview ? { preview: "1" } : {}) })}`}
                  className={cn(CARD, "hover:border-line-strong focus-visible:outline-accent-ink group grid w-full items-center gap-x-8 gap-y-4 p-5 text-left focus-visible:outline-2 sm:p-6 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_auto]")}
                >
                  <span className="flex min-w-0 items-center gap-4">
                    <FocusRing value={f.endRate ?? 0} size="sm" />
                    <span className="min-w-0">
                      <span className="text-text block text-[1.125rem] font-semibold">{f.skill}</span>
                      <span className="text-muted block text-small [overflow-wrap:anywhere]">{f.goal}</span>
                      <span className="text-faint mt-0.5 block text-[0.75rem]">{f.period}</span>
                    </span>
                  </span>
                  <span className="min-w-0">
                    <span className="text-text block text-[0.9375rem] tabular-nums">
                      {f.startRate !== null && f.endRate !== null ? (
                        <>
                          {pct(f.startRate)} <span className="text-faint">to</span> <span className="font-semibold">{pct(f.endRate)}</span>
                        </>
                      ) : f.endRate !== null ? (
                        <span className="font-semibold">{pct(f.endRate)}</span>
                      ) : (
                        <span className="text-muted">Nothing counted</span>
                      )}
                    </span>
                    <span className="text-faint mt-0.5 block text-[0.75rem] [overflow-wrap:anywhere]">
                      {f.count}. Counted from your trades. {f.scope}
                    </span>
                  </span>
                  <span className="flex items-center gap-3 md:justify-end">
                    <span className={cn("rounded-full px-2.5 py-1 text-[0.75rem] font-medium", f.status === "Done" ? "bg-accent/12 text-accent-ink" : "bg-surface-raised text-text/80")}>{f.status === "Done" ? "Finished" : f.status}</span>
                    <ArrowRight className="text-muted size-4 transition-transform duration-150 group-hover:translate-x-0.5" strokeWidth={2} aria-hidden="true" />
                  </span>
                </Link>
              </li>
            ))}
          </ol>
        ) : (
          <section className={cn(CARD, "max-w-3xl p-6 sm:p-8")}>
            <h2 className="text-text text-[1.25rem] font-semibold">Nothing here yet</h2>
            <p className="text-muted mt-2 text-[0.9375rem] leading-relaxed">When you finish a focus or set one aside, it stays here with everything Vertsai counted.</p>
            <Link href="/app/development" className="text-muted hover:text-text focus-visible:outline-accent-ink mt-4 inline-flex min-h-10 items-center gap-1.5 rounded-md text-small font-medium focus-visible:outline-2">
              Back to Development
              <ArrowRight className="size-3.5" strokeWidth={2} aria-hidden="true" />
            </Link>
          </section>
        )}
      </div>
    </AppPage>
  );
}

/* Start a focus on the same habit again, with its own number or hour already chosen. */
function againHref(rule: FocusRule): string {
  const query = new URLSearchParams({ focus: rule.family });
  if (rule.family === "session-limit") query.set("limit", String(rule.maxTrades));
  if (rule.family === "time-window") query.set("hour", String(rule.hour));
  return `/app/development/new?${query}`;
}

/* One past focus: what it was, where it started, how it ended, and Vertsai's verdict when it gave one. */
function PastDetail({ focus, names, back }: { focus: Focus; names: Record<string, string>; back: string }) {
  const view = focusView(focus, names, (scopeKey, insightId) => {
    const ref = insightRef(insightId);
    return `/app/insights?${new URLSearchParams({ account: scopeKey === "all" ? "all" : scopeKey.slice("account-".length), ...(ref ? { insight: ref } : {}) })}`;
  });
  const verdict =
    view.progress === "improving"
      ? "A clear change from where you started."
      : view.progress === "steady"
        ? "Close to where you started, so Vertsai didn't call it a change."
        : view.progress === "below-start"
          ? "Lower than where you started."
          : null;
  const status = focus.status === "completed" ? "Finished" : "Set aside";
  return (
    <div className="flex max-w-5xl flex-col gap-6">
      <Link href={back} className="text-muted hover:text-text focus-visible:outline-accent-ink -ml-1 inline-flex min-h-10 w-fit items-center gap-1.5 rounded-md px-1 text-small font-medium transition-colors duration-150 focus-visible:outline-2">
        <ArrowLeft className="size-3.5" strokeWidth={2} aria-hidden="true" />
        Past focuses
      </Link>
      <section className={cn(CARD, "p-7 sm:p-9")}>
        <div className="flex flex-wrap items-center gap-5">
          <FocusRing value={view.ring} />
          <div className="min-w-0">
            <span className={cn("rounded-full px-2.5 py-1 text-[0.75rem] font-medium", status === "Finished" ? "bg-accent/12 text-accent-ink" : "bg-surface-raised text-text/80")}>{status}</span>
            <h1 className="text-text mt-2 text-[clamp(1.75rem,1.3rem+1.4vw,2.5rem)] leading-tight font-semibold tracking-[-0.03em]">{view.skill}</h1>
            <p className="text-faint mt-1 text-small">
              {view.startedOn} to {focus.endedAt ? shortDate(focus.endedAt) : "now"}
            </p>
          </div>
        </div>
        <p className="text-text mt-6 text-[1.125rem] font-medium [overflow-wrap:anywhere]">{view.goal}</p>
        <p className="text-muted mt-1 text-[0.9375rem]">{view.ruleLine}</p>
        <div className="border-line mt-7 flex flex-wrap items-end gap-x-12 gap-y-4 border-t pt-6">
          {view.start ? (
            <>
              <Figure label="Where you started" value={view.start.value} detail={view.start.detail} muted />
              <ArrowRight className="text-faint mb-8 size-5" strokeWidth={1.75} aria-hidden="true" />
            </>
          ) : null}
          <Figure label="By the end" value={view.since?.value ?? "None"} detail={view.since?.detail ?? `No ${view.situation.many} counted`} muted={!view.since} />
        </div>
        <Track view={view} />
        <p className="text-muted mt-5 text-small">
          Counted from your trades.{verdict ? ` ${verdict}` : ""}
        </p>
        <p className="text-faint mt-2 text-[0.75rem] [overflow-wrap:anywhere]">{view.scope.long}</p>
      </section>
      <div className="flex flex-wrap gap-3">
        <Link href={againHref(focus.rule)} className="border-line-strong text-text hover:bg-surface-raised focus-visible:outline-accent-ink inline-flex h-11 items-center gap-2 rounded-xl border px-4 text-small font-medium focus-visible:outline-2">
          Work on {view.skill.toLowerCase()} again
          <ArrowRight className="size-4" strokeWidth={2} aria-hidden="true" />
        </Link>
      </div>
    </div>
  );
}

/* Development builds only: three past focuses, finished and set aside, from the engine's preview states. */
function previewPast(): Focus[] {
  const ended = (state: PreviewState, status: "completed" | "set-aside", endedAt: string): Focus => ({ ...previewFocus(state), id: `preview-${state}`, status, endedAt });
  return [ended("review", "completed", "2026-10-08T20:00:00.000Z"), ended("sessions", "completed", "2026-10-02T20:00:00.000Z"), ended("below", "set-aside", "2026-09-30T20:00:00.000Z")];
}
