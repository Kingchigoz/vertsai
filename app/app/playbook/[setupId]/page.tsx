import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  BarChart3,
  FileText,
  ImagePlus,
  LineChart,
  ListChecks,
  NotebookPen,
  Pencil,
  Scale,
  Target,
  Wallet,
} from "lucide-react";

import { AppPage } from "@/components/layout/AppPage";
import { DeleteSetupForm } from "@/components/app/DeleteSetupForm";
import {
  Chip,
  ExampleTrades,
  FavoriteButton,
  SECTION_WIDTH,
  SURFACE,
  figuresFor,
  tone,
  toneText,
} from "@/components/app/PlaybookParts";
import { deleteSetupAction, setSetupFavoriteAction, setSetupStatusAction, signExampleAction } from "@/app/app/playbook/actions";
import { SetupScreenshotPreview, type PreviewShot } from "@/components/app/SetupScreenshotPreview";
import { Button, ButtonLink } from "@/components/ui/Button";
import { getSessionUser } from "@/lib/auth/session";
import { MalformedSetupError, getSetup } from "@/lib/firestore/setups";
import { listSetupExamples, signSetupExamplePreviews } from "@/lib/firestore/setup-examples";
import { firstTradeScreenshots, readSetupPerformance } from "@/lib/firestore/playbook-performance";
import { formatProfitFactor } from "@/lib/trading/account-analytics";
import { MARKET_SPECS } from "@/lib/trading/markets";
import { formatPnl } from "@/lib/trading/money";
import {
  EXAMPLE_CLASSIFICATION_SHORT_LABELS,
  RULE_SECTIONS,
  RULE_SECTION_SPECS,
  SETUP_DIRECTION_LABELS,
  countRules,
  detailsOf,
  pickCoverExample,
  type Setup,
} from "@/lib/trading/playbook";
import type { CurrencyPerformance } from "@/lib/trading/playbook-stats";
import { cn } from "@/lib/cn";
import { WorkspaceBackdrop } from "@/components/app/WorkspaceMountain";
import { workspaceTheme } from "@/components/app/workspace-theme";

export const metadata = { title: "Setup" };

/**
 * One setup, as a trader reads it before and after the trade.
 *
 * What it is and how it has done at the top; the chart and the rules side by side, since
 * the rules are read against the chart; then the particulars, the trader's own notes and
 * the real trades filed under it. Every figure comes from those trades and nothing else.
 * Vertsai does not record a trade's planned risk, so there is no R here: a multiple of a
 * risk nobody wrote down would be invented.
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

  const user = await getSessionUser();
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
  const previews = await signSetupExamplePreviews(examples);
  const recent =
    performance.status === "read" ? performance.trades.slice(0, 4) : performance.status === "too-many" ? performance.recent.slice(0, 4) : [];
  const thumbnails = await firstTradeScreenshots(user.uid, recent);

  const details = detailsOf(setup);
  const figures = figuresFor(performance);
  const stats = performance.status === "read" ? performance.stats : null;
  const inactive = setup.status === "archived";
  const cover = pickCoverExample(examples);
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
  const ruleCount = countRules(setup.rules);

  const theme = await workspaceTheme(user.uid);

  return (
    <WorkspaceBackdrop theme={theme}>
      <AppPage className="pb-10">
        <div className={SECTION_WIDTH}>
          {/* ──────────────────────────────────────────────────────────── heading ── */}
          <header className="pt-6 pb-5 lg:pt-7">
            <Link
              href="/app/playbook"
              className="text-muted hover:text-text -my-2 inline-flex items-center gap-2 py-2 text-small transition-colors duration-150 max-sm:py-3"
            >
              <ArrowLeft className="size-4" strokeWidth={1.75} aria-hidden="true" />
              Back to Playbook
            </Link>

            <div className="mt-3 flex flex-wrap items-start justify-between gap-x-8 gap-y-4">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-3">
                  <h1 className="text-[clamp(1.75rem,1.2rem+1vw,2.5rem)] leading-[1.08] font-semibold tracking-[-0.03em]">
                    {setup.name}
                  </h1>
                  {stats && stats.trades > 0 ? (
                    <span className="border-line-strong bg-surface-raised/60 text-muted rounded-full border px-3 py-1 text-small tabular-nums">
                      {stats.trades} {stats.trades === 1 ? "trade" : "trades"}
                    </span>
                  ) : null}
                  {inactive ? <Chip tone="status">Inactive</Chip> : null}
                </div>
                {setup.description ? (
                  <p className="text-muted mt-2 max-w-[75ch] text-body whitespace-pre-wrap">{setup.description}</p>
                ) : null}
              </div>
              <div className="flex items-center gap-2">
                <FavoriteButton
                  setupId={setup.id}
                  favorite={setup.favorite === true}
                  name={setup.name}
                  action={setSetupFavoriteAction}
                  shape="pill"
                />
                <ButtonLink href={`/app/playbook/${setup.id}/edit`} variant="secondary" size="md" className="max-sm:h-11">
                  <Pencil className="size-4" strokeWidth={1.75} aria-hidden="true" />
                  Edit setup
                </ButtonLink>
              </div>
            </div>

            {query.created === "1" ? (
              <Banner>
                Setup created.
                {examples.length === 0 ? " Add a screenshot from Edit setup to make it recognisable at a glance." : ""}
              </Banner>
            ) : query.saved === "1" ? (
              <Banner>Saved.</Banner>
            ) : null}
          </header>

          {/* ────────────────────────────────────────────────────────── performance ── */}
          {/*
            * Five figures, drawn on a hairline grid so every divider is the same line whatever
            * the wrap: two across on a phone with the last figure spanning, three then two on a
            * tablet, five across from a laptop up. No cell is ever left empty.
            */}
          <section
            aria-label="Performance"
            className="border-line bg-line grid grid-cols-2 gap-px overflow-hidden rounded-xl border sm:grid-cols-6 xl:grid-cols-5"
          >
            <Figure icon={Target} label="Win rate" value={figures.winRate} />
            <Figure icon={BarChart3} label="Total trades" value={figures.trades} />
            <Figure icon={Wallet} label="Net P&L" value={figures.netPnl} valueClass={toneText(figures.netTone)} />
            <Figure icon={LineChart} label="Avg. trade" value={figures.avgTrade} valueClass={toneText(figures.avgTradeTone)} />
            <Figure icon={Scale} label="Profit factor" value={figures.profitFactor} />
          </section>
          {stats && stats.currencies.length > 1 ? (
            <CurrencyBreakdown currencies={stats.currencies} />
          ) : figures.moneyNote && performance.status !== "read" ? (
            <p className="text-faint mt-2.5 text-small">{figures.moneyNote}</p>
          ) : stats && stats.trades === 0 ? (
            <p className="text-faint mt-2.5 text-small">
              No trades are filed under this setup yet. Choose it on a trade to see how it performs.
            </p>
          ) : null}

          {/* ───────────────────────────────────────────────────── chart and rules ── */}
          <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
            <Panel
              icon={ImagePlus}
              title="Setup screenshot"
              action={
                <Link href={`/app/playbook/${setup.id}/edit#screenshot`} className="text-muted hover:text-text -my-2 py-2 text-small whitespace-nowrap transition-colors duration-150 max-sm:py-3">
                  {examples.length > 0 ? "Manage screenshots" : "Add a screenshot"}
                </Link>
              }
            >
              {cover && shots.length > 0 ? (
                <SetupScreenshotPreview setupId={setup.id} setupName={setup.name} shots={shots} signOriginal={signExampleAction} />
              ) : (
                <Empty
                  title="No screenshot yet"
                  body="Add a screenshot showing a clear example of this setup."
                />
              )}
            </Panel>

            <Panel icon={ListChecks} title="Rules & checklist">
              {ruleCount === 0 ? (
                <Empty
                  title="No rules yet"
                  body="Write down what has to be true before you take this trade."
                  action={{ href: `/app/playbook/${setup.id}/edit#rules`, label: "Add rules" }}
                />
              ) : (
                <div className="space-y-4">
                  {RULE_SECTIONS.filter((section) => setup.rules[section].length > 0).map((section) => (
                    <section key={section}>
                      <h3 className="text-faint text-[0.75rem] font-medium">{RULE_SECTION_SPECS[section].label}</h3>
                      <ul className="mt-2 space-y-2">
                        {setup.rules[section].map((rule) => (
                          <li key={rule.id} className="flex gap-3 text-body leading-snug">
                            <span aria-hidden="true" className="border-accent/50 mt-[0.45em] size-2 shrink-0 rounded-full border" />
                            <span>{rule.text}</span>
                          </li>
                        ))}
                      </ul>
                    </section>
                  ))}
                </div>
              )}
            </Panel>
          </div>

          {/* ──────────────────────────────────────────── details, notes, trades ── */}
          <div className="mt-4 grid gap-4 lg:grid-cols-2 xl:grid-cols-[minmax(0,4fr)_minmax(0,4fr)_minmax(0,5fr)]">
            <Panel icon={FileText} title="Setup details">
              <dl className="grid grid-cols-[8.5rem_minmax(0,1fr)] items-center gap-x-4 gap-y-2 text-small">
                <DetailRow label="Market">
                  <Chip>{MARKET_SPECS[setup.market]?.label ?? setup.market}</Chip>
                </DetailRow>
                <DetailRow label="Direction">
                  <Chip>{SETUP_DIRECTION_LABELS[setup.direction]}</Chip>
                </DetailRow>
                <DetailRow label="Time frame">
                  {details.timeframes.length > 0 ? details.timeframes.map((t) => <Chip key={t}>{t}</Chip>) : <NotSet />}
                </DetailRow>
                <DetailRow label="Trading style">{details.tradingStyle ? <Chip wrap>{details.tradingStyle}</Chip> : <NotSet />}</DetailRow>
                <DetailRow label="Setup type">{details.setupType ? <Chip wrap>{details.setupType}</Chip> : <NotSet />}</DetailRow>
                <DetailRow label="Best conditions">
                  {details.bestConditions.length > 0 ? details.bestConditions.map((t) => <Chip key={t} tone="good" wrap>{t}</Chip>) : <NotSet />}
                </DetailRow>
                <DetailRow label="Avoid when">
                  {details.avoidWhen.length > 0 ? details.avoidWhen.map((t) => <Chip key={t} tone="avoid" wrap>{t}</Chip>) : <NotSet />}
                </DetailRow>
              </dl>
            </Panel>

            <Panel
              icon={NotebookPen}
              title="My notes"
              action={
                <Link
                  href={`/app/playbook/${setup.id}/edit#notes`}
                  aria-label="Edit notes"
                  title="Edit notes"
                  className="text-muted hover:text-text flex size-8 items-center justify-center rounded-lg transition-colors duration-150 max-sm:size-11"
                >
                  <Pencil className="size-4" strokeWidth={1.75} aria-hidden="true" />
                </Link>
              }
            >
              {details.notes ? (
                <p className="bg-bg/30 border-line text-muted flex-1 rounded-lg border px-4 py-3.5 text-body leading-relaxed whitespace-pre-wrap">
                  {details.notes}
                </p>
              ) : (
                <Empty title="No notes yet" body="Observations and reminders you want in front of you when this setup forms." />
              )}
            </Panel>

            <Panel icon={LineChart} title="Example trades" className="lg:col-span-2 xl:col-span-1">
              {performance.status === "unavailable" ? (
                <p className="text-muted text-small">The trades filed under this setup could not be read right now.</p>
              ) : (
                <ExampleTrades trades={recent} thumbnails={thumbnails} total={stats?.trades} />
              )}
            </Panel>
          </div>

          {/* ───────────────────────────────────────────────────────────── manage ── */}
          <section id="remove" className="border-line mt-10 scroll-mt-6 border-t pt-7">
            <h2 className="text-body font-semibold">Retire or remove this setup</h2>
            <p className="text-muted mt-1.5 max-w-[65ch] text-small">
              Marking it inactive keeps the setup and everything it holds, and can be undone. Deleting removes its{" "}
              {ruleCount === 1 ? "rule" : "rules"} and {examples.length === 1 ? "screenshot" : "screenshots"} for good, and is refused
              while any trade is filed under it.
            </p>
            <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-start sm:gap-x-6 sm:gap-y-5">
              <form action={setSetupStatusAction} className="max-sm:[&>button]:w-full">
                <input type="hidden" name="setupId" value={setup.id} />
                <input type="hidden" name="status" value={inactive ? "active" : "archived"} />
                <Button type="submit" variant="secondary" size="md">
                  {inactive ? (
                    <>
                      <ArchiveRestore className="size-4" strokeWidth={1.75} aria-hidden="true" />
                      Mark active
                    </>
                  ) : (
                    <>
                      <Archive className="size-4" strokeWidth={1.75} aria-hidden="true" />
                      Mark inactive
                    </>
                  )}
                </Button>
              </form>
              <div className="min-w-0 sm:flex-1">
                <DeleteSetupForm setupId={setup.id} setupName={setup.name} action={deleteSetupAction} />
              </div>
            </div>
          </section>
        </div>
      </AppPage>
    </WorkspaceBackdrop>
  );
}

/* ──────────────────────────────────────────────────────────────── pieces ───── */

function Banner({ children }: { children: React.ReactNode }) {
  return (
    <p role="status" className="border-accent/30 bg-accent/[0.06] mt-5 max-w-2xl rounded-xl border px-4 py-3 text-small">
      {children}
    </p>
  );
}

/**
 * One figure in the strip. The glyph is a quiet label, as in the reference, not a tile of
 * accent: colour in this strip belongs to the money, and only where it gained or lost.
 * Money is never cut short; a narrow cell drops the glyph and lets the figure have the room.
 */
function Figure({
  icon: Icon,
  label,
  value,
  valueClass,
}: {
  icon: typeof Target;
  label: string;
  value: string;
  valueClass?: string;
}) {
  return (
    <div className="bg-surface flex min-w-0 items-center gap-3 px-4 py-4 max-sm:last:col-span-2 sm:col-span-2 sm:nth-[n+4]:col-span-3 xl:col-span-1! xl:px-5">
      <Icon className="text-muted hidden size-5 shrink-0 sm:block" strokeWidth={1.6} aria-hidden="true" />
      <span className="min-w-0">
        <span className="text-muted block text-small leading-none">{label}</span>
        <span className={cn("mt-2 block text-[1.25rem] leading-none font-semibold tracking-[-0.01em] whitespace-nowrap tabular-nums 2xl:text-[1.375rem]", valueClass)}>
          {value}
        </span>
      </span>
    </div>
  );
}

/** Where a setup's trades span currencies, each currency's money on its own line. */
function CurrencyBreakdown({ currencies }: { currencies: CurrencyPerformance[] }) {
  return (
    <div className={cn(SURFACE, "mt-2.5 overflow-x-auto px-5 py-3.5")}>
      <p className="text-muted text-small">
        These trades are in {currencies.length} currencies. Money is shown per currency and never added across them.
      </p>
      <table className="mt-3 w-full min-w-[32rem] text-small tabular-nums">
        <thead className="text-faint text-left">
          <tr>
            <th scope="col" className="pb-2 font-normal">Currency</th>
            <th scope="col" className="pb-2 font-normal">Trades</th>
            <th scope="col" className="pb-2 font-normal">Net P&amp;L</th>
            <th scope="col" className="pb-2 font-normal">Avg. trade</th>
            <th scope="col" className="pb-2 font-normal">Profit factor</th>
          </tr>
        </thead>
        <tbody>
          {currencies.map((entry) => (
            <tr key={entry.currency} className="border-line border-t">
              <td className="py-2">{entry.currency}</td>
              <td className="py-2">{entry.trades}</td>
              <td className={cn("py-2", toneText(tone(entry.netPnlMinor)))}>{formatPnl({ minor: entry.netPnlMinor, currency: entry.currency })}</td>
              <td className={cn("py-2", toneText(tone(entry.avgTradeMinor)))}>{formatPnl({ minor: entry.avgTradeMinor, currency: entry.currency })}</td>
              <td className="py-2">{formatProfitFactor(entry.profitFactor)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Panel({
  icon: Icon,
  title,
  action,
  className,
  children,
}: {
  icon: typeof Target;
  title: string;
  action?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <section className={cn(SURFACE, "flex flex-col p-4 sm:p-5", className)}>
      <div className="mb-3 flex min-h-8 items-center justify-between gap-3">
        <h2 className="flex items-center gap-2.5 text-[1rem] leading-none font-semibold">
          <Icon className="text-muted size-[1.125rem]" strokeWidth={1.75} aria-hidden="true" />
          {title}
        </h2>
        {action}
      </div>
      {/* Panels in a row share its height; what a panel holds fills it rather than stopping short. */}
      <div className="flex min-h-0 flex-1 flex-col">{children}</div>
    </section>
  );
}

function DetailRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="text-muted">{label}</dt>
      <dd className="flex min-w-0 flex-wrap gap-1.5">{children}</dd>
    </>
  );
}

function NotSet() {
  return <span className="text-faint">Not set</span>;
}

function Empty({ title, body, action }: { title: string; body: string; action?: { href: string; label: string } }) {
  return (
    <div className="border-line flex flex-1 flex-col items-center justify-center rounded-lg border border-dashed px-5 py-6 text-center">
      <p className="text-body">{title}</p>
      <p className="text-muted mx-auto mt-1.5 max-w-[40ch] text-small">{body}</p>
      {/* An empty section says what belongs in it and where to add it. */}
      {action ? (
        <Link
          href={action.href}
          className="border-line-strong text-text hover:bg-surface-raised mt-4 inline-flex h-9 items-center gap-1.5 rounded-full border px-4 text-small transition-colors duration-150 max-sm:h-11"
        >
          <Pencil className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
          {action.label}
        </Link>
      ) : null}
    </div>
  );
}
