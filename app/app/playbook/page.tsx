import Link from "next/link";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { ArrowRight, ArrowUpDown, BookOpen, LayoutGrid, List, Plus, SearchX } from "lucide-react";

import { ButtonLink } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { SectionLabel } from "@/components/ui/SectionLabel";
import { AppPage } from "@/components/layout/AppPage";
import { Ring, Sparkline } from "@/components/app/AccountMicroCharts";
import { PlaybookFirstRun } from "@/components/app/PlaybookFirstRun";
import { FilterMenu, SetupActionsMenu } from "@/components/app/PlaybookMenu";
import {
  Chip,
  FavoriteButton,
  FiguresNote,
  SECTION_WIDTH,
  SURFACE,
  SetupTags,
  SetupThumb,
  figuresFor,
  toneText,
  type SetupFigures,
} from "@/components/app/PlaybookParts";
import { setSetupFavoriteAction, setSetupStatusAction } from "@/app/app/playbook/actions";
import { getSessionUser } from "@/lib/auth/session";
import { getThemePreference } from "@/lib/firestore/preferences";
import { THEME_COOKIE, readTheme, resolveTheme } from "@/lib/theme";
import { listSetups } from "@/lib/firestore/setups";
import { readPlaybookPerformance, type SetupPerformanceRead } from "@/lib/firestore/playbook-performance";
import { signSetupExamplePreviews, summariseSetupExamples } from "@/lib/firestore/setup-examples";
import { MARKET_SPECS, isMarket } from "@/lib/trading/markets";
import { SETUP_TIMEFRAMES, detailsOf, distinctLabels, isSetupTimeframe, type Setup } from "@/lib/trading/playbook";
import { cn } from "@/lib/cn";

export const metadata = { title: "Playbook" };

/**
 * The Playbook: every setup the trader has written down, and what each has done.
 *
 * ─── Two views of one library ──────────────────────────────────────────────────────
 *
 * Cards to recognise a setup by its chart, a list to compare them side by side. Both are
 * the same setups under the same filters; the view is only a parameter in the URL, so a
 * filtered, sorted view survives a reload and the back button like any other address.
 *
 * ─── What the numbers are ──────────────────────────────────────────────────────────
 *
 * Each setup's own trades, read through the Trades repository and counted the way the
 * Calendar counts them. Money shows only where a setup's trades share one currency; see
 * figuresFor. A setup with no trades says so with a dash, never with a zero it did not earn.
 */

const SORTS = [
  { id: "recent", label: "Most recent" },
  { id: "updated", label: "Recently updated" },
  { id: "name", label: "Name A to Z" },
  { id: "trades", label: "Most trades" },
] as const;
type Sort = (typeof SORTS)[number]["id"];

const STATUSES = [
  { id: "all", label: "All setups" },
  { id: "active", label: "Active" },
  { id: "inactive", label: "Inactive" },
] as const;
type Status = (typeof STATUSES)[number]["id"];

function one(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

export default async function PlaybookPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await getSessionUser();
  if (!user) redirect("/login?next=%2Fapp%2Fplaybook");

  const params = await searchParams;
  const setups = await listSetups(user.uid);
  if (setups.length === 0) return <PlaybookFirstRunScreen uid={user.uid} />;

  /* ── what the trader asked to see ── */
  const view = one(params.view) === "list" ? "list" : "grid";
  const status: Status = (["active", "inactive"] as const).find((s) => s === one(params.status)) ?? "all";
  const sort: Sort = SORTS.find((s) => s.id === one(params.sort))?.id ?? "recent";
  const market = isMarket(one(params.market)) ? one(params.market) : "";
  const types = distinctLabels(setups.map((setup) => detailsOf(setup).setupType));
  const type = types.find((t) => t.toLowerCase() === one(params.type).toLowerCase()) ?? "";
  const timeframe = isSetupTimeframe(one(params.timeframe)) ? one(params.timeframe) : "";

  const href = (next: Partial<Record<"view" | "status" | "sort" | "market" | "type" | "timeframe", string>>) => {
    const merged = { view, status, sort, market, type, timeframe, ...next };
    const query = new URLSearchParams();
    if (merged.view !== "grid") query.set("view", merged.view);
    if (merged.status !== "all") query.set("status", merged.status);
    if (merged.sort !== "recent") query.set("sort", merged.sort);
    if (merged.market) query.set("market", merged.market);
    if (merged.type) query.set("type", merged.type);
    if (merged.timeframe) query.set("timeframe", merged.timeframe);
    const search = query.toString();
    return search ? `/app/playbook?${search}` : "/app/playbook";
  };

  const counts = {
    all: setups.length,
    active: setups.filter((s) => s.status === "active").length,
    inactive: setups.filter((s) => s.status === "archived").length,
  };

  const shown = setups.filter(
    (setup) =>
      (status === "all" || (status === "active" ? setup.status === "active" : setup.status === "archived")) &&
      (!market || setup.market === market) &&
      (!type || detailsOf(setup).setupType?.toLowerCase() === type.toLowerCase()) &&
      (!timeframe || detailsOf(setup).timeframes.some((t) => t === timeframe)),
  );

  const [performance, summaries] = await Promise.all([
    readPlaybookPerformance(user.uid, shown.map((setup) => setup.id)),
    summariseSetupExamples(user.uid, shown.map((setup) => setup.id)),
  ]);
  const covers = [...summaries.values()].map((summary) => summary.cover).filter((c) => c !== null);
  const coverUrls = await signSetupExamplePreviews(covers);
  const coverFor = (setup: Setup) => {
    const cover = summaries.get(setup.id)?.cover;
    return cover ? (coverUrls.get(cover.id) ?? null) : null;
  };

  const tradeCount = (setup: Setup) => {
    const read = performance.get(setup.id);
    return read?.status === "read" ? read.stats.trades : read?.status === "too-many" ? Infinity : -1;
  };
  /* Starred setups first, whatever the order; then the order the trader chose. */
  const ordered = [...shown].sort((a, b) => {
    const star = Number(b.favorite === true) - Number(a.favorite === true);
    if (star !== 0) return star;
    if (sort === "name") return a.name.localeCompare(b.name);
    if (sort === "updated") return b.updatedAt.localeCompare(a.updatedAt);
    if (sort === "trades") return tradeCount(b) - tradeCount(a) || b.createdAt.localeCompare(a.createdAt);
    return b.createdAt.localeCompare(a.createdAt);
  });

  const marketsUsed = [...new Set(setups.map((setup) => setup.market))];
  const timeframesUsed = SETUP_TIMEFRAMES.filter((t) => setups.some((s) => detailsOf(s).timeframes.includes(t)));
  const filtered = Boolean(market || type || timeframe || status !== "all");
  /* A tall empty band on every card reads as missing images; it is only tall when a chart is shown. */
  const coverHeight = ordered.some((setup) => coverFor(setup) !== null) ? "h-36" : "h-24";

  return (
    <AppPage className="pb-8">
      <div className={SECTION_WIDTH}>
      {/* ─────────────────────────────────────────────────────────────── heading ── */}
      <header className="flex flex-wrap items-end justify-between gap-x-8 gap-y-5 pt-10 pb-7 lg:pt-12">
        <div className="min-w-0">
          <SectionLabel as="p">Playbook</SectionLabel>
          <h1 className="mt-4 text-[clamp(2rem,3.4vw,2.75rem)] leading-[1.05] font-semibold tracking-[-0.03em]">
            Your <span className="text-accent in-[[data-environment=depth][data-theme=light]]:text-accent-deep">playbook</span>
          </h1>
          <p className="text-muted mt-3 text-body">
            Your trading setups, rules and notes — all in one place.
          </p>
        </div>
        <ButtonLink href="/app/playbook/new" variant="primary" size="md" className="max-sm:h-11">
          <Plus className="size-4" strokeWidth={2} aria-hidden="true" />
          Create setup
        </ButtonLink>
      </header>

      {params.deleted === "1" ? (
        <p role="status" className="border-line bg-surface text-muted mb-6 rounded-xl border px-4 py-3 text-small">
          The setup was deleted, along with its charts. Nothing else was changed.
        </p>
      ) : null}

      {/* ─────────────────────────────────────────────────────────────── toolbar ── */}
      {/*
        * Three rows at most on a phone: the status tabs, then the filters two across, then
        * sort beside the view switch. One row from a wide laptop up, as the reference has it.
        */}
      <div className="mb-5 flex flex-col gap-2.5 xl:flex-row xl:items-center xl:gap-3">
        <nav aria-label="Setup status" className="grid shrink-0 grid-cols-3 gap-2 sm:flex">
          {STATUSES.map((item) => {
            const active = item.id === status;
            return (
              <Link
                key={item.id}
                href={href({ status: item.id })}
                scroll={false}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex h-10 items-center justify-center rounded-lg border px-3.5 text-small whitespace-nowrap transition-colors duration-150 max-sm:h-11 max-sm:px-2",
                  active
                    ? "border-accent/55 bg-accent/[0.08] text-text"
                    : "border-line text-muted hover:border-line-strong hover:text-text",
                )}
              >
                {item.label} <span className="text-faint ml-1.5 tabular-nums">{counts[item.id]}</span>
              </Link>
            );
          })}
        </nav>

        <div className="grid min-w-0 flex-1 grid-cols-2 items-center gap-2 sm:flex sm:flex-wrap xl:justify-end">
          {marketsUsed.length > 1 ? (
            <div className="min-w-0 sm:w-[11rem]">
              <FilterMenu
                label="Market"
                current={market ? MARKET_SPECS[market as keyof typeof MARKET_SPECS].label : "All markets"}
                options={[
                  { label: "All markets", href: href({ market: "" }), active: !market },
                  ...marketsUsed.map((m) => ({ label: MARKET_SPECS[m].label, href: href({ market: m }), active: market === m })),
                ]}
              />
            </div>
          ) : null}
          {types.length > 0 ? (
            <div className="min-w-0 sm:w-[11rem]">
              <FilterMenu
                label="Setup type"
                current={type || "All setup types"}
                options={[
                  { label: "All setup types", href: href({ type: "" }), active: !type },
                  ...types.map((t) => ({ label: t, href: href({ type: t }), active: type === t })),
                ]}
              />
            </div>
          ) : null}
          {timeframesUsed.length > 0 ? (
            <div className="min-w-0 sm:w-[11rem]">
              <FilterMenu
                label="Timeframe"
                current={timeframe || "All timeframes"}
                options={[
                  { label: "All timeframes", href: href({ timeframe: "" }), active: !timeframe },
                  ...timeframesUsed.map((t) => ({ label: t, href: href({ timeframe: t }), active: timeframe === t })),
                ]}
              />
            </div>
          ) : null}
          <div className="min-w-0 sm:w-[12.5rem]">
            <FilterMenu
              label="Sort"
              icon={<ArrowUpDown className="text-faint size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />}
              current={SORTS.find((s) => s.id === sort)!.label}
              options={SORTS.map((s) => ({ label: s.label, href: href({ sort: s.id }), active: sort === s.id }))}
              align="right"
            />
          </div>

          <div role="group" aria-label="View" className="border-line flex h-10 shrink-0 justify-self-end rounded-lg border p-0.5 max-sm:h-12 sm:max-xl:ml-auto">
            {(
              [
                { id: "grid", label: "Card view", Icon: LayoutGrid },
                { id: "list", label: "List view", Icon: List },
              ] as const
            ).map(({ id, label, Icon }) => (
              <Link
                key={id}
                href={href({ view: id })}
                scroll={false}
                aria-label={label}
                aria-current={view === id ? "true" : undefined}
                title={label}
                className={cn(
                  "flex w-10 items-center justify-center rounded-md transition-colors duration-150 max-sm:w-11",
                  view === id ? "bg-accent/[0.12] text-accent" : "text-faint hover:text-text",
                )}
              >
                <Icon className="size-4" strokeWidth={1.75} aria-hidden="true" />
              </Link>
            ))}
          </div>
        </div>
      </div>

      {/* ─────────────────────────────────────────────────────────────── library ── */}
      {ordered.length === 0 ? (
        <div className={cn(SURFACE, "p-8")}>
          <EmptyState
            icon={filtered ? SearchX : BookOpen}
            title={filtered ? "No setups match these filters." : "No setups here yet."}
            description={
              status === "inactive" && !market && !type && !timeframe
                ? "Setups you mark inactive are kept here, with everything they hold."
                : "Clear a filter to see the rest of your playbook."
            }
            action={
              filtered ? (
                <ButtonLink href="/app/playbook" variant="secondary" size="md">
                  Show every setup
                </ButtonLink>
              ) : undefined
            }
          />
        </div>
      ) : view === "grid" ? (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,20rem),1fr))] gap-4">
          {ordered.map((setup) => (
            <li key={setup.id} className="min-w-0">
              <SetupCard setup={setup} coverUrl={coverFor(setup)} coverHeight={coverHeight} read={performance.get(setup.id)} />
            </li>
          ))}
        </ul>
      ) : (
        <ul className="space-y-3">
          {ordered.map((setup) => (
            <li key={setup.id}>
              <SetupRow setup={setup} coverUrl={coverFor(setup)} read={performance.get(setup.id)} />
            </li>
          ))}
        </ul>
      )}
      </div>
    </AppPage>
  );
}

/**
 * The first-run screen's one read: the theme, which decides which of the two desks is on
 * the page, by the same precedence the shell itself used. Nothing about accounts: a
 * playbook is the trader's, not an account's.
 */
async function PlaybookFirstRunScreen({ uid }: { uid: string }) {
  const cookieTheme = (await cookies()).get(THEME_COOKIE)?.value;
  const theme = resolveTheme(cookieTheme, readTheme(cookieTheme) ? null : await getThemePreference(uid));
  return <PlaybookFirstRun theme={theme} createHref="/app/playbook/new" />;
}

/* ───────────────────────────────────────────────────────────────── card ───── */

function SetupCard({
  setup,
  coverUrl,
  coverHeight,
  read,
}: {
  setup: Setup;
  coverUrl: string | null;
  coverHeight: string;
  read: SetupPerformanceRead | undefined;
}) {
  const figures = figuresFor(read);
  const inactive = setup.status === "archived";

  return (
    /*
     * Only the chart is clipped to the card's corners. Clipping the whole card cut its own
     * ⋯ menu off at the card's edge, which is why the card itself is not overflow-hidden.
     */
    <article className={cn(SURFACE, "group relative flex h-full flex-col transition-colors duration-150 hover:border-line-strong focus-within:z-20")}>
      <div className="relative overflow-hidden rounded-t-[calc(0.75rem-1px)]">
        <SetupThumb url={coverUrl} name={setup.name} className={cn("border-line w-full border-b", coverHeight)} />
        <FavoriteButton
          setupId={setup.id}
          favorite={setup.favorite === true}
          name={setup.name}
          action={setSetupFavoriteAction}
          className="bg-surface/80 border-line absolute top-2.5 right-2.5 z-[1] rounded-lg border backdrop-blur-sm"
        />
      </div>

      <div className="flex flex-1 flex-col px-4 pt-3.5 pb-4">
        <div className="flex h-6 min-w-0 items-center gap-2">
          <h2 className="min-w-0 truncate text-[1.0625rem] leading-tight font-semibold tracking-[-0.01em]">
            {/* The whole card opens the setup; the star and the menu sit above this link. */}
            <Link href={`/app/playbook/${setup.id}`} className="after:absolute after:inset-0 after:content-['']">
              {setup.name}
            </Link>
          </h2>
          {inactive ? <Chip tone="status">Inactive</Chip> : null}
        </div>
        <p className="text-muted mt-1.5 line-clamp-2 min-h-[2.6em] text-small leading-[1.3]">
          {setup.description ?? <span className="text-faint">No description yet.</span>}
        </p>

        <div className="mt-3 min-h-6">
          <SetupTags setup={setup} />
        </div>

        <Metrics figures={figures} noteId={`figures-note-${setup.id}`} className="border-line mt-4 border-t pt-3.5" />

        <div className="relative z-[1] mt-4 flex items-center gap-2">
          <Link
            href={`/app/playbook/${setup.id}`}
            className="border-line-strong bg-surface-raised/60 text-text hover:border-accent/50 flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg border text-small transition-colors duration-150 active:translate-y-px max-sm:h-11"
          >
            View
            <ArrowRight className="size-3.5" strokeWidth={2} aria-hidden="true" />
          </Link>
          <SetupActionsMenu setupId={setup.id} setupName={setup.name} archived={inactive} statusAction={setSetupStatusAction} />
        </div>
      </div>
    </article>
  );
}

function Metrics({ figures, noteId, className }: { figures: SetupFigures; noteId: string; className?: string }) {
  return (
    <div className={className}>
      <dl className="grid grid-cols-4 gap-x-2" aria-describedby={figures.shortNote ? noteId : undefined}>
        <Metric label="Total trades" value={figures.trades} />
        <Metric
          label="Win rate"
          value={figures.winRate}
          adornment={figures.winShare !== null ? <Ring share={figures.winShare} size={18} thickness={3} /> : null}
        />
        <Metric label="Avg. trade" value={figures.avgTrade} valueClass={toneText(figures.avgTradeTone)} />
        <Metric label="Profit factor" value={figures.profitFactor} />
      </dl>
      {figures.shortNote ? <FiguresNote id={noteId} note={figures.shortNote} className="mt-3" /> : null}
    </div>
  );
}

function Metric({
  label,
  value,
  valueClass,
  adornment,
}: {
  label: string;
  value: string;
  valueClass?: string;
  adornment?: React.ReactNode;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-faint truncate text-[0.6875rem] leading-none">{label}</dt>
      <dd className={cn("mt-1.5 flex items-center gap-1.5 text-[0.9375rem] leading-none font-semibold tabular-nums", valueClass)}>
        <span className="truncate">{value}</span>
        {adornment}
      </dd>
    </div>
  );
}

/* ────────────────────────────────────────────────────────────────── row ───── */

function SetupRow({
  setup,
  coverUrl,
  read,
}: {
  setup: Setup;
  coverUrl: string | null;
  read: SetupPerformanceRead | undefined;
}) {
  const figures = figuresFor(read);
  const inactive = setup.status === "archived";

  return (
    <article
      className={cn(
        SURFACE,
        "relative grid items-center gap-x-6 gap-y-4 px-4 py-4 transition-colors duration-150 hover:border-line-strong focus-within:z-20",
        "lg:grid-cols-[minmax(0,1fr)_minmax(0,27rem)_auto] 2xl:grid-cols-[minmax(0,1fr)_minmax(0,30rem)_7.5rem_auto]",
      )}
    >
      {/* identity */}
      <div className="flex min-w-0 items-start gap-4">
        <SetupThumb url={coverUrl} name={setup.name} compact className="border-line size-16 shrink-0 rounded-lg border" />
        <div className="min-w-0 flex-1">
            <div className="flex h-6 min-w-0 items-center gap-2">
            <h2 className="min-w-0 truncate text-[1.0625rem] leading-tight font-semibold tracking-[-0.01em]">
              <Link href={`/app/playbook/${setup.id}`} className="after:absolute after:inset-0 after:content-['']">
                {setup.name}
              </Link>
            </h2>
            <Chip tone={inactive ? "status" : "good"}>{inactive ? "Inactive" : "Active"}</Chip>
          </div>
          <p className="text-muted mt-1 line-clamp-2 text-small leading-[1.35]">
            {setup.description ?? <span className="text-faint">No description yet.</span>}
          </p>
          <div className="mt-2">
            <SetupTags setup={setup} limit={4} />
          </div>
        </div>
      </div>

      {/* performance */}
      <div className="min-w-0">
        <dl
          className="divide-line grid grid-cols-2 gap-y-3 sm:grid-cols-4 sm:gap-y-0 sm:divide-x"
          aria-describedby={figures.shortNote ? `figures-note-${setup.id}` : undefined}
        >
          {(
            [
              ["Total trades", figures.trades, undefined],
              ["Win rate", figures.winRate, undefined],
              ["Avg. trade", figures.avgTrade, toneText(figures.avgTradeTone)],
              ["Profit factor", figures.profitFactor, undefined],
            ] as const
          ).map(([label, value, valueClass], index) => (
            <div key={label} className="min-w-0 pr-3 sm:px-3 sm:first:pl-0">
              <dt className="text-faint truncate text-[0.6875rem] leading-none">{label}</dt>
              <dd className={cn("mt-2 flex items-center gap-1.5 text-body leading-none font-semibold tabular-nums", valueClass)}>
                <span className="truncate">{value}</span>
                {index === 1 && figures.winShare !== null ? <Ring share={figures.winShare} size={18} thickness={3} /> : null}
              </dd>
            </div>
          ))}
        </dl>
        {figures.shortNote ? <FiguresNote id={`figures-note-${setup.id}`} note={figures.shortNote} className="mt-2.5" /> : null}
      </div>

      {/* trend: one currency, two trades or more; otherwise nothing is drawn */}
      <div className="hidden h-10 items-center 2xl:flex" aria-hidden="true">
        {figures.curve ? (
          <Sparkline series={figures.curve} tone={figures.netTone} className="h-9 w-full" />
        ) : null}
      </div>

      {/* actions */}
      <div className="relative z-[1] flex items-center gap-2 max-lg:justify-end">
        <FavoriteButton setupId={setup.id} favorite={setup.favorite === true} name={setup.name} action={setSetupFavoriteAction} />
        <Link
          href={`/app/playbook/${setup.id}`}
          className="border-line-strong bg-surface-raised/60 text-text hover:border-accent/50 flex h-9 items-center rounded-lg border px-5 text-small transition-colors duration-150 active:translate-y-px max-sm:h-11"
        >
          View
        </Link>
        <SetupActionsMenu setupId={setup.id} setupName={setup.name} archived={inactive} statusAction={setSetupStatusAction} />
      </div>
    </article>
  );
}
