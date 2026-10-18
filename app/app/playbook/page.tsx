import { redirect } from "next/navigation";
import { cookies } from "next/headers";

import { AppPage } from "@/components/layout/AppPage";
import { PlaybookHeader } from "@/components/app/PlaybookChrome";
import { PlaybookFirstRun } from "@/components/app/PlaybookFirstRun";
import { PlaybookList } from "@/components/app/PlaybookList";
import { readPlaybookView, type PlaybookRow } from "@/components/app/playbook-view";
import { PresenceStamp } from "@/components/app/PresenceStamp";
import { SECTION_WIDTH, figuresFor } from "@/components/app/PlaybookParts";
import { deleteSetupAction, setSetupFavoriteAction, setSetupStatusAction } from "@/app/app/playbook/actions";
import { getRequestSessionUser } from "@/lib/auth/session";
import { presenceTag } from "@/lib/presence-server";
import { getThemePreference } from "@/lib/firestore/preferences";
import { THEME_COOKIE, readTheme, resolveTheme } from "@/lib/theme";
import { listSetups } from "@/lib/firestore/setups";
import { readPlaybookPerformance } from "@/lib/firestore/playbook-performance";
import { signSetupExamplePreviews, summariseSetupExamples } from "@/lib/firestore/setup-examples";
import { MARKET_SPECS } from "@/lib/trading/markets";
import { SETUP_DIRECTION_LABELS, countRules, detailsOf, type Setup } from "@/lib/trading/playbook";

export const metadata = { title: "Playbook" };

/**
 * The Playbook: every setup the trader has written down, and what each has done.
 *
 * ─── One view of the library ──────────────────────────────────────────────────────
 *
 * "Your edge, ranked" (approved redesign, King 2026-10-14): the traded setups in one list,
 * best to worst, then those not traded yet, then the inactive ones folded away (PlaybookList).
 * Search, filters and order are kept in the URL, so a reload or Back lands on the same view.
 *
 * ─── What the numbers are ──────────────────────────────────────────────────────────
 *
 * Each setup's own trades, read through the Trades repository and counted the way the
 * Calendar counts them. Money shows only where a setup's trades share one currency; see
 * figuresFor. A setup with no trades says so with a dash, never with a zero it did not earn.
 */

/** "Today", "Yesterday", "9 days ago", "2 months ago": how long since a trading day. */
function since(day: string, today: string): string {
  const days = Math.round((Date.parse(today) - Date.parse(day)) / 86_400_000);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 30) return `${days} days ago`;
  const months = Math.round(days / 30);
  return months < 12 ? `${months} month${months === 1 ? "" : "s"} ago` : `${Math.round(days / 365)} year${Math.round(days / 365) === 1 ? "" : "s"} ago`;
}

export default async function PlaybookPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await getRequestSessionUser();
  if (!user) redirect("/login?next=%2Fapp%2Fplaybook");

  const params = await searchParams;
  const setups = await listSetups(user.uid);
  if (setups.length === 0) {
    return (
      <>
        {/* What the next loading screen may assume (lib/presence): no setups yet. */}
        <PresenceStamp tag={presenceTag(user.uid)} setups={false} />
        <PlaybookFirstRunScreen uid={user.uid} />
      </>
    );
  }

  const ids = setups.map((setup) => setup.id);
  const [performance, summaries] = await Promise.all([
    readPlaybookPerformance(user.uid, ids),
    summariseSetupExamples(user.uid, ids),
  ]);
  const covers = [...summaries.values()].map((summary) => summary.cover).filter((c) => c !== null);
  const coverUrls = await signSetupExamplePreviews(covers);
  const coverFor = (setup: Setup) => {
    const cover = summaries.get(setup.id)?.cover;
    return cover ? (coverUrls.get(cover.id) ?? null) : null;
  };

  const today = new Date().toISOString().slice(0, 10);
  const rows: PlaybookRow[] = setups.map((setup) => {
    const read = performance.get(setup.id);
    const figures = figuresFor(read);
    const details = detailsOf(setup);
    const one = read?.status === "read" ? read.stats.single : null;
    /* The newest trade filed under it: the read lists them newest first. */
    const newest = read?.status === "read" ? read.trades[0] : read?.status === "too-many" ? read.recent[0] : undefined;
    const lastDay = newest?.tradingDay ?? null;
    const direction = setup.direction === "both" ? "both directions" : SETUP_DIRECTION_LABELS[setup.direction].toLowerCase();
    return {
      id: setup.id,
      name: setup.name,
      market: MARKET_SPECS[setup.market].label,
      meta: [MARKET_SPECS[setup.market].label, direction, details.setupType?.toLowerCase()].filter(Boolean).join(", "),
      type: details.setupType ?? null,
      timeframes: [...details.timeframes],
      starred: setup.favorite === true,
      inactive: setup.status === "archived",
      rules: countRules(setup.rules),
      cover: coverFor(setup),
      trades: read?.status === "read" ? read.stats.trades : null,
      tradesText: figures.trades,
      winRate: figures.winShare,
      winText: figures.winRate,
      netMinor: one?.netPnlMinor ?? null,
      currency: one?.currency ?? null,
      netText: figures.netPnl,
      netTone: figures.netTone,
      curve: figures.curve,
      lastDay,
      lastText: lastDay ? since(lastDay, today) : "",
      note: figures.shortNote,
    };
  });

  return (
    <>
      {/* What the next loading screen may assume (lib/presence): this trader has setups. */}
      <PresenceStamp tag={presenceTag(user.uid)} setups />
      <AppPage className="pb-8">
        <div className={SECTION_WIDTH}>
          <PlaybookHeader />
          <PlaybookList
            rows={rows}
            initial={readPlaybookView(params)}
            deleted={params.deleted === "1"}
            favoriteAction={setSetupFavoriteAction}
            statusAction={setSetupStatusAction}
            deleteAction={deleteSetupAction}
          />
        </div>
      </AppPage>
    </>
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
