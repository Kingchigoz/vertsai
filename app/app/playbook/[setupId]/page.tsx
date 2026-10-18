import { notFound, redirect } from "next/navigation";

import { AppPage } from "@/components/layout/AppPage";
import { SECTION_WIDTH, figuresFor, tone } from "@/components/app/PlaybookParts";
import { formatProfitFactor } from "@/lib/trading/account-analytics";
import { SetupView, type SetupViewData } from "@/components/app/SetupView";
import { financialPnl } from "@/components/app/FinancialCoverage";
import {
  deleteSetupAction,
  saveSetupNotesAction,
  setSetupFavoriteAction,
  setSetupStatusAction,
  signExampleAction,
} from "@/app/app/playbook/actions";
import type { PreviewShot } from "@/components/app/SetupScreenshotPreview";
import { getRequestSessionUser } from "@/lib/auth/session";
import { MalformedSetupError, getSetup } from "@/lib/firestore/setups";
import { listSetupExamples, signSetupExamplePreviews } from "@/lib/firestore/setup-examples";
import { readSetupPerformance } from "@/lib/firestore/playbook-performance";
import { MARKET_SPECS } from "@/lib/trading/markets";
import { currencyExponent, formatMoney } from "@/lib/trading/money";
import {
  EXAMPLE_CLASSIFICATION_SHORT_LABELS,
  RULE_SECTIONS,
  RULE_SECTION_SPECS,
  SETUP_DIRECTION_LABELS,
  detailsOf,
  pickCoverExample,
  type Setup,
} from "@/lib/trading/playbook";

export const metadata = { title: "Setup" };

const DAY = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** "Today", "Yesterday", "9 days ago": how long since a trading day. */
function since(day: string, today: string): string {
  const days = Math.round((Date.parse(today) - Date.parse(day)) / 86_400_000);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 30) return `${days} days ago`;
  const months = Math.round(days / 30);
  return months < 12 ? `${months} month${months === 1 ? "" : "s"} ago` : `${Math.round(days / 365)} year${Math.round(days / 365) === 1 ? "" : "s"} ago`;
}

/** A recent trade's day: "Today" or "Yesterday", otherwise its date ("Oct 6"). */
function dayLabel(day: string, today: string): string {
  if (!day) return "";
  const word = since(day, today);
  return word === "Today" || word === "Yesterday" ? word : DAY.format(new Date(`${day}T00:00:00Z`));
}

/**
 * One setup: "is it working?" first, then its rules, screenshot, notes and details, the latest
 * trades filed under it, and retiring or removing it (approved redesign, King 2026-10-14;
 * SetupView draws it).
 *
 * Every figure comes from the trades filed under the setup and nothing else, the same read the
 * Playbook uses (figuresFor). Money only where those trades share one currency. Vertsai does not
 * record a trade's planned risk, so there is no R here.
 */
export default async function SetupDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ setupId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { setupId } = await params;
  const query = await searchParams;

  const user = await getRequestSessionUser();
  if (!user) redirect(`/login?next=%2Fapp%2Fplaybook%2F${setupId}`);

  let setup: Setup | null;
  try {
    setup = await getSetup(user.uid, setupId);
  } catch (error) {
    if (!(error instanceof MalformedSetupError)) throw error;
    setup = null;
  }
  if (!setup) notFound();

  const [examples, performance] = await Promise.all([
    listSetupExamples(user.uid, setup.id),
    readSetupPerformance(user.uid, setup.id),
  ]);
  const cover = pickCoverExample(examples);
  const previews = await signSetupExamplePreviews(examples);
  /* The cover first, then the rest in the trader's order; only screenshots with a signed preview. */
  const shots: PreviewShot[] = [cover, ...examples.filter((example) => example.id !== cover?.id)]
    .filter((example) => example !== null && previews.has(example.id))
    .map((example) => ({
      id: example!.id,
      previewUrl: previews.get(example!.id)!,
      width: example!.width,
      height: example!.height,
      caption: example!.caption,
      label: EXAMPLE_CLASSIFICATION_SHORT_LABELS[example!.classification],
    }));

  const details = detailsOf(setup);
  const figures = figuresFor(performance);
  const today = new Date().toISOString().slice(0, 10);
  const trades = performance.status === "read" ? performance.trades : performance.status === "too-many" ? performance.recent : [];
  const stats = performance.status === "read" ? performance.stats : null;
  const one = stats?.single ?? null;
  const untraded = stats !== null && stats.trades === 0;
  const inactive = setup.status === "archived";

  /* Best and worst single trade, only where every trade is in the one currency and has a result. */
  const closed = one ? trades.filter((t) => t.status === "closed" && t.netPnlMinor !== null) : [];
  const best = closed.length ? Math.max(...closed.map((t) => t.netPnlMinor!)) : null;
  const worst = closed.length ? Math.min(...closed.map((t) => t.netPnlMinor!)) : null;
  const pf = one?.profitFactor;
  const unit = one ? 10 ** currencyExponent(one.currency) : 1;
  const winners = stats && stats.winRate !== null ? Math.round(stats.winRate * stats.trades) : null;

  const direction = setup.direction === "both" ? "both directions" : SETUP_DIRECTION_LABELS[setup.direction].toLowerCase();
  const data: SetupViewData = {
    id: setup.id,
    name: setup.name,
    revision: setup.revision,
    starred: setup.favorite === true,
    inactive,
    status: inactive
      ? { label: "Inactive", tone: "faint" }
      : untraded
        ? { label: "Not traded yet", tone: "plain" }
        : figures.netTone === "gain"
          ? { label: "Making money", tone: "gain" }
          : figures.netTone === "loss"
            ? { label: "Losing money", tone: "loss" }
            : { label: "Traded", tone: "plain" },
    meta: [
      MARKET_SPECS[setup.market]?.label ?? setup.market,
      direction,
      details.setupType?.toLowerCase(),
      details.tradingStyle?.toLowerCase(),
      details.timeframes.length ? details.timeframes.join(", ") : null,
    ]
      .filter(Boolean)
      .join(", "),
    description: setup.description,
    performance: untraded
      ? null
      : {
          trades: stats ? stats.trades : null,
          tradesText: figures.trades,
          lastText: trades[0]?.tradingDay ? since(trades[0].tradingDay, today) : "",
          netText: figures.netPnl,
          netTone: figures.netTone,
          curve: figures.curve,
          winText: figures.winRate,
          winNote: stats && winners !== null ? `${winners} of ${stats.trades}` : null,
          avgText: figures.avgTrade,
          avgTone: figures.avgTradeTone,
          pfText: pf?.status === "no-losses" ? "No losses" : figures.profitFactor,
          pfNote:
            one && pf?.status === "available"
              ? `${formatMoney({ minor: unit, currency: one.currency })} lost, ${formatMoney({ minor: Math.round(pf.value * unit), currency: one.currency })} made`
              : null,
          best: one && best !== null ? financialPnl(best, one.currency) : null,
          worst: one && worst !== null ? financialPnl(worst, one.currency) : null,
          note: figures.moneyNote,
          /* Shown when the trades span currencies (CurrencyBreakdown, as before the redesign). */
          currencies: (stats && !one ? stats.currencies : []).map((c) => ({
            currency: c.currency,
            trades: c.trades,
            net: financialPnl(c.netPnlMinor, c.currency),
            netTone: tone(c.netPnlMinor),
            avg: financialPnl(c.avgTradeMinor, c.currency),
            avgTone: tone(c.avgTradeMinor),
            pf: formatProfitFactor(c.profitFactor),
          })),
        },
    rules: RULE_SECTIONS.filter((section) => setup.rules[section].length > 0).map((section) => ({
      label: RULE_SECTION_SPECS[section].label,
      items: setup.rules[section].map((rule) => ({ id: rule.id, text: rule.text })),
    })),
    shots,
    notes: details.notes ?? "",
    details: (
      [
        ["Setup type", details.setupType],
        ["Trading style", details.tradingStyle],
        ["Time frames", details.timeframes.join(", ")],
        ["Best conditions", details.bestConditions.join(", ")],
        ["Avoid when", details.avoidWhen.join(", ")],
      ] as [string, string | null][]
    ).filter((row): row is [string, string] => Boolean(row[1])),
    missing: (
      [
        ["setup type", details.setupType],
        ["trading style", details.tradingStyle],
        ["time frames", details.timeframes.length ? "set" : null],
        ["best conditions", details.bestConditions.length ? "set" : null],
        ["when to avoid it", details.avoidWhen.length ? "set" : null],
      ] as [string, string | null][]
    )
      .filter(([, value]) => !value)
      .map(([label]) => label),
    recent: trades.slice(0, 5).map((trade) => ({
      id: trade.id,
      day: dayLabel(trade.tradingDay, today),
      symbol: trade.symbol,
      outcome: trade.status !== "closed" ? "open" : trade.netPnlMinor === null ? "result unavailable" : trade.netPnlMinor > 0 ? "won" : trade.netPnlMinor < 0 ? "lost" : "flat",
      pnl: trade.status !== "closed" ? "Open" : financialPnl(trade.netPnlMinor, trade.currency),
      tone: trade.netPnlMinor !== null && trade.netPnlMinor > 0 ? "gain" : trade.netPnlMinor !== null && trade.netPnlMinor < 0 ? "loss" : "plain",
    })),
  };

  return (
    <AppPage className="pb-10">
      <div className={SECTION_WIDTH}>
        <SetupView
          s={data}
          saved={query.created === "1" ? "created" : query.saved === "1" ? "saved" : null}
          favoriteAction={setSetupFavoriteAction}
          statusAction={setSetupStatusAction}
          deleteAction={deleteSetupAction}
          notesAction={saveSetupNotesAction}
          signOriginal={signExampleAction}
        />
      </div>
    </AppPage>
  );
}
