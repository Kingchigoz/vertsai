import {TradeEnrichmentHistory} from "@/components/app/TradeEnrichmentHistory";
import {readHistoricalEnrichment,historicalEnrichmentGroup} from "@/lib/firestore/import-enrichment-readers";
import {financialMoney,financialPnl} from "@/components/app/FinancialCoverage";
import {TradeFinancialEvidence} from "@/components/app/TradeFinancialEvidence";
import {readFinancialGroups,readHistoricalFinancialGroup} from "@/lib/firestore/import-financial-groups";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import {
  AlertTriangle,
  BookOpen,
  CornerDownRight,
  ListTree,
  Images,
  Package,
  Scale,
  TrendingUp,
} from "lucide-react";

import { CapitalKindBadge } from "@/components/app/CapitalKindBadge";
import { DashPanel } from "@/components/app/DashPanel";
import { DeleteTradeForm } from "@/components/app/DeleteTradeForm";
import { TradeDraftCompletion } from "@/components/app/TradeDraftCompletion";
import { TradeScreenshots } from "@/components/app/TradeScreenshots";
import { TradeNoteCard } from "@/components/app/TradeNoteCard";
import { TradeReview } from "@/components/app/TradeReview";
import { TradeReviewCta } from "@/components/app/TradeReviewCta";
import { CoachPortrait } from "@/components/app/coach/CoachPortrait";
import { TradeCoachEntry } from "@/components/app/coach/room/TradeCoachEntry";
import {
  abandonScreenshotAction,
  deleteScreenshotAction,
  deleteTradeAction,
  finalizeScreenshotAction,
  reserveScreenshotAction,
  signScreenshotOriginalAction,
  saveTradeReviewAction,
  updateTradeNoteAction,
} from "@/app/app/trades/actions";
import { ButtonLink } from "@/components/ui/Button";
import { SectionLabel } from "@/components/ui/SectionLabel";
import { getSessionUser } from "@/lib/auth/session";
import { coachById, profileComplete } from "@/lib/coach";
import { getCoachProfile } from "@/lib/firestore/coach";
import { getAccount } from "@/lib/firestore/accounts";
import { MalformedTradeError, getTrade } from "@/lib/firestore/trades";
import { getSetup, getSetupRevision } from "@/lib/firestore/setups";
import { MalformedReviewError, getReview } from "@/lib/firestore/reviews";
import { describeSetup } from "@/lib/trading/playbook";
import { listScreenshots, signPreviews } from "@/lib/firestore/screenshots";
import { accountDisplayName } from "@/lib/trading/accounts";
import {
  describeTradeVolume,
  formatInstrumentDecimal,
  formatPrice,
  formatQuantity,
} from "@/lib/trading/formatting";
import { INSTRUMENT_FIELDS } from "@/lib/trading/trade-entry";
import { MARKET_SPECS } from "@/lib/trading/markets";
import { localFieldsOf } from "@/lib/trading/local-time";
import { formatDayBoundary } from "@/lib/trading/timezone";
import {
  isTradeCreateRequestId,
  tradeIdForCreateRequest,
} from "@/lib/trading/trade-request";
import type { Instrument } from "@/lib/trading/instruments";
import { cn } from "@/lib/cn";

export const metadata = { title: "Trade" };

/**
 * One trade, in full.
 *
 * Everything Vertsai holds about it, arranged by the question it answers: what it did
 * for the account, what actually happened, what was traded, and how the record came to
 * exist. Nothing is hidden behind a disclosure, because a journal whose contents have
 * to be hunted for is a journal that stops being read.
 *
 * Two things are said plainly rather than implied. Every derived figure — the averages,
 * the P&L, the trading day — is marked as derived from the fills below it, so a trader
 * who disagrees with a number knows to look at the fills rather than at the number. And
 * an open trade shows no result at all: its P&L has not happened yet, and Vertsai does
 * not fetch a price to guess at one.
 *
 * Times are shown in the account's own timezone, which is also the timezone the trading
 * day is computed in. Showing them in the browser's zone would put a fill on a day the
 * account does not agree with.
 */
function Row({ term, value }: { term: string; value: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-3 first:pt-0">
      <dt className="text-faint shrink-0 text-body">{term}</dt>
      <dd className="text-right text-body">{value}</dd>
    </div>
  );
}

function instrumentRows(instrument: Instrument): { term: string; value: string }[] {
  return INSTRUMENT_FIELDS[instrument.market]
    .map((field) => {
      const raw = (instrument as unknown as Record<string, unknown>)[field.name];
      const value =
        typeof raw === "string"
          ? field.kind === "decimal"
            ? formatInstrumentDecimal(raw, instrument.market, field.name, instrument)
            : raw
          : "";
      const option = field.options?.find((candidate) => candidate.value === value);
      return { term: field.label, value: option ? option.label : value };
    })
    .filter((row) => row.value !== "");
}

export default async function TradeDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ tradeId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { tradeId } = await params;
  const query = await searchParams;
  const completedAttempt =
    query.saved === "1" && isTradeCreateRequestId(query.attempt)
      ? query.attempt
      : null;

  const user = await getSessionUser();
  if (!user) redirect(`/login?next=%2Fapp%2Ftrades%2F${tradeId}`);

  /*
   * A stored document that disagrees with itself is refused by the repository rather
   * than rendered. It is reported here as what it is — a broken record — instead of
   * becoming a stack trace, and the fields that disagreed are in the server log.
   */
  let trade;
  try {
    trade = await getTrade(user.uid, tradeId);
  } catch (error) {
    if (!(error instanceof MalformedTradeError)) throw error;
    return (
      <div className="mx-auto w-full max-w-3xl pt-12 lg:pt-14">
        <SectionLabel as="p">
          <Link href="/app/trades" className="hover:text-text transition-colors duration-150">
            Trades
          </Link>
        </SectionLabel>
        <div className="border-line mt-8 rounded-2xl border p-8">
          <AlertTriangle className="text-faint mb-5 size-5" strokeWidth={1.5} aria-hidden="true" />
          <p className="text-title">This trade&apos;s record is inconsistent.</p>
          <p className="text-muted mt-3 max-w-prose text-small">
            Its stored figures do not agree with its fills, so Vertsai will not display
            it — showing a P&amp;L that cannot be reproduced from the fills underneath it
            would be worse than showing nothing. The details have been logged.
          </p>
          <Link href="/app/trades" className="text-accent mt-6 inline-block text-small underline">
            Back to trades
          </Link>
        </div>
      </div>
    );
  }

  if (!trade) notFound();

  // A query string is not proof of completion. Clear only the draft whose stable
  // request id names this exact Trade document.
  const completedRequest =
    completedAttempt && trade.id === tradeIdForCreateRequest(completedAttempt)
      ? completedAttempt
      : null;

  // The account is the authority for currency, timezone and what kind of money this is.
  const account = await getAccount(user.uid, trade.accountId);

  /*
   * Evidence, loaded beside the trade but never part of it. Only the previews are
   * signed here: a grid of thumbnails is a few hundred kilobytes, while the originals
   * behind them can be a third of a gigabyte, and nobody has asked to open one yet.
   */
  /*
   * Read both records deliberately. The frozen revision supplies the name, market and
   * direction this Trade actually used; the current setup supplies navigation, archive
   * state and the comparison that says whether the playbook has since moved on.
   *
   * Beneath this uid, so a link that somehow named somebody else's setup finds nothing.
   */
  const [setup, setupRevision] = trade.setup
    ? await Promise.all([
        getSetup(user.uid, trade.setup.setupId).catch(() => null),
        getSetupRevision(user.uid, trade.setup.setupId, trade.setup.revision).catch(() => null),
      ])
    : [null, null];

  /* The trader's coach, if they have one: the way to talk this trade through with them. */
  const coachProfile = await getCoachProfile(user.uid).catch(() => null);
  const coach = coachProfile && profileComplete(coachProfile) ? coachById(coachProfile.coachId) : null;

  /*
   * The trader's own account of this trade, if they have written one.
   *
   * Its own document beneath this uid, so it is read here rather than carried on the
   * trade — and a review of somebody else's trade is not at this path to be found.
   */
  let review = null;
  let reviewUnavailable = false;
  try {
    review = await getReview(user.uid, trade.id);
  } catch (error) {
    if (!(error instanceof MalformedReviewError)) throw error;
    reviewUnavailable = true;
  }

  const screenshots = await listScreenshots(user.uid, trade.id);
  const previews = await signPreviews(screenshots);
  const timezone = account?.timezone ?? "UTC";

  const opened = localFieldsOf(trade.openedAt, timezone);
  const closed = trade.closedAt ? localFieldsOf(trade.closedAt, timezone) : null;
  const open = trade.status === "open";
  const money = (minor: number|null) => financialMoney(minor,trade.currency);
  const pnl = (minor: number|null) => financialPnl(minor,trade.currency);
  const enrichmentHistory=trade.financial?.version===3?await readHistoricalEnrichment(user.uid,trade):null;
  const financialGroups=trade.financial?.groupRef?await readFinancialGroups(user.uid,[trade]):null;
  const financialGroup=financialGroups?.status==="available"?financialGroups.groups.get(trade.financial!.groupRef!)??null:trade.financial?.version===3?historicalEnrichmentGroup(trade,enrichmentHistory):trade.financial?.originalGroupRef?await readHistoricalFinancialGroup(user.uid,trade):null;
  const financialGroupUnavailable=financialGroups?.status==="unavailable"||Boolean(trade.financial?.originalGroupRef&&!financialGroup);

  const summary = `the ${trade.direction} ${trade.symbol} trade on ${trade.tradingDay}`;

  return (
    <div className="mx-auto w-full max-w-[1200px] pb-4">
      {completedRequest ? (
        <TradeDraftCompletion requestId={completedRequest} />
      ) : null}
      {/* ───────────────────────────────────────────────────────────── identity ── */}
      <header className="pt-12 pb-10 lg:pt-14">
        <SectionLabel as="p">
          <Link href="/app/trades" className="hover:text-text transition-colors duration-150">
            Trades
          </Link>
          <span className="text-faint mx-2" aria-hidden="true">›</span>
          {trade.symbol}
        </SectionLabel>

        <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-3">
          <h1 className="text-[clamp(1.625rem,3vw,2.25rem)] leading-[1.08] font-semibold tracking-[-0.03em]">
            {trade.symbol}
          </h1>
          <span className="label border-line text-muted rounded-full border px-2.5 py-1">
            {trade.direction === "long" ? "Long" : "Short"}
          </span>
          {open ? (
            <span className="label border-accent/35 text-accent bg-accent/10 rounded-full border px-2.5 py-1">
              Open
            </span>
          ) : null}
          <CapitalKindBadge capitalKind={trade.capitalKind} />
        </div>

        <p className="text-muted mt-4 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-body">
          <span>{MARKET_SPECS[trade.market].label}</span>
          <span aria-hidden="true" className="text-faint">·</span>
          {account ? (
            <Link
              href={`/app/accounts/${account.id}`}
              className="hover:text-accent transition-colors duration-150"
            >
              {accountDisplayName(account)}
            </Link>
          ) : (
            <span>{trade.accountId}</span>
          )}
          <span aria-hidden="true" className="text-faint">·</span>
          <span>{trade.currency}</span>
          <span aria-hidden="true" className="text-faint">·</span>
          <span>Trading day {trade.tradingDay}</span>
        </p>

        {query.saved === "1" ? (
          <p role="status" className="border-accent/30 bg-accent/[0.06] mt-6 max-w-xl rounded-xl border px-4 py-3 text-small">
            Saved.
            {query.dst === "1" ? (
              <>
                {" "}
                One or more times fell on a daylight-saving change in {timezone} and were
                recorded at the nearest real instant — check the fills below.
              </>
            ) : null}
          </p>
        ) : null}

        <div className="mt-8 flex flex-wrap items-center gap-3">
          <ButtonLink href={`/app/trades/${trade.id}/edit`} variant="secondary" size="md">
            Edit trade
          </ButtonLink>
          {account ? (
            <ButtonLink href={`/app/trades?account=${account.id}`} variant="ghost" size="md">
              All trades in this account
            </ButtonLink>
          ) : null}
        </div>
      </header>

      {/* ──────────────────────────────────────────────────────────── the panels ── */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="flex flex-col gap-4 lg:col-span-8">
          <DashPanel icon={TrendingUp} title="Result" textSize="body">
            {open ? (
              <>
                <p className="text-[1.0625rem] leading-snug">Still open — no result yet.</p>
                <p className="text-muted mt-2.5 max-w-prose text-body">
                  {formatQuantity(trade.remainingQuantity)} {trade.quantityUnit} of this position are still
                  on. Vertsai records realised P&amp;L only: it does not fetch a price to
                  mark an open position to market, so there is no figure here that would
                  move while nobody traded.
                </p>
                {trade.feesTotalMinor !== 0 ? (
                  <dl className="divide-line mt-6 divide-y">
                    <Row term="Fees charged so far" value={money(trade.feesTotalMinor)} />
                  </dl>
                ) : null}
              </>
            ) : (
              <>
                <p
                  className={cn(
                    "text-[2rem] leading-none font-light tabular-nums",
                    trade.netPnlMinor!==null&&trade.netPnlMinor > 0 && "text-accent",
                  )}
                >
                  {pnl(trade.netPnlMinor)}
                </p>
                <p className="text-faint mt-2.5 text-body">
                  {trade.netPnlMinor===null?"Individual result unavailable":trade.pnlSource==="reported-independent"?"Net P&L: Reported by broker":"Net realised P&L"}, in {trade.currency}.
                </p>

                <dl className="divide-line mt-7 divide-y">
                  <Row term="Gross P&L" value={pnl(trade.grossPnlMinor)} />
                  <Row term="Commission (from fills)" value={money(trade.commissionMinor)} />
                  <Row term="Other fees" value={money(trade.otherFeesMinor)} />
                  <Row term="Total fees" value={money(trade.feesTotalMinor)} />
                  {trade.reportedNetPnlMinor !== null ? (
                    <Row
                      term="Broker's own figure"
                      value={pnl(trade.reportedNetPnlMinor)}
                    />
                  ) : null}
                  {/*
                    * Shown only where it changed the answer. An adjustment of zero is every
                    * manual trade and most imported ones, and a row saying so on all of them
                    * would be noise standing in for information.
                    */}
                  {trade.pnlAdjustmentMinor !== null&&trade.pnlAdjustmentMinor !== 0 ? (
                    <Row
                      term="Source precision adjustment"
                      value={pnl(trade.pnlAdjustmentMinor)}
                    />
                  ) : null}
                </dl>

                <p className="text-faint mt-6 max-w-prose text-body">
                  {trade.pnlSource === "reported"&&trade.netPnlMinor!==null&&trade.pnlAdjustmentMinor!==null ? (
                    <>
                      Realised P&amp;L is the figure the source reported. Its export rounds
                      prices, so the fills below come to{" "}
                      {pnl(trade.netPnlMinor - trade.pnlAdjustmentMinor)} — a difference small
                      enough to be that rounding and nothing else.{" "}
                    </>
                  ) : (
                    <>
                      {trade.pnlSource==="reported-independent"?"The broker’s authoritative report is independent of calculated gross; missing costs are not inferred.":trade.netPnlMinor===null?"The available fills establish gross P&L. Individual net requires complete costs or an authoritative individual report.":`Derived from the fills below by ${trade.pnlMethod.replace("-", " ")}.`}{" "}
                    </>
                  )}
                  {CAPITAL_NOTE[trade.capitalKind]}
                </p>
              </>
            )}
            {trade.financial?<TradeFinancialEvidence trade={trade} group={financialGroup} groupUnavailable={financialGroupUnavailable}/>:null}
            {trade.financial?.version===3?<TradeEnrichmentHistory trade={trade} history={enrichmentHistory}/>:null}
          </DashPanel>

          <DashPanel icon={ListTree} title="Fills" textSize="body">
            {/*
             * Both units, on the one page where the difference is visible: the table
             * below is a list of executions, and all of them are this single trade.
             *
             * One trade is a fact here rather than a count. deriveTrade refuses a set of
             * fills that sells through zero and opens the other way, so a stored trade
             * cannot contain two — splitExecutionsOnFlip is what separates them before
             * anything is ever saved.
             */}
            <p className="text-faint mb-4 text-small">
              {describeTradeVolume(1, trade.executions.length)}
              {trade.executions.length > 1
                ? " — scaling in or out does not make a second trade."
                : ""}
            </p>

            <div className="-mx-5 overflow-x-auto sm:-mx-6">
              <table className="w-full min-w-[40rem] border-collapse text-small">
                <thead>
                  <tr className="border-line border-b">
                    <th scope="col" className="label text-faint px-5 pb-3 text-left sm:px-6">Side</th>
                    <th scope="col" className="label text-faint px-5 pb-3 text-right">Size</th>
                    <th scope="col" className="label text-faint px-5 pb-3 text-right">Price</th>
                    <th scope="col" className="label text-faint px-5 pb-3 text-left">When ({timezone})</th>
                    <th scope="col" className="label text-faint px-5 pb-3 text-right sm:px-6">Fee</th>
                  </tr>
                </thead>
                <tbody className="divide-line divide-y">
                  {trade.executions.map((execution) => {
                    const local = localFieldsOf(execution.at, timezone);
                    return (
                      <tr key={`${execution.sequence}-${execution.at}`}>
                        <td className="px-5 py-3 sm:px-6">
                          {execution.side === "buy" ? "Buy" : "Sell"}
                        </td>
                        <td className="px-5 py-3 text-right tabular-nums">{formatQuantity(execution.quantity)}</td>
                        <td className="px-5 py-3 text-right tabular-nums">{formatPrice(execution.price, trade.market, trade.instrument)}</td>
                        <td className="px-5 py-3 whitespace-nowrap">
                          {local.date} {local.time}
                        </td>
                        <td className="px-5 py-3 text-right tabular-nums sm:px-6">
                          {execution.feeMinor === 0
                            ? "—"
                            : money(execution.feeMinor)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <p className="text-faint mt-6 max-w-prose text-body">
              Ordered by the instant each one happened. These are the trade — everything
              above is read off them, and changing one changes every figure that follows.
            </p>
          </DashPanel>

          {/*
           * Screenshots sit below the fills and above the notes: after the record of
           * what happened, beside the record of what the trader was thinking. They are
           * deliberately not in the Result panel — nothing here is financial, and a
           * chart next to a P&L figure starts to look like a justification for it.
           */}
          <DashPanel icon={Images} title="Charts &amp; screenshots" textSize="body">
            {screenshots.length === 0 ? (
              <p className="text-[1.0625rem] leading-snug">No screenshots yet.</p>
            ) : null}
            {screenshots.length === 0 ? (
              <p className="text-muted mt-2.5 mb-1 max-w-prose text-body">
                The chart before you took it, the fill, the review afterwards. Whatever
                you would want to see again when this trade comes back to you months from
                now.
              </p>
            ) : null}

            <TradeScreenshots
              tradeId={trade.id}
              screenshots={screenshots.map((screenshot) => ({
                id: screenshot.id,
                width: screenshot.width,
                height: screenshot.height,
                byteSize: screenshot.byteSize,
                contentType: screenshot.contentType,
                originalFilename: screenshot.originalFilename,
                previewUrl: previews.get(screenshot.id) ?? null,
              }))}
              actions={{
                reserve: reserveScreenshotAction,
                finalize: finalizeScreenshotAction,
                abandon: abandonScreenshotAction,
                remove: deleteScreenshotAction,
                signOriginal: signScreenshotOriginalAction,
              }}
            />
          </DashPanel>

          {/*
           * Always rendered now, with or without a note — a card that only appeared once
           * a note existed gave a trader nowhere to write their first one, which is
           * exactly when they most want to.
           */}
          <TradeNoteCard
            tradeId={trade.id}
            note={trade.journal.notes}
            saveNote={updateTradeNoteAction}
          />

          {/*
            * Below the notes, where the trader is already writing about this trade, and
            * after the fills and screenshots they would want to look at first. The
            * wording follows the trade's own playbook link — a trade with no setup is
            * asked about its plan instead, and is not asked to acquire one.
            */}
          <TradeReview
            tradeId={trade.id}
            review={review}
            hasSetup={trade.setup !== null}
            unavailable={reviewUnavailable}
            saveReview={saveTradeReviewAction}
          />
        </div>

        <div className="flex flex-col gap-4 lg:col-span-4">
          {/*
            * The way into the review, at the top of the column.
            *
            * Its own card rather than a line inside Setup: reviewing a trade is not a
            * fact about which playbook entry it was, and burying the action in a panel
            * about something else is how it goes unnoticed. The panel it opens is still
            * the only one — this scrolls to it and, when there is nothing written yet,
            * opens it.
            */}
          {reviewUnavailable ? null : <TradeReviewCta reviewed={review !== null} />}

          {/* Talking it through with their coach, beside reviewing it: the same subject, a conversation instead of a form. */}
          {coach ? <TradeCoachEntry tradeId={trade.id} coachName={coach.displayName} portrait={<CoachPortrait coach={coach} size={36} />} /> : null}

          {/*
            * What this trade was supposed to be.
            *
            * Above Position because it is the one thing on this page that is not a
            * consequence of the fills — and small, because the trade is still the
            * subject. Changing it is the Edit trade button, the same as every other
            * field: a second way to write the same record is a second way to be wrong
            * about it.
            */}
          <DashPanel icon={BookOpen} title="Setup" textSize="body">
            {trade.setup === null ? (
              <p className="text-faint text-body">
                No setup assigned. Not every trade is a playbook trade, and saying so is
                worth more than filing it under something it was not.
              </p>
            ) : setupRevision === null ? (
              /*
               * Linked, but the setup is unreadable or gone. Permanent deletion refuses
               * while trades reference a setup, so this is a corrupt record rather than
               * an ordinary state — and the link is still shown, because it is still
               * what the trader said at the time.
               */
              <p className="text-faint text-body">
                This trade is filed under a setup revision that can no longer be read.
              </p>
            ) : (
              <>
                {setup ? (
                  <Link
                    href={`/app/playbook/${setup.id}`}
                    className="hover:text-accent block text-body transition-colors duration-150"
                  >
                    {setupRevision.name}
                  </Link>
                ) : (
                  <p className="text-body">{setupRevision.name}</p>
                )}
                <p className="text-muted mt-1 text-small">{describeSetup(setupRevision)}</p>

                {setup?.status === "archived" ? (
                  <p className="label border-line text-faint mt-3 inline-block rounded-full border px-2.5 py-1">
                    Archived
                  </p>
                ) : null}

                {setup === null ? (
                  <p className="text-faint mt-4 text-small">
                    The historical definition is preserved, but the current setup can no
                    longer be opened.
                  </p>
                ) : null}

                {/*
                  * The whole of the revision affordance. It says the definition moved,
                  * not how — reconstructing the difference is a Phase 3C screen, and a
                  * revision number on its own tells a trader nothing.
                  */}
                {setup && setup.revision !== trade.setup.revision ? (
                  <p className="text-faint mt-4 text-small">
                    This setup has been edited since this trade was filed under it. The
                    version in force at the time is kept.
                  </p>
                ) : null}
              </>
            )}
          </DashPanel>

          <DashPanel icon={Scale} title="Position" textSize="body">
            <dl className="divide-line divide-y">
              <Row term="Direction" value={trade.direction === "long" ? "Long" : "Short"} />
              <Row term="Status" value={open ? "Open" : "Closed"} />
              <Row term="Size" value={`${formatQuantity(trade.quantity)} ${trade.quantityUnit}`} />
              <Row
                term="Still open"
                value={`${formatQuantity(trade.remainingQuantity)} ${trade.quantityUnit}`}
              />
              <Row
                term="Average entry"
                value={formatPrice(trade.avgEntry, trade.market, trade.instrument)}
              />
              <Row
                term="Average exit"
                value={
                  trade.avgExit === null
                    ? "—"
                    : formatPrice(trade.avgExit, trade.market, trade.instrument)
                }
              />
              <Row term="Opened" value={`${opened.date} ${opened.time}`} />
              <Row term="Closed" value={closed ? `${closed.date} ${closed.time}` : "—"} />
              <Row term="Trading day" value={trade.tradingDay} />
              <Row term="Opened on day" value={trade.openTradingDay} />
            </dl>

            <p className="text-faint mt-6 text-body">
              Days are computed in {timezone}
              {account ? `, whose trading day starts at ${formatDayBoundary(account.dayBoundaryMinutes)}` : ""}.
            </p>
          </DashPanel>

          <DashPanel icon={Package} title={MARKET_SPECS[trade.market].label} textSize="body">
            {instrumentRows(trade.instrument).length > 0 ? (
              <dl className="divide-line divide-y">
                {instrumentRows(trade.instrument).map((row) => (
                  <Row key={row.term} term={row.term} value={row.value} />
                ))}
              </dl>
            ) : (
              <p className="text-muted max-w-prose text-body">
                {MARKET_SPECS[trade.market].summary} One unit of price movement is worth
                one unit of {trade.currency} per {trade.quantityUnit.replace(/s$/, "")},
                so there is nothing further to record.
              </p>
            )}
          </DashPanel>

          <DashPanel icon={CornerDownRight} title="Record" textSize="body">
            <dl className="divide-line divide-y">
              <Row
                term="Account"
                value={
                  account ? (
                    <Link
                      href={`/app/accounts/${account.id}`}
                      className="hover:text-accent transition-colors duration-150"
                    >
                      {accountDisplayName(account)}
                    </Link>
                  ) : (
                    trade.accountId
                  )
                }
              />
              <Row term="Kind of money" value={CAPITAL_LABEL[trade.capitalKind]} />
              <Row term="Currency" value={trade.currency} />
              <Row term="Entered" value={trade.source === "import" ? "Imported" : "By hand"} />
              {trade.importId ? <Row term="Import" value={trade.importId} /> : null}
              <Row term="Grouping" value={GROUPING_LABEL[trade.grouping.strategy]} />
              <Row term="P&L basis" value={trade.pnlSource === "derived" ? "Derived from fills" : "Reported"} />
              <Row term="Created" value={trade.createdAt.slice(0, 16).replace("T", " ")} />
              <Row term="Last edited" value={trade.updatedAt.slice(0, 16).replace("T", " ")} />
              <Row term="Revision" value={String(trade.revision)} />
            </dl>
          </DashPanel>
        </div>
      </div>

      {/* ───────────────────────────────────────────────────────────── deletion ── */}
      <div className="border-line mt-10 border-t pt-8">
        <SectionLabel as="p" tone="faint">
          Remove this trade
        </SectionLabel>
        <p className="text-muted mt-3 mb-5 max-w-xl text-small">
          Editing keeps the record and its history. Deleting takes the trade, its fills
          and its screenshots out of Vertsai for good — including out of every figure
          they currently contribute to. There is no recovery.
        </p>
        <DeleteTradeForm tradeId={trade.id} summary={summary} action={deleteTradeAction} />
      </div>
    </div>
  );
}

const CAPITAL_LABEL = {
  cash: "Your own capital",
  funded: "A firm's capital, live",
  evaluation: "A firm's capital, on test",
} as const;

const CAPITAL_NOTE = {
  cash: "This is your own money.",
  funded: "This is a funded account, so it counts toward earnings.",
  evaluation: "This is an evaluation, so it is explicitly not earnings.",
} as const;

const GROUPING_LABEL = {
  manual: "Grouped by hand",
  "flat-to-flat": "Grouped flat to flat",
} as const;
