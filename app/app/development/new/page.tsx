import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ArrowLeft, ArrowRight, ArrowUpRight, Sparkles } from "lucide-react";

import { getSessionUser } from "@/lib/auth/session";
import { listAccounts } from "@/lib/firestore/accounts";
import { getThemePreference } from "@/lib/firestore/preferences";
import { THEME_COOKIE, readTheme, resolveTheme } from "@/lib/theme";
import { cn } from "@/lib/cn";
import { AppPage } from "@/components/layout/AppPage";
import { buttonClassName } from "@/components/ui/Button";
import { WorkspaceBackdrop } from "@/components/app/WorkspaceMountain";
import { ProposalPanel } from "@/components/app/development/ProposalPanel";
import { SURFACE_CLASS } from "@/components/app/development/surface";
import { RESET_MINUTES, SESSION_LIMITS } from "@/lib/development/directive";
import { insightProposalInput, insightSuggestions } from "@/lib/development/insight-source";
import { manualInput, sameInsightFocus, sameRuleFocus } from "@/lib/development/scope";
import { currentFocus, proposalsFor } from "@/lib/development/store";
import { insightIdFromRef } from "@/lib/insights/handoff-ref";
import { measurementSteps, pct, proposalFit, ruleCopy, scopeLabel, shortDate, trackView } from "@/lib/development/view";
import { proposalBasis } from "@/lib/development/version";
import type { FocusRule } from "@/lib/development/types";

export const metadata = { title: "Start a focus" };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? (v[0] ?? "") : (v ?? "")).slice(0, 256);

/**
 * Starting a focus: choose, read what will be recorded, confirm.
 *
 * Two ways in. From an Insight (`?scope=&insight=`, references only), Development reads the stored
 * Insight itself and proposes the one focus it can follow from it. By hand (`?focus=&limit=&account=`),
 * the trader chooses one of the behaviours Development can measure and the accounts it follows.
 * Either way the proposal shows exactly what will be recorded (the behaviour, what counts, the
 * starting point computed from their trades now, how progress is judged) and nothing is written
 * until they confirm (app/app/development/actions). Reading this page costs one read of the
 * chosen accounts' latest trades; it never calls a model.
 */
export default async function StartFocusPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  const accounts = await listAccounts(user.uid);
  if (accounts.length === 0) redirect("/app/development");

  const cookieTheme = (await cookies()).get(THEME_COOKIE)?.value;
  const theme = resolveTheme(cookieTheme, readTheme(cookieTheme) ? null : await getThemePreference(user.uid));
  const params = await searchParams;
  const names = Object.fromEntries(accounts.map((a) => [a.id, a.name]));
  const current = await currentFocus(user.uid);

  const fromInsight = one(params.insight) !== "";
  let body: React.ReactNode;

  if (fromInsight) {
    const scopeKey = one(params.scope);
    const ref = one(params.insight);
    const input = await insightProposalInput(user.uid, scopeKey, ref, accounts);
    if (!input) {
      body = <Unavailable />;
    } else {
      /* Already working on exactly this: the action becomes "view", never a duplicate. */
      if (sameInsightFocus(current, input.source.key, input.scope)) redirect("/app/development");
      const [proposal] = await proposalsFor(user.uid, input.scope, [input], accounts);
      const account = scopeKey === "all" ? "all" : scopeKey.slice("account-".length);
      const insightId = insightIdFromRef(ref);
      body = (
        <Layout
          left={
            <section className={cn(SURFACE_CLASS, "p-6 sm:p-8")}>
              <h2 className="text-text max-w-[26ch] text-[1.75rem] leading-[1.12] font-semibold tracking-[-0.025em] text-balance">{input.source.title}</h2>
              <p className="text-faint mt-2 inline-flex items-center gap-2 text-[0.75rem]">
                <Sparkles className="text-accent-ink size-3.5" strokeWidth={1.75} aria-hidden="true" />
                Noticed by Insights on {shortDate(input.source.generatedAt)}
              </p>
              <p className="text-text/80 mt-4 max-w-[60ch] text-[0.9375rem] leading-relaxed">{input.source.observation}</p>
              <p className="text-muted mt-6 max-w-[60ch] text-[0.9375rem] leading-relaxed">
                Insights found where your results differ. Development turns that into one behaviour you can work on, and follows whether it changes:{" "}
                <span className="text-text font-medium">{ruleCopy(input.rule).title.toLowerCase()}</span>.
              </p>
              {insightId ? (
                <Link href={`/app/insights?${new URLSearchParams({ account, insight: ref }).toString()}`} className="text-muted hover:text-text focus-visible:outline-accent-ink mt-5 inline-flex min-h-10 items-center gap-1.5 rounded-md text-small font-medium transition-colors duration-150 focus-visible:outline-2">
                  See the evidence in Insights
                  <ArrowUpRight className="size-3.5" strokeWidth={2} aria-hidden="true" />
                </Link>
              ) : null}
            </section>
          }
          right={
            <ProposalPanel
              proposal={panelData(proposal!, names)}
              fields={{ source: "insight", scope: scopeKey, ref }}
              basis={proposalBasis(proposal!)}
              current={current ? { id: current.id, title: ruleCopy(current.rule).title } : null}
            />
          }
        />
      );
    }
  } else {
    const family = one(params.focus) === "session-limit" ? "session-limit" : "post-loss-reset";
    const limit = (SESSION_LIMITS as readonly number[]).includes(Number(one(params.limit))) ? one(params.limit) : "3";
    const requested = one(params.account);
    const account = requested === "all" || accounts.some((a) => a.id === requested) ? requested : accounts.length > 1 ? "all" : accounts[0]!.id;
    const input = manualInput(family, limit, account, accounts)!;
    const options: FocusRule[] = [{ family: "post-loss-reset", minutes: RESET_MINUTES }, ...SESSION_LIMITS.map((n) => ({ family: "session-limit" as const, maxTrades: n }))];
    const proposals = await proposalsFor(user.uid, input.scope, options.map((rule) => ({ rule, scope: input.scope, source: { kind: "manual" as const } })), accounts);
    const chosen = proposals.find((p) => JSON.stringify(p.rule) === JSON.stringify(input.rule))!;
    const alreadyCurrent = sameRuleFocus(current, input.rule, input.scope);
    const isCurrent = (rule: FocusRule) => sameRuleFocus(current, rule, input.scope);
    const href = (next: { focus?: string; limit?: string; account?: string }) => `/app/development/new?${new URLSearchParams({ focus: next.focus ?? family, limit: next.limit ?? limit, account: next.account ?? account }).toString()}`;
    const startOf = (rule: FocusRule) => {
      if (isCurrent(rule)) return "Your current focus";
      const b = proposals.find((p) => JSON.stringify(p.rule) === JSON.stringify(rule))!.baseline;
      return b.status === "set" ? `${pct(b.rate)} now` : "No starting point yet";
    };
    /* An Insight that would start the behaviour already chosen here is the same path twice: left out. */
    const suggestions = (await insightSuggestions(user.uid, accounts).catch(() => [])).filter((s) => JSON.stringify(s.rule) !== JSON.stringify(input.rule));

    const suggestionsList = suggestions.length ? (
              <section aria-labelledby="from-insights">
                <h2 id="from-insights" className="text-text text-[0.9375rem] font-semibold">
                  Or start from what Insights noticed
                </h2>
                <ul className="mt-2 flex flex-col">
                  {suggestions.map((s) => (
                    <li key={s.href}>
                      <Link href={s.href} className="group/s hover:bg-surface-raised/60 focus-visible:outline-accent-ink -mx-3 flex min-h-12 items-center gap-3 rounded-xl px-3 py-2.5 transition-colors duration-150 focus-visible:outline-2">
                        <Sparkles className="text-accent-ink size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                        <span className="min-w-0 flex-1">
                          <span className="text-text block text-small font-medium">{s.title}</span>
                          <span className="text-faint block text-[0.75rem]">Work on it as: {s.focus}</span>
                        </span>
                        <ArrowRight className="text-muted size-4 shrink-0 transition-transform duration-150 group-hover/s:translate-x-0.5" strokeWidth={2} aria-hidden="true" />
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
    ) : null;

    body = (
      <Layout
        left={
          <div className="flex flex-col gap-6">
            <section aria-labelledby="choose-behaviour" className={cn(SURFACE_CLASS, "p-2")}>
              <h2 id="choose-behaviour" className="text-text px-4 pt-4 pb-2 text-[0.9375rem] font-semibold sm:px-6">
                What do you want to work on?
              </h2>
              <ul className="flex flex-col">
                <li>
                  <Choice
                    href={href({ focus: "post-loss-reset" })}
                    selected={family === "post-loss-reset"}
                    title={ruleCopy(options[0]!).title}
                    body={ruleCopy(options[0]!).behaviour}
                    meta={startOf(options[0]!)}
                  />
                </li>
                <li>
                  <Choice
                    href={href({ focus: "session-limit" })}
                    selected={family === "session-limit"}
                    title="Keep sessions short"
                    body="End each session by a trade count you choose."
                    meta={family === "session-limit" ? startOf(input.rule) : "Choose a limit"}
                  >
                    {family === "session-limit" ? (
                      <div className="mt-4 flex flex-wrap items-center gap-2" role="group" aria-label="Trades per session">
                        {SESSION_LIMITS.map((n) => (
                          <Link
                            key={n}
                            href={href({ limit: String(n) })}
                            scroll={false}
                            aria-current={String(n) === limit ? "true" : undefined}
                            className={cn(
                              "focus-visible:outline-accent-ink inline-flex h-10 min-w-12 items-center justify-center rounded-full border px-4 text-small font-medium tabular-nums transition-colors duration-150 focus-visible:outline-2",
                              String(n) === limit ? "border-accent/50 bg-accent/10 text-accent-ink" : "border-line-strong text-muted hover:text-text hover:bg-surface-raised",
                            )}
                          >
                            {n}
                            <span className="sr-only"> trades</span>
                          </Link>
                        ))}
                        <span className="text-faint ml-1 text-[0.75rem]">trades a session</span>
                      </div>
                    ) : null}
                  </Choice>
                </li>
              </ul>
            </section>

            {accounts.length > 1 ? (
              <section aria-labelledby="choose-accounts">
                <h2 id="choose-accounts" className="text-text text-[0.9375rem] font-semibold">
                  Which accounts?
                </h2>
                <p className="text-muted mt-1 text-small">A focus follows the accounts you choose now. Behaviour is counted across them; money never is.</p>
                <div className="-mx-6 mt-3 flex gap-2 overflow-x-auto px-6 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0">
                  {[{ id: "all", name: `All accounts (${Math.min(accounts.length, 20)})` }, ...accounts.map((a) => ({ id: a.id, name: a.name }))].map((a) => (
                    <Link
                      key={a.id}
                      href={href({ account: a.id })}
                      scroll={false}
                      aria-current={a.id === account ? "true" : undefined}
                      className={cn(
                        "focus-visible:outline-accent-ink inline-flex h-11 max-w-[16rem] shrink-0 items-center rounded-full border px-4 text-small font-medium whitespace-nowrap transition-colors duration-150 focus-visible:outline-2 sm:h-10",
                        a.id === account ? "border-accent/50 bg-accent/10 text-accent-ink" : "border-line-strong text-muted hover:text-text hover:bg-surface-raised",
                      )}
                    >
                      <span className="truncate">{a.name}</span>
                    </Link>
                  ))}
                </div>
              </section>
            ) : null}

          </div>
        }
        right={
          <ProposalPanel
            key={`${family}-${limit}-${account}`}
            proposal={panelData(chosen, names)}
            fields={{ source: "manual", family, limit, account }}
            basis={proposalBasis(chosen)}
            current={current ? { id: current.id, title: ruleCopy(current.rule).title } : null}
            alreadyCurrent={alreadyCurrent}
          />
        }
        below={suggestionsList}
      />
    );
  }

  return (
    <WorkspaceBackdrop theme={theme}>
      <AppPage className="py-6">
        <div className="flex flex-col gap-6">
          <header>
            <Link href="/app/development" className="text-muted hover:text-text focus-visible:outline-accent-ink -ml-1 inline-flex min-h-10 items-center gap-1.5 rounded-md px-1 text-small font-medium transition-colors duration-150 focus-visible:outline-2">
              <ArrowLeft className="size-3.5" strokeWidth={2} aria-hidden="true" />
              Development
            </Link>
            <h1 className="text-text mt-1 text-[2rem] leading-tight font-semibold tracking-[-0.02em]">Start a focus</h1>
            <p className="text-muted mt-1 text-[0.9375rem]">One behaviour at a time. Nothing is recorded until you confirm.</p>
          </header>
          {body}
        </div>
      </AppPage>
    </WorkspaceBackdrop>
  );
}

function panelData(proposal: Awaited<ReturnType<typeof proposalsFor>>[number], names: Record<string, string>) {
  const copy = ruleCopy(proposal.rule);
  const b = proposal.baseline;
  return {
    title: copy.title,
    behaviour: copy.behaviour,
    definition: copy.definition,
    legend: { followed: copy.followed, missed: copy.missed },
    situationMany: copy.situation.many,
    start: b.status === "set" ? { value: pct(b.rate), detail: `${b.followed} of ${b.situations} ${copy.situation.many}${b.from && b.to ? `, ${shortDate(b.from)} to ${shortDate(b.to)}` : ""}` } : null,
    startNote: b.status === "set" ? `Your latest ${b.situations} ${copy.situation.many}. Recorded when you start, and not moved after.` : b.situations === 0 ? `Vertsai found no earlier ${copy.situation.many} in these accounts, so there is no starting point. It will show how often you follow it, but not whether it changed.` : `Only ${b.situations} earlier ${b.situations === 1 ? copy.situation.one : copy.situation.many}, fewer than a starting point needs. Vertsai will show how often you follow it, but not whether it changed.`,
    track: trackView({ baseline: b, activatedAt: new Date().toISOString() }, null),
    steps: measurementSteps(proposal.rule, b),
    scope: scopeLabel(proposal.scope, names),
    unjudged: proposal.unjudged,
    fit: proposalFit(proposal.rule, b, proposal.source.kind === "insight"),
  };
}

/**
 * The choices beside the proposal. On a phone the proposal (with its Start) follows the choices
 * directly and anything secondary (`below`) comes after it, so starting is never three screens away.
 */
function Layout({ left, right, below }: { left: React.ReactNode; right: React.ReactNode; below?: React.ReactNode }) {
  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,30rem)] 2xl:grid-cols-[minmax(0,52rem)_minmax(0,34rem)]">
      <div className="min-w-0 lg:col-start-1 lg:row-start-1">{left}</div>
      <div className="min-w-0 lg:sticky lg:top-6 lg:col-start-2 lg:row-span-2 lg:row-start-1">{right}</div>
      {below ? <div className="min-w-0 lg:col-start-1 lg:row-start-2">{below}</div> : null}
    </div>
  );
}

function Choice({ href, selected, title, body, meta, children }: { href: string; selected: boolean; title: string; body: string; meta: string; children?: React.ReactNode }) {
  return (
    <div className={cn("relative rounded-xl transition-colors duration-150", selected ? "bg-selected" : "hover:bg-surface-raised/55")}>
      <span aria-hidden="true" className={cn("bg-accent absolute top-4 bottom-4 left-0 w-0.5 rounded-full transition-opacity duration-150", selected ? "opacity-100" : "opacity-0")} />
      <Link href={href} scroll={false} aria-current={selected ? "true" : undefined} className="focus-visible:outline-accent-ink flex items-start gap-4 rounded-xl px-4 py-4 focus-visible:outline-2 focus-visible:-outline-offset-2 sm:px-6">
        {selected ? <span className="sr-only">Selected: </span> : null}
        <span aria-hidden="true" className={cn("mt-1 grid size-4 shrink-0 place-items-center rounded-full border", selected ? "border-accent" : "border-line-strong")}>
          <span className={cn("bg-accent size-2 rounded-full transition-transform duration-150", selected ? "scale-100" : "scale-0")} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="text-text block text-[1rem] font-semibold">{title}</span>
          <span className="text-muted mt-1 block text-small leading-relaxed">{body}</span>
        </span>
        <span className={cn("shrink-0 pt-0.5 text-[0.75rem] tabular-nums", selected ? "text-text/85" : "text-faint")}>{meta}</span>
      </Link>
      {children ? <div className="px-4 pb-4 pl-12 sm:px-6 sm:pl-14">{children}</div> : null}
    </div>
  );
}

function Unavailable() {
  return (
    <section className={cn(SURFACE_CLASS, "p-6 sm:p-8")}>
      <h2 className="text-text text-[1.5rem] leading-snug font-semibold tracking-[-0.015em]">This Insight can&rsquo;t become a focus</h2>
      <p className="text-muted mt-3 max-w-[60ch] text-[0.9375rem] leading-relaxed">
        It is no longer among your latest Insights, or it is not a behaviour Development can follow from your trades. You can still choose a focus yourself.
      </p>
      <div className="mt-6 flex flex-wrap gap-3">
        <Link href="/app/development/new" className={buttonClassName({ variant: "primary", size: "md" })}>
          Choose a focus
        </Link>
        <Link href="/app/insights" className={buttonClassName({ variant: "secondary", size: "md" })}>
          Back to Insights
        </Link>
      </div>
    </section>
  );
}
