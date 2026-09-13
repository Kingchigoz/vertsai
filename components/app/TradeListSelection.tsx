"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Trash2, X } from "lucide-react";

import { TradeTable, type TradeTableSetups } from "@/components/app/TradeTable";
import type { TradingAccount } from "@/lib/trading/accounts";
import type { Trade } from "@/lib/trading/trades";
import {
  deleteActionLabel,
  describeSelection,
  selectAllOnPage,
  selectionOnPage,
  toggleSelection,
} from "@/lib/trade-row";

/**
 * Selecting trades on the list, and removing them from there.
 *
 * Deleting a trade used to mean opening it first. That is the right amount of ceremony
 * for one trade and the wrong amount for five, so the list grew a checkbox — and
 * nothing else. In its resting state the table looks exactly as it did: no delete
 * button beside every row, no toolbar hanging over an empty selection.
 *
 * ─── The deletion is the same deletion ─────────────────────────────────────────────
 *
 * This offers no shortcut. The server action walks the selected ids through the same
 * routine the button on a trade's own page calls, one at a time, each with its own
 * ownership check and its own screenshot cascade. The browser sends a list of ids and
 * is told what happened to each; it does not get to delete anything itself, and it
 * cannot fan out a burst of parallel writes.
 *
 * ─── Partial failure is reported, never averaged ───────────────────────────────────
 *
 * Deleting five trades is five operations and some of them can fail. What comes back is
 * a list of what went and a list of what did not, with reasons. The ones that failed
 * stay selected so a retry is one click, and the summary says plainly how many survived
 * rather than declaring success over a job that half worked.
 */
export function TradeListSelection({
  trades,
  accounts,
  setups,
  deleteTrades,
}: {
  trades: Trade[];
  accounts: Map<string, TradingAccount>;
  setups?: TradeTableSetups;
  deleteTrades: (
    tradeIds: string[],
  ) => Promise<{ deleted: string[]; failed: { id: string; message: string }[] }>;
}) {
  const router = useRouter();
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  /*
   * A selection only ever means trades on the page in front of the trader. Filtering
   * against what is rendered means a page change cannot leave an invisible trade
   * checked, and "select all" can never reach something nobody has seen.
   */
  const pageIds = useMemo(() => trades.map((trade) => trade.id), [trades]);
  const selectedIds = useMemo(() => selectionOnPage(pageIds, selected), [pageIds, selected]);
  const visible = useMemo(
    () => selectedIds.map((id) => trades.find((trade) => trade.id === id)!),
    [selectedIds, trades],
  );
  const count = selectedIds.length;

  const toggle = (tradeId: string, isSelected: boolean) =>
    setSelected((current) => toggleSelection(current, tradeId, isSelected));

  const toggleAll = (isSelected: boolean) => setSelected(selectAllOnPage(pageIds, isSelected));

  const clear = () => {
    setSelected(new Set());
    setConfirming(false);
    setError(null);
  };

  const confirmDelete = () => {
    if (pending || count === 0) return;
    setError(null);

    startTransition(async () => {
      const ids = selectedIds;
      const result = await deleteTrades(ids);

      if (result.failed.length > 0) {
        // Keep exactly what did not go, so retrying does not re-attempt what already did.
        setSelected(new Set(result.failed.map((failure) => failure.id)));
        setConfirming(false);
        setError(
          result.deleted.length > 0
            ? `${result.deleted.length} of ${ids.length} deleted. ${result.failed.length} could not be removed and ${result.failed.length === 1 ? "is" : "are"} still selected — ${result.failed[0].message}`
            : result.failed[0].message,
        );
      } else {
        clear();
      }

      // Either way the list is refetched, so what is on screen is what actually exists.
      router.refresh();
    });
  };

  const only = count === 1 ? visible[0] : null;

  return (
    <>
      {/*
       * Present only when something is selected. A permanently visible action bar over
       * a table with nothing checked is a row of controls that do nothing.
       */}
      {count > 0 ? (
        <div className="border-accent/30 bg-accent/[0.06] mb-4 rounded-xl border px-4 py-3">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
            <span className="text-small font-medium">{describeSelection(count)}</span>

            <span className="flex-1" />

            <button
              type="button"
              onClick={() => setConfirming(true)}
              disabled={pending}
              className="border-line-strong text-text hover:bg-surface inline-flex items-center gap-2 rounded-full border px-4 py-1.5 text-small transition-colors duration-150 disabled:opacity-50"
            >
              <Trash2 className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              {deleteActionLabel(count)}
            </button>

            <button
              type="button"
              onClick={clear}
              disabled={pending}
              className="text-muted hover:text-text inline-flex items-center gap-1.5 text-small transition-colors duration-150 disabled:opacity-50"
            >
              <X className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              Clear
            </button>
          </div>

          {confirming ? (
            <div className="border-line mt-3 border-t pt-3">
              <p className="text-small">
                {only ? (
                  <>
                    Permanently delete the {only.direction} {only.symbol} trade from{" "}
                    {only.tradingDay}?
                  </>
                ) : (
                  <>Permanently delete {count} trades?</>
                )}{" "}
                <span className="text-muted">
                  {count === 1 ? "Its fills, its screenshots" : "Their fills, their screenshots"}{" "}
                  and everything {count === 1 ? "it contributes" : "they contribute"} to your
                  figures {count === 1 ? "goes" : "go"} with{" "}
                  {count === 1 ? "it" : "them"}. There is no undo and no recovery.
                </span>
              </p>

              <div className="mt-3 flex flex-wrap items-center gap-4">
                <button
                  type="button"
                  onClick={confirmDelete}
                  disabled={pending}
                  className="border-error/50 text-text hover:bg-error/10 rounded-full border px-4 py-1.5 text-small transition-colors duration-150 disabled:opacity-50"
                >
                  {pending
                    ? "Deleting…"
                    : count === 1
                      ? "Delete permanently"
                      : `Delete ${count} permanently`}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirming(false)}
                  disabled={pending}
                  className="text-muted hover:text-text text-small transition-colors duration-150 disabled:opacity-50"
                >
                  Keep {count === 1 ? "it" : "them"}
                </button>
              </div>
            </div>
          ) : null}

          {error ? (
            <p role="alert" className="text-error border-line mt-3 border-t pt-3 text-small">
              {error}
            </p>
          ) : null}
        </div>
      ) : null}

      <TradeTable
        trades={trades}
        accounts={accounts}
        setups={setups}
        selection={{ selected, onToggle: toggle, onToggleAll: toggleAll }}
      />
    </>
  );
}
