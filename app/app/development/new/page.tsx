import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, Check, PenLine, Sparkles } from "lucide-react";

import { getRequestSessionUser } from "@/lib/auth/session";
import { listAccounts } from "@/lib/firestore/accounts";
import { cn } from "@/lib/cn";
import { AppPage } from "@/components/layout/AppPage";
import { buttonClassName } from "@/components/ui/Button";
import { StartPanel, type StartPanelData } from "@/components/app/development/StartPanel";
import { CARD, CARD_SELECTED } from "@/components/app/development/card-styles";
import { MANUAL_HOURS, RESET_MINUTES, SESSION_LIMITS } from "@/lib/development/directive";
import { insightProposalInput, insightSuggestions, type InsightSuggestion } from "@/lib/development/insight-source";
import { manualInput, sameInsightFocus, sameRuleFocus } from "@/lib/development/scope";
import { currentFocus, proposalsFor } from "@/lib/development/store";
import { goalName, pct, proposalFit, ruleCopy, ruleSentence, scopeLabel, suggestedSkill, trackView } from "@/lib/development/view";
import { proposalBasis } from "@/lib/development/version";
import type { FocusRule } from "@/lib/development/types";

export const metadata = { title: "Start a focus" };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? (v[0] ?? "") : (v ?? "")).slice(0, 256);
const hh = (h: number) => `${String(h).padStart(2, "0")}:00`;

/* The three habits Vertsai counts from the trades, in the approved design's order. */
const COUNTED: { family: FocusRule["family"]; rule: (n: { limit: number; hour: number }) => FocusRule }[] = [
  { family: "session-limit", rule: ({ limit }) => ({ family: "session-limit", maxTrades: limit }) },
  { family: "post-loss-reset", rule: () => ({ family: "post-loss-reset", minutes: RESET_MINUTES }) },
  { family: "time-window", rule: ({ hour }) => ({ family: "time-window", hour }) },
];
/* The check-in habits the design lists. They need check-ins, which come with the brief's section 8. */
const CHECK_IN = [
  { problem: "Not following my plan", rule: "I only take trades that match my plan." },
  { problem: "Moving my stop", rule: "I leave my stop where I set it." },
  { problem: "Sizing up after a win or a loss", rule: "I keep my size the same, whatever the last trade did." },
];

/**
 * Start a focus, option C (King approved 2026-10-13; preview `app/app/zz-dev-start`), the counted
 * habits only for now (King, 2026-10-14: "start building the counted parts now").
 *
 * One page, in the design's steps: what you are working on (Insights' recommendation, then the
 * common goals), what doing it looks like (the rule, with its number or hour), what it builds, which
 * accounts, then the focus as it will be saved with where the trader starts. Every choice is a link,
 * so the page stays server-rendered and Back works; the starting point is computed from the trades
 * now, and nothing is written until the trader confirms (app/app/development/actions). It never
 * calls a model.
 *
 * Not yet here, waiting on the brief's section 8 (Codex): the check-in goals (shown, marked as coming),
 * writing a goal in your own words, choosing another skill, and the "does this resonate?" question.
 */
export default async function StartFocusPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await getRequestSessionUser();
  if (!user) redirect("/login");
  const accounts = await listAccounts(user.uid);
  if (accounts.length === 0) redirect("/app/development");

  const params = await searchParams;
  const names = Object.fromEntries(accounts.map((a) => [a.id, a.name]));
  const [current, suggestions] = await Promise.all([currentFocus(user.uid), insightSuggestions(user.uid, accounts).catch(() => [] as InsightSuggestion[])]);
  const currentRef = current ? { id: current.id, title: ruleCopy(current.rule).title } : null;
  const recommended = suggestions[0] ?? null;
  /* King: the hour is chosen by hand, with Insights' suggested hour first when there is one. */
  const suggestedHour = suggestions.find((s) => s.rule.family === "time-window")?.rule;
  const insightHour = suggestedHour?.family === "time-window" ? suggestedHour.hour : null;

  const fromInsight = one(params.insight) !== "";
  if (fromInsight) {
    const scopeKey = one(params.scope);
    const ref = one(params.insight);
    const input = await insightProposalInput(user.uid, scopeKey, ref, accounts);
    if (!input) return <Frame>{<Unavailable />}</Frame>;
    /* Already working on exactly this: nothing to start, only to view. */
    if (sameInsightFocus(current, input.source.key, input.scope)) redirect("/app/development");
    const [proposal] = await proposalsFor(user.uid, input.scope, [input], accounts);
    return (
      <Frame>
        <Steps
          recommended={{ title: input.source.title, detail: input.source.observation, focus: goalName(input.rule).toLowerCase(), href: null, selected: true }}
          counted={COUNTED.map((c) => ({ family: c.family, href: hrefFor({ focus: c.family }), selected: false, rule: c.rule({ limit: 4, hour: insightHour ?? 13 }) }))}
          rule={input.rule}
          picker={null}
          accounts={{ fixed: scopeLabel(input.scope, names).long }}
        />
        <Aside>
          <StartPanel data={panel(proposal!, names)} fields={{ source: "insight", scope: scopeKey, ref }} basis={proposalBasis(proposal!)} current={currentRef} />
        </Aside>
      </Frame>
    );
  }

  const requestedFamily = one(params.focus);
  const family: FocusRule["family"] = requestedFamily === "post-loss-reset" || requestedFamily === "time-window" ? requestedFamily : "session-limit";
  const limit = (SESSION_LIMITS as readonly number[]).includes(Number(one(params.limit))) ? Number(one(params.limit)) : 4;
  const requestedHour = Number(one(params.hour));
  const hour = /^\d{1,2}$/u.test(one(params.hour)) && requestedHour >= 0 && requestedHour <= 23 ? requestedHour : (insightHour ?? 13);
  const requestedAccount = one(params.account);
  const account = requestedAccount === "all" || accounts.some((a) => a.id === requestedAccount) ? requestedAccount : accounts.length > 1 ? "all" : accounts[0]!.id;
  const input = manualInput(family, String(limit), account, accounts, String(hour))!;
  const [proposal] = await proposalsFor(user.uid, input.scope, [input], accounts);
  const href = (next: { focus?: string; limit?: number; hour?: number; account?: string }) => hrefFor({ focus: next.focus ?? family, limit: next.limit ?? limit, hour: next.hour ?? hour, account: next.account ?? account });
  const hours = [...new Set([...(insightHour !== null ? [insightHour] : []), ...MANUAL_HOURS])];

  return (
    <Frame>
      <Steps
        recommended={recommended ? { title: recommended.title, detail: null, focus: goalName(recommended.rule).toLowerCase(), href: recommended.href, selected: false } : null}
        counted={COUNTED.map((c) => ({ family: c.family, href: href({ focus: c.family }), selected: c.family === family, rule: c.rule({ limit, hour }) }))}
        rule={input.rule}
        picker={
          family === "session-limit"
            ? { label: "trades a day", options: SESSION_LIMITS.map((n) => ({ text: String(n), href: href({ limit: n }), on: n === limit, note: null })) }
            : family === "time-window"
              ? { label: "the hour to keep clear", options: hours.map((h) => ({ text: hh(h), href: href({ hour: h }), on: h === hour, note: h === insightHour ? "suggested by Insights" : null })) }
              : null
        }
        accounts={
          accounts.length > 1
            ? { choices: [{ id: "all", name: `All accounts (${Math.min(accounts.length, 20)})` }, ...accounts.map((a) => ({ id: a.id, name: a.name }))].map((a) => ({ ...a, href: href({ account: a.id }), on: a.id === account })) }
            : null
        }
      />
      <Aside>
        <StartPanel
          key={`${family}-${limit}-${hour}-${account}`}
          data={panel(proposal!, names)}
          fields={{ source: "manual", family, limit: String(limit), hour: String(hour), account }}
          basis={proposalBasis(proposal!)}
          current={currentRef}
          alreadyCurrent={sameRuleFocus(current, input.rule, input.scope)}
        />
      </Aside>
    </Frame>
  );
}

function hrefFor(next: { focus: string; limit?: number; hour?: number; account?: string }) {
  const query = new URLSearchParams({ focus: next.focus });
  if (next.limit !== undefined) query.set("limit", String(next.limit));
  if (next.hour !== undefined) query.set("hour", String(next.hour));
  if (next.account) query.set("account", next.account);
  return `/app/development/new?${query}`;
}

/* The focus as it will be saved, from the proposal Vertsai computed from the trades now. */
function panel(proposal: Awaited<ReturnType<typeof proposalsFor>>[number], names: Record<string, string>): StartPanelData {
  const copy = ruleCopy(proposal.rule);
  const b = proposal.baseline;
  const marks = trackView({ baseline: b, activatedAt: new Date().toISOString() }, null).start.map((m) => (m.state === "followed" ? "followed" : "missed") as "followed" | "missed");
  return {
    skill: suggestedSkill(proposal.rule),
    title: goalName(proposal.rule),
    rule: ruleSentence(proposal.rule),
    start: b.status === "set" && b.rate !== null ? { rate: b.rate, value: pct(b.rate), detail: `${b.followed} of your last ${b.situations} ${copy.situation.many}`, marks } : null,
    note:
      b.status === "set"
        ? null
        : b.situations === 0
          ? `Vertsai found no earlier ${copy.situation.many} in these accounts, so there is no starting point yet. It will show how often you follow it, but not whether it changed.`
          : `Only ${b.situations} earlier ${b.situations === 1 ? copy.situation.one : copy.situation.many}, fewer than a starting point needs. Vertsai will show how often you follow it, but not whether it changed.`,
    fit: proposalFit(proposal.rule, b, proposal.source.kind === "insight"),
    scope: scopeLabel(proposal.scope, names),
  };
}

/* ── layout ───────────────────────────────────────────────────────────────────────── */

function Frame({ children }: { children: React.ReactNode }) {
  return (
    <AppPage className="py-6">
      <div className="flex flex-col gap-7">
        <header>
          <Link href="/app/development" className="text-muted hover:text-text focus-visible:outline-accent-ink -ml-1 inline-flex min-h-10 items-center gap-1.5 rounded-md px-1 text-small font-medium transition-colors duration-150 focus-visible:outline-2">
            <ArrowLeft className="size-3.5" strokeWidth={2} aria-hidden="true" />
            Development
          </Link>
          <h1 className="text-text mt-1 text-[2rem] leading-tight font-semibold tracking-[-0.02em]">Start a focus</h1>
          <p className="text-muted mt-1 max-w-[62ch] text-[0.9375rem]">Pick one thing to work on. Nothing is saved until you confirm.</p>
        </header>
        <div className="grid items-start gap-8 xl:grid-cols-[minmax(0,1fr)_minmax(0,27rem)] 2xl:grid-cols-[minmax(0,58rem)_minmax(0,30rem)]">{children}</div>
      </div>
    </AppPage>
  );
}

function Aside({ children }: { children: React.ReactNode }) {
  return (
    <aside className="min-w-0 xl:sticky xl:top-6">
      <StepLabel n={5} title="Check and start" />
      {children}
    </aside>
  );
}

type Choice = { family: FocusRule["family"]; href: string; selected: boolean; rule: FocusRule };

function Steps({
  recommended,
  counted,
  rule,
  picker,
  accounts,
}: {
  recommended: { title: string; detail: string | null; focus: string; href: string | null; selected: boolean } | null;
  counted: Choice[];
  rule: FocusRule;
  picker: { label: string; options: { text: string; href: string; on: boolean; note: string | null }[] } | null;
  accounts: { choices: { id: string; name: string; href: string; on: boolean }[] } | { fixed: string } | null;
}) {
  const recommendedBody = recommended ? (
    <>
      <span className="bg-accent/12 text-accent-ink flex size-10 shrink-0 items-center justify-center rounded-xl">
        <Sparkles className="size-[18px]" strokeWidth={1.75} aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="text-accent-ink block text-[0.75rem] font-medium">Recommended from Insights</span>
        <span className="text-text mt-0.5 block text-[0.9375rem] font-semibold [overflow-wrap:anywhere]">{recommended.title}</span>
        <span className="text-faint mt-0.5 block text-[0.75rem] [overflow-wrap:anywhere]">
          {recommended.detail ? `${recommended.detail} ` : ""}Work on it as: {recommended.focus}.
        </span>
      </span>
      <Radio on={recommended.selected} />
    </>
  ) : null;
  return (
    <div className="@container flex min-w-0 flex-col gap-10">
      <Step n={1} title="What are you working on?">
        {recommended ? (
          recommended.href ? (
            <Link href={recommended.href} className={cn(CARD, "hover:border-line-strong focus-visible:outline-accent-ink flex w-full items-center gap-4 p-4 text-left focus-visible:outline-2 sm:p-5")}>
              {recommendedBody}
            </Link>
          ) : (
            <div aria-current="true" className={cn(CARD_SELECTED, "flex w-full items-center gap-4 p-4 sm:p-5")}>
              {recommendedBody}
            </div>
          )
        ) : null}

        <p className={cn("text-muted mb-3 text-small", recommended && "mt-6")}>{recommended ? "Or pick a common one" : "Pick a common one"}</p>
        <ul className="grid gap-2.5 @[26rem]:grid-cols-2 @[40rem]:grid-cols-3">
          {counted.map((c) => (
            <li key={c.family} className="min-w-0">
              <Link
                href={c.href}
                scroll={false}
                aria-current={c.selected ? "true" : undefined}
                className={cn(c.selected ? CARD_SELECTED : CARD, "focus-visible:outline-accent-ink flex h-full w-full flex-col gap-2 p-4 text-left focus-visible:outline-2", !c.selected && "hover:border-line-strong")}
              >
                <span className="flex items-start justify-between gap-3">
                  <span className="text-text text-[0.9375rem] leading-snug font-semibold">{goalName(c.rule)}</span>
                  <Radio on={c.selected} />
                </span>
                <span className="text-muted text-small leading-snug">{ruleSentence(c.rule)}</span>
                <Tag counted className="mt-auto pt-1" />
              </Link>
            </li>
          ))}
          {CHECK_IN.map((g) => (
            <li key={g.problem} className="min-w-0">
              <div aria-disabled="true" className={cn(CARD, "flex h-full w-full flex-col gap-2 p-4 opacity-55")}>
                <span className="text-text text-[0.9375rem] leading-snug font-semibold">{g.problem}</span>
                <span className="text-muted text-small leading-snug">{g.rule}</span>
                <span className="mt-auto flex flex-wrap items-center gap-2 pt-1">
                  <Tag counted={false} />
                  <span className="text-faint text-[0.6875rem]">Coming soon</span>
                </span>
              </div>
            </li>
          ))}
        </ul>
      </Step>

      <Step n={2} title="What doing it looks like" note="Vertsai checks this rule on every trade.">
        <div className={cn(CARD, "p-4 sm:p-5")}>
          <p className="text-text text-[1.0625rem] font-medium">{ruleSentence(rule)}</p>
          {picker ? (
            <div className="mt-4 flex flex-wrap items-center gap-2" role="group" aria-label={picker.label}>
              {picker.options.map((o) => (
                <Link key={o.href} href={o.href} scroll={false} aria-current={o.on ? "true" : undefined} title={o.note ?? undefined} className={toggle(o.on)}>
                  {o.text}
                  {o.note ? <span className="text-faint ml-1.5 text-[0.6875rem] font-normal">suggested</span> : null}
                </Link>
              ))}
              <span className="text-faint ml-1 text-[0.75rem]">{picker.label}</span>
            </div>
          ) : null}
        </div>
      </Step>

      <Step n={3} title="What it builds" note="The skill behind the habit, as Vertsai suggests it.">
        <div className="flex flex-wrap gap-2">
          <span className={toggle(true)}>
            {suggestedSkill(rule)}
            <span className="text-faint ml-1.5 text-[0.6875rem] font-normal">suggested</span>
          </span>
        </div>
      </Step>

      {accounts ? (
        <Step n={4} title="Which accounts?" note="Followed across the accounts you choose. Money from different accounts is never added together.">
          {"fixed" in accounts ? (
            <p className="text-text/85 text-small [overflow-wrap:anywhere]">The accounts the Insight was found in: {accounts.fixed}</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {accounts.choices.map((a) => (
                <Link key={a.id} href={a.href} scroll={false} aria-current={a.on ? "true" : undefined} className={cn(toggle(a.on), "max-w-[16rem]")}>
                  <span className="truncate">{a.name}</span>
                </Link>
              ))}
            </div>
          )}
        </Step>
      ) : null}
    </div>
  );
}

const toggle = (on: boolean) =>
  cn(
    "focus-visible:outline-accent-ink inline-flex h-10 min-w-11 items-center justify-center rounded-full border px-4 text-small font-medium tabular-nums transition-colors duration-150 focus-visible:outline-2",
    on ? "border-accent/50 bg-accent/10 text-accent-ink" : "border-line-strong text-muted hover:text-text hover:bg-surface-raised",
  );

function StepLabel({ n, title }: { n: number; title: string }) {
  return (
    <h2 className="text-text flex items-center gap-3 text-[1.0625rem] font-semibold">
      <span aria-hidden="true" className="border-line-strong text-muted flex size-7 shrink-0 items-center justify-center rounded-full border text-[0.75rem] tabular-nums">
        {n}
      </span>
      <span>
        <span className="sr-only">Step {n}: </span>
        {title}
      </span>
    </h2>
  );
}

function Step({ n, title, note, children }: { n: number; title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="min-w-0">
      <StepLabel n={n} title={title} />
      {note ? <p className="text-muted mt-1.5 pl-10 text-small leading-relaxed">{note}</p> : null}
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Radio({ on }: { on: boolean }) {
  return (
    <span aria-hidden="true" className={cn("grid size-5 shrink-0 place-items-center rounded-full border", on ? "border-accent" : "border-line-strong")}>
      <span className={cn("bg-accent size-2.5 rounded-full transition-transform duration-150", on ? "scale-100" : "scale-0")} />
    </span>
  );
}

function Tag({ counted, className }: { counted: boolean; className?: string }) {
  return (
    <span className={cn("flex", className)}>
      <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[0.6875rem] font-medium", counted ? "bg-accent/10 text-accent-ink" : "bg-surface-raised text-text/80")}>
        {counted ? <Check className="size-3" strokeWidth={2.5} aria-hidden="true" /> : <PenLine className="size-3" strokeWidth={2} aria-hidden="true" />}
        {counted ? "Counted by Vertsai" : "You check in daily"}
      </span>
    </span>
  );
}

function Unavailable() {
  return (
    <section className={cn(CARD, "p-6 sm:p-8 lg:col-span-2")}>
      <h2 className="text-text text-[1.5rem] leading-snug font-semibold tracking-[-0.015em]">This Insight can&apos;t become a focus</h2>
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
