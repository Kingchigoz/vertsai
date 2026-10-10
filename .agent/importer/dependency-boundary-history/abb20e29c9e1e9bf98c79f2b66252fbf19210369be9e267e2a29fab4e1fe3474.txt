import { cookies } from "next/headers";
import { CircleAlert, RotateCw } from "lucide-react";

import { getSessionUser } from "@/lib/auth/session";
import { listAccounts } from "@/lib/firestore/accounts";
import { getThemePreference } from "@/lib/firestore/preferences";
import { THEME_COOKIE, readTheme, resolveTheme, type Theme } from "@/lib/theme";
import type { TradingAccount } from "@/lib/trading/accounts";
import type { InsightScope } from "@/lib/insights/types";
import { AppPage } from "@/components/layout/AppPage";
import { buttonClassName } from "@/components/ui/Button";
import { WorkspaceBackdrop } from "@/components/app/WorkspaceMountain";
import { insightIdFromRef } from "@/lib/insights/handoff-ref";
import { InsightsFirstRun } from "@/components/app/InsightsFirstRun";
import { InsightsScreen } from "@/components/app/insights/InsightsScreen";
import { InsightsScopeSelect, type ScopeOption } from "@/components/app/insights/InsightsScopeSelect";
import { PresenceStamp } from "@/components/app/PresenceStamp";
import { DIRECTIVE } from "@/lib/insights/directive";
import { buildInterpretationPrompt, interpretationVersion } from "@/lib/insights/interpret";
import { insightsModelConfigured } from "@/lib/insights/provider";
import { resolveInsightScope, scopeParam } from "@/lib/insights/scope";
import { loadInsights } from "@/lib/insights/store";
import { wordingAllowanceSpent } from "@/lib/insights/usage";
import { presenceTag } from "@/lib/presence-server";
import { insightRef } from "@/lib/insights/handoff-ref";
import { scopeKey } from "@/lib/insights/version";
import { insightEligibility } from "@/lib/development/eligibility";
import { developmentHrefForInsight } from "@/lib/development/insight-source";
import { resolveScope, sameInsightFocus } from "@/lib/development/scope";
import { currentFocus } from "@/lib/development/store";
import type { InsightsReport } from "@/lib/insights/types";

export const metadata = { title: "Insights" };

function one(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

/**
 * The Insights route.
 *
 * ─── What it reads ──────────────────────────────────────────────────────────────────
 *
 * The trader's own accounts (the same listAccounts every section uses), then the Insights report
 * for the scope they chose: All accounts, or one of theirs. The report comes from lib/insights/
 * store, which reuses the stored one while the trades it was computed from are unchanged and
 * recomputes it, deterministically, when they are not. Nothing on this route calls a language
 * model: the only path that can is the wording action, which the screen asks once for a report
 * that has findings and no wording yet.
 *
 * ─── What it draws ──────────────────────────────────────────────────────────────────
 *
 *   no accounts, or too little history    the first-run invitation, as before, with the scope
 *                                         chooser and how far the history has to go
 *   a report                              the populated screen: findings, or "nothing stands out"
 *   a read that failed                    the populated screen's frame, saying so
 *
 * An account id this trader does not own does not resolve (lib/insights/scope); it falls back to
 * All accounts rather than being trusted.
 *
 * The theme is resolved as Settings, Development and Playbook resolve it: the first-run plate
 * needs it, because there is a night desk and a day desk.
 */
export default async function InsightsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await getSessionUser();
  const accounts = user ? await listAccounts(user.uid) : [];

  const cookieTheme = (await cookies()).get(THEME_COOKIE)?.value;
  const theme = resolveTheme(
    cookieTheme,
    readTheme(cookieTheme) || !user ? null : await getThemePreference(user.uid),
  );

  const params = await searchParams;
  const scope = resolveInsightScope(one(params.account), accounts);
  const body = user && scope ? await populated(user.uid, scope, accounts, theme, one(params.insight)) : null;

  return (
    <>
      {/* What the next loading screen may assume (lib/presence): whether there is an account. */}
      {user ? <PresenceStamp tag={presenceTag(user.uid)} accounts={accounts.length > 0} /> : null}
      {body ?? <InsightsFirstRun theme={theme} accounts={accounts} account={undefined} accountHref={firstRunHref} />}
    </>
  );
}

const firstRunHref = () => "/app/insights";

/** The screen for a trader with accounts: the report for their scope, or how far their history has to go. */
async function populated(uid: string, scope: InsightScope, accounts: readonly TradingAccount[], theme: Theme, requestedInsight: string): Promise<React.ReactNode> {
  const options: ScopeOption[] = [
    ...(accounts.length > 1 ? [{ value: "all", name: "All accounts", detail: `${accounts.length} accounts` }] : []),
    ...accounts.map((a) => ({ value: a.id, name: a.name, detail: a.externalIds[0]?.value ?? a.propFirm ?? a.broker ?? a.currency })),
  ];
  const chooser = <InsightsScopeSelect options={options} current={scopeParam(scope)} />;
  const loaded = await loadInsights(uid, scope, accounts);

  if (loaded.ok && (loaded.report.status === "no-trades" || loaded.report.status === "insufficient-history")) {
    return (
      <InsightsFirstRun
        theme={theme}
        accounts={accounts}
        account={undefined}
        accountHref={firstRunHref}
        chooser={chooser}
        progress={{ trades: loaded.report.coverage.trades, needed: DIRECTIVE.minTradesForInsights }}
        action={{ href: scope.kind === "account" ? `/app/trades/new?account=${encodeURIComponent(scope.accountId)}` : "/app/trades/new", label: "Add a trade" }}
      />
    );
  }

  const report = loaded.ok ? loaded.report : null;
  const development = report ? await developmentLinks(uid, report, accounts) : {};
  const interpretation = loaded.ok ? loaded.stored.interpretation : null;
  const worded = report && interpretation?.version === interpretationVersion(report) ? interpretation : null;
  /* Ask for wording only where the action could give it: never once today's allowance is spent. */
  const askWording = Boolean(report && !worded && loaded.ok && loaded.settled && report.insights.length > 0 && insightsModelConfigured()) && !(await wordingAllowanceSpent(uid));

  /*
   * The same shell as Calendar and Finance: the mountain across the top, the workspace's own
   * width and gutters, the title and selector where they are on every other page.
   */
  return (
    <WorkspaceBackdrop theme={theme}>
      <AppPage className="py-6">
        {report ? (
          <InsightsScreen
            key={report.datasetVersion}
            report={report}
            accountNames={Object.fromEntries(accounts.map((a) => [a.id, a.name]))}
            hadPrevious={loaded.ok && loaded.stored.hadPrevious}
            initialWording={worded?.status === "ready" ? worded.items : {}}
            initialSummary={worded?.status === "ready" ? (worded.summary ?? null) : null}
            wording={askWording ? { account: scopeParam(scope), datasetVersion: report.datasetVersion, summary: buildInterpretationPrompt(report)?.summary === true } : null}
            chooser={chooser}
            initialSelected={insightIdFromRef(requestedInsight)}
            scopeParam={scopeParam(scope)}
            development={development}
          />
        ) : (
          <InsightsUnavailable chooser={chooser} retryHref={`/app/insights?account=${encodeURIComponent(scopeParam(scope))}`} />
        )}
      </AppPage>
    </WorkspaceBackdrop>
  );
}

/**
 * "Work on this", per finding, decided by Development's own eligibility contract
 * (lib/development/eligibility): only findings Development can follow get one, and a finding the
 * trader is already working on links to their focus instead. References only; Development reads
 * the stored Insight itself. One extra read (the current focus pointer and document).
 */
async function developmentLinks(uid: string, report: InsightsReport, accounts: readonly TradingAccount[]): Promise<Record<string, { kind: "work" | "view"; href: string }>> {
  const current = await currentFocus(uid).catch(() => null);
  const key = scopeKey(report.scope);
  const links: Record<string, { kind: "work" | "view"; href: string }> = {};
  for (const insight of report.insights) {
    const eligibility = insightEligibility(insight, report.scope);
    const ref = insightRef(insight.id);
    if (!eligibility.eligible || !ref) continue;
    const scope = resolveScope(eligibility.scope.kind === "trader" ? { kind: "trader" } : { kind: eligibility.scope.kind, accountIds: eligibility.scope.accountIds }, accounts);
    if (!scope) continue;
    const same = sameInsightFocus(current, insight.key, scope);
    links[insight.id] = same ? { kind: "view", href: "/app/development" } : { kind: "work", href: developmentHrefForInsight(key, ref) };
  }
  return links;
}

function InsightsUnavailable({ chooser, retryHref }: { chooser: React.ReactNode; retryHref: string }) {
  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-text text-[2rem] leading-tight font-semibold tracking-[-0.02em]">Insights</h1>
          <p className="text-muted mt-1 text-[0.9375rem]">Patterns Vertsai finds in your trading.</p>
        </div>
        {chooser}
      </header>
      {/* The finding stage's own material and measure, so a failed read still reads as Vertsai, not a stretched banner. */}
      <section
        role="alert"
        className="border-line bg-surface relative max-w-[42rem] overflow-hidden rounded-2xl border px-6 pt-6 pb-7 shadow-[inset_0_1px_0_color-mix(in_oklab,var(--color-text)_6%,transparent),0_30px_60px_-40px_rgb(0_0_0/0.7)] sm:px-8 sm:pt-7 in-[[data-theme=light]]:shadow-[inset_0_1px_0_#fff,0_24px_48px_-36px_rgb(15_40_60/0.3)]"
      >
        <span className="bg-surface-raised text-text/85 inline-flex items-center gap-2 rounded-full py-1 pr-3 pl-1.5 text-[0.75rem] font-medium">
          <span aria-hidden="true" className="bg-text/[0.07] text-muted grid size-5 place-items-center rounded-full">
            <CircleAlert className="size-3" strokeWidth={2.5} />
          </span>
          Not read
        </span>
        <h2 className="text-text mt-5 text-[1.75rem] leading-[1.12] font-semibold tracking-[-0.025em] text-balance sm:text-[2.125rem]">Insights could not be read just now</h2>
        <p className="text-text/80 mt-4 max-w-[52ch] text-[0.9375rem] leading-relaxed">Your trades are untouched. Vertsai could not finish reading them for Insights this time.</p>
        <a href={retryHref} className={buttonClassName({ variant: "secondary", size: "md", className: "mt-7" })}>
          <RotateCw className="size-4" strokeWidth={2} aria-hidden="true" />
          Try again
        </a>
      </section>
    </div>
  );
}
