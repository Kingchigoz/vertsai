"use client";
import { useEffect } from "react";
import { Button } from "@/components/ui/Button";
import { glass } from "@/components/app/import/import-glass";
import { formatMoney } from "@/lib/trading/money";
import type { ImportUiController, ImportUiState } from "@/lib/trading/import/import-ui-state";
import type { ImportPreviewDisplayTrade } from "@/lib/trading/import/session-preview-contract";

/*
 * Step 3: check before importing. The counts, a plain fee notice, the trades a page at a time
 * with arrows, and one button. Pressing "Import N trades" is the trader’s approval of exactly
 * this current preview: it records the same two acknowledgments the importer requires, then
 * approves. Nothing is added before that press.
 *
 * TODO(codex-4aj): Codex to confirm that the single import button may stand for both
 * acknowledgments (source characteristics and financial basis) as shown in the approved design.
 */
/* Times in the timezone the trader chose for the file, never this computer's own clock. */
const when = (iso: string | null, timeZone: string | null) => iso ? new Date(iso).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", ...(timeZone ? { timeZone } : {}) }) : null;
const zoneName = (timeZone: string | null) => { try { return new Intl.DateTimeFormat("en-GB", { timeZoneName: "short", ...(timeZone ? { timeZone } : {}) }).formatToParts(new Date()).find(p => p.type === "timeZoneName")?.value ?? null; } catch { return null; } };

export function PreviewStep({ controller, state, accountName, feesMapped, timeZone = null }: { controller: ImportUiController; state: ImportUiState; accountName: string; feesMapped: boolean | null; timeZone?: string | null }) {
  const preview = state.preview!, receipt = preview.receipt, snapshot = state.previewRecovery;
  const currency = snapshot?.displayCurrency, current = state.previewCurrent && typeof currency === "string";
  const eligible = current && receipt.importEligibility === "confirmable" && !!snapshot;
  const counts = snapshot?.classificationCounts;
  const page = state.previewPage;
  useEffect(() => { if (!state.previewPage && !state.busy) void controller.previewPage(0); }, [controller, state.previewPage, state.busy, preview.previewDigest]);
  const money = (minor: number | null, known: boolean) => known && minor !== null && current ? formatMoney({ minor, currency: currency! }) : null;
  /* Receipt-wide, never just the visible page: how many trades have known and unknown fees. */
  const summary = receipt.version === 2 ? receipt.financialSummary : null;
  const unknownFees = summary ? summary.unknownTotalCost : (page?.trades ?? []).filter(t => t.feesAvailability !== "known").length;
  const noFeeColumn = !!summary && summary.knownTotalCost === 0 && feesMapped === false;
  const shownDigest = preview.previewDigest;
  const blocking = preview.diagnostics.filter(d => d.severity === "blocking");
  const news = counts?.new ?? 0;

  /* One press approves exactly the preview on screen: refuse if it changed or went stale. */
  async function importTrades() {
    const now = controller.getSnapshot();
    if (now.preview?.previewDigest !== shownDigest || !now.previewCurrent) return;
    controller.acknowledge(true);
    if (receipt.version === 2) controller.acknowledgeFinancial(true);
    await controller.approve();
  }

  return <div className="min-w-0">
    <h2 className="text-[1.375rem] leading-tight font-semibold tracking-[-0.02em]">Check before importing</h2>
    <p className="text-muted mt-2 text-[0.9375rem]">Nothing is added until you import. Trades already in this account are skipped.</p>
    <dl className="mt-5 grid grid-cols-2 gap-3 md:grid-cols-4">
      {[["Trades found", receipt.counts.reconstructedTrades, ""], ["New", counts?.new ?? "…", "text-accent-ink"], ["Already imported, skipped", counts?.alreadyImported ?? "…", ""], ["Need a look", (counts?.overlapping ?? 0) + receipt.counts.rejectedEvents, ""]].map(([label, value, tone]) => <div key={label as string} className={`${glass.tile} px-5 py-4`}>
        <dd className={`text-[1.75rem] leading-tight font-semibold tracking-[-0.03em] tabular-nums ${tone}`}>{value}</dd><dt className="text-muted text-[0.8125rem]">{label}</dt>
      </div>)}
    </dl>
    {unknownFees > 0 && <p className="border-line text-muted mt-3.5 flex items-start gap-3 rounded-2xl border px-4 py-3.5 text-[0.875rem]"><span aria-hidden="true" className="bg-caution mt-[0.4375rem] size-2 shrink-0 rounded-full" /><span>{noFeeColumn ? <>This file has <b className="text-text font-medium">no fees column</b>, so fees stay unknown.</> : <>Fees are <b className="text-text font-medium">unknown for {unknownFees} of {receipt.counts.reconstructedTrades} {receipt.counts.reconstructedTrades === 1 ? "trade" : "trades"}</b>.</>} Unknown fees are never counted as zero, so some results may show as Unknown.</span></p>}
    {blocking.length > 0 && <div role="alert" className="border-line-strong mt-3.5 rounded-2xl border px-4 py-3.5 text-[0.875rem]"><p className="font-medium">Some rows need a look before importing</p><ul className="text-muted mt-2 space-y-1">{blocking.slice(0, 5).map((d, i) => <li key={i}>{d.sourceOrdinal !== null ? `Row ${d.sourceOrdinal + 1}: ` : ""}{d.message}</li>)}</ul></div>}
    {page && <div className={`${glass.tile} mt-4.5 overflow-hidden`}>
      <table className="w-full text-[0.875rem] tabular-nums max-md:block">
        <thead className="max-md:hidden"><tr className="text-faint text-[0.78rem]">{["Symbol", "Side", "Qty", `Opened and closed (${timeZone ? `${timeZone === "UTC" ? "UTC" : timeZone.split("/").pop()!.replaceAll("_", " ")} time` : zoneName(null) ?? "your time"})`, "Result", "Fees", "Status"].map((h, i) => <th key={h} scope="col" className={`border-line border-b px-4.5 py-3.5 font-medium ${i === 2 || i === 4 || i === 5 ? "text-right" : "text-left"}`}>{h}</th>)}</tr></thead>
        <tbody className="max-md:block">{page.trades.map((trade, i) => <Row key={i} trade={trade} money={money} timeZone={timeZone} />)}</tbody>
      </table>
      <div className="border-line text-muted flex items-center justify-between gap-3 border-t px-4.5 py-3 text-[0.8125rem]">
        <span>{page.trades.length ? `Page ${page.pageIndex + 1} of ${page.pageCount}` : "No trades to show"}</span>
        <div className="flex gap-1.5">
          <Arrow label="Previous trades" disabled={!!state.busy || page.pageIndex === 0} onClick={() => void controller.previewPage(page.pageIndex - 1)} d="m15 18-6-6 6-6" />
          <Arrow label="Next trades" disabled={!!state.busy || page.pageIndex + 1 >= page.pageCount} onClick={() => void controller.previewPage(page.pageIndex + 1)} d="m9 18 6-6-6-6" />
        </div>
      </div>
    </div>}
    {state.error && <p role="alert" className="border-line-strong bg-bg mt-4 rounded-xl border p-3.5 text-[0.875rem] break-words">{state.error}</p>}
    {snapshot && <dl className="border-line mt-5 grid gap-x-5 gap-y-2 rounded-2xl border p-5 text-[0.875rem] sm:grid-cols-[9.5rem_minmax(0,1fr)]">
      <dt className="text-muted">Each row</dt><dd>One fill</dd>
      <dt className="text-muted">Prices</dt><dd>{snapshot.workflowContext.sourcePrecision.pricesAreExact ? "The exact fill prices" : `Rounded to ${snapshot.workflowContext.sourcePrecision.priceScale} decimals`}</dd>
      {currency && <><dt className="text-muted">Amounts</dt><dd>{currency}</dd></>}
      {summary && <><dt className="text-muted">Fees</dt><dd>Known for {summary.knownTotalCost} of {receipt.counts.reconstructedTrades} {receipt.counts.reconstructedTrades === 1 ? "trade" : "trades"}, unknown for {summary.unknownTotalCost}</dd>
      <dt className="text-muted">Results</dt><dd>Known for {summary.knownIndividualNet} of {receipt.counts.reconstructedTrades}, unknown for {summary.unknownIndividualNet} of {receipt.counts.reconstructedTrades}</dd>
      {summary.groups > 0 && <><dt className="text-muted">Combined results</dt><dd>{summary.groups} {summary.groups === 1 ? "result in the file covers" : "results in the file cover"} several trades, {summary.knownCombinedGroups} with a known amount. They’re kept as they are, not split between trades or days{summary.unattributedGroups ? `, and ${summary.unattributedGroups} ${summary.unattributedGroups === 1 ? "has" : "have"} no date` : ""}.</dd></>}</>}
    </dl>}
    <div className="mt-6 flex flex-wrap items-center gap-4">
      <Button type="button" variant="primary" disabled={!eligible || news === 0 || !!state.busy} onClick={() => void importTrades()}>{news === 0 && counts ? "No new trades to import" : `Import ${news} ${news === 1 ? "trade" : "trades"}`}</Button>
      <button type="button" className="text-muted hover:text-text text-[0.9375rem] underline underline-offset-4 transition-colors duration-150 disabled:no-underline disabled:opacity-60" disabled={!!state.busy} onClick={() => void controller.returnToReview()}>{state.busy === "Returning to review" ? "Going back" : "Back"}</button>
      <p className="text-muted text-[0.8125rem]">Into {accountName}. Importing adds exactly the trades shown here.</p>
    </div>
  </div>;
}

function Row({ trade, money, timeZone }: { trade: ImportPreviewDisplayTrade; money: (minor: number | null, known: boolean) => string | null; timeZone: string | null }) {
  const dup = trade.classification !== "new";
  const result = money(trade.netPnlMinor, trade.netPnlAvailability === "known");
  const fees = money(trade.feesTotalMinor, trade.feesAvailability === "known");
  const side = trade.direction === "long" ? "Long" : trade.direction === "short" ? "Short" : "";
  const opened = when(trade.openedAt, timeZone), closed = when(trade.closedAt, timeZone);
  const cell = "border-line border-b px-4.5 py-3 max-md:border-0 max-md:p-0";
  return <tr className={`${dup ? "text-faint" : ""} max-md:border-line max-md:grid max-md:grid-cols-[1fr_auto] max-md:gap-x-3 max-md:gap-y-1 max-md:border-b max-md:px-4.5 max-md:py-3.5`}>
    <td className={`${cell} font-medium break-all`}>{trade.symbol}<span className="text-muted font-normal md:hidden"> {side}</span></td>
    <td className={`${cell} max-md:hidden`}>{side}</td>
    <td className={`${cell} text-right max-md:hidden`}>{trade.quantity ?? ""}</td>
    <td className={`${cell} max-md:text-muted max-md:col-span-2 max-md:row-start-2 max-md:text-[0.8125rem]`}>{opened ? `${opened}${closed ? ` to ${closed}` : ", still open"}` : ""}</td>
    <td className={`${cell} text-right ${dup || result === null ? "" : (trade.netPnlMinor ?? 0) < 0 ? "text-error" : "text-accent-ink"}`}>{result ?? <span className="text-faint">Unknown</span>}</td>
    <td className={`${cell} text-right max-md:hidden`}>{fees ?? <span className="text-faint">Unknown</span>}</td>
    <td className={`${cell} max-md:col-span-2 max-md:row-start-3`}><span className={`inline-block rounded-full px-2.5 py-0.5 text-[0.75rem] ${dup ? "border-line text-faint border" : "bg-surface-raised text-muted"}`}>{trade.classification === "new" ? "New" : trade.classification === "already-imported" ? "Already imported" : "Overlaps a trade"}</span>{trade.problem && <span className="text-caution mt-1 block text-[0.75rem]">{trade.problem}</span>}</td>
  </tr>;
}

function Arrow({ label, disabled, onClick, d }: { label: string; disabled: boolean; onClick(): void; d: string }) {
  return <button type="button" aria-label={label} disabled={disabled} onClick={onClick} className="border-line-strong text-text grid size-9 place-items-center rounded-full border disabled:opacity-35"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d={d} /></svg></button>;
}
