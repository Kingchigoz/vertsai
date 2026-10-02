import { splitExecutionsOnFlip } from "../trade-derivation.ts";
import { executionFingerprints, type Execution } from "../executions.ts";
import type { Market } from "../markets.ts";
import type { SourceCapabilities, SourceExecution } from "./source.ts";
import { sourceEventIdentities, type SourceEventIdentity } from "./event-identity.ts";
import { tradeIdForImportedTrade } from "./identity.ts";

/**
 * Normalized fills to the trades they actually were.
 *
 * ─── What this module does, and what it deliberately reuses ────────────────────────
 *
 * Almost nothing. The hard part — walking a stream of fills, tracking signed position,
 * cutting wherever it returns to flat, splitting a fill that crosses through zero and
 * apportioning its fee so the total stays exact — already exists as
 * splitExecutionsOnFlip, and has since before there was an importer. Writing a second
 * one here would be writing a second answer to the same financial question.
 *
 * So this adds exactly two things the existing engine does not do:
 *
 *   1. Grouping by symbol. The splitter assumes one instrument's fills; a file holds
 *      many, interleaved.
 *   2. Ordering. A source's own sequence is carried through, so two fills in the same
 *      second are separated by the order the file had them in rather than by chance.
 *
 * ─── Flat to flat, because the domain says so ──────────────────────────────────────
 *
 * A trade boundary is not a convention this importer invented. deriveTrade refuses a
 * set of fills that crosses zero, on the grounds that a blended average across a
 * position that reversed describes nothing. Reconstruction cuts where the domain would
 * otherwise refuse, which is why the result is always something the Trade model accepts.
 */

/** One reconstructed position: the fills that opened and closed it, in order. */
export interface ReconstructedTrade {
  tradeId: string;
  sourceIdentities: SourceEventIdentity[];
  symbol: string;
  executions: Execution[];
  /** The fingerprints of those fills, in the same order. */
  fingerprints: string[];
  /** Lines in the source file, so a preview can point back at them. */
  lines: number[];
  /**
   * The source's complete realised figure for this trade, net of fees. Null if incomplete
   * or if any contributing row cannot be safely allocated.
   *
   * Each source row counts once across the whole file. A row split by a flip is shared
   * between the two trades it touched rather than counted in both — see allocateReported.
   */
  reportedNetPnlMinor: number | null;
  reportedUnavailable?: "incomplete-report" | "unsupported-allocation";
}

export type ReconstructionFailure = {
  symbol: string;
  reason: "invalid-executions";
  issues: { index: number; field: string; message: string }[];
};

export interface Reconstruction {
  trades: ReconstructedTrade[];
  failures: ReconstructionFailure[];
}

/**
 * Turns a file's worth of normalized fills into candidate trades.
 *
 * `accountId` is needed only to fingerprint, which is scoped to an account on purpose:
 * the same fill imported into two different accounts is two different facts.
 *
 * `capabilities` is the source's own declaration of what its reported figures mean. It
 * is required rather than defaulted so that no caller can reconstruct a file without
 * saying which source it came from.
 */
export function reconstruct(
  executions: readonly SourceExecution[],
  accountId: string,
  market: Market,
  capabilities: Pick<SourceCapabilities, "reportedPnlSplit">,
): Reconstruction {
  const trades: ReconstructedTrade[] = [];
  const failures: ReconstructionFailure[] = [];
  const identities = sourceEventIdentities(executions, market);
  const occurrences = new Map<string, number>();

  for (const [symbol, fills] of groupBySymbol(executions)) {
    /*
     * Sorted by the source's own sequence, not by timestamp. parseExecutions inside the
     * splitter sorts by (instant, sequence) afterwards, so a tie in the clock falls back
     * to the order the file actually had — which is the only evidence there is.
     */
    const ordered = [...fills].sort((a, b) => a.sequence - b.sequence);
    const bySequence = new Map(ordered.map((row) => [row.sequence, row]));
    const asExecutions = ordered.map(toExecution);

    const split = splitExecutionsOnFlip(asExecutions, market);
    if (!split.ok) {
      failures.push({
        symbol,
        reason: "invalid-executions",
        issues: split.issues.map((issue) => ({ ...issue, field: String(issue.field) })),
      });
      continue;
    }

    const reported = allocateReported(ordered, split.groups, capabilities.reportedPnlSplit);

    for (const [groupIndex, group] of split.groups.entries()) {
      /*
       * Fingerprinted per trade, which is also the scope repeats are numbered in. Two
       * identical fills inside one position are told apart; two in separate positions
       * cannot collide, because a position would have to close and reopen inside the
       * same second for their content to match.
       */
      const fingerprints = executionFingerprints(accountId, symbol, group);
      const baseId = tradeIdForImportedTrade(fingerprints);
      const occurrence = occurrences.get(baseId) ?? 0;
      occurrences.set(baseId, occurrence + 1);
      const sourceRows = group.map((execution) => bySequence.get(execution.sequence)!);
      const lines = sourceRows.map((row) => row.line);

      trades.push({
        tradeId: tradeIdForImportedTrade(fingerprints, occurrence),
        sourceIdentities: group.map((e) => identities.get(e.sequence)!),
        symbol,
        executions: group.map((execution, index) => ({
          ...execution,
          fingerprint: fingerprints[index]!,
        })),
        fingerprints,
        lines,
        reportedNetPnlMinor: reported[groupIndex]!,
        ...(reported[groupIndex] === null && sourceRows.some((row) => row.reportedPnlMinor !== null)
          ? { reportedUnavailable: sourceRows.some((row) => row.reportedPnlMinor === null)
              ? "incomplete-report" as const : "unsupported-allocation" as const }
          : {}),
      });
    }
  }

  /* Oldest first, so a preview reads the way a trading day did. */
  trades.sort((a, b) => firstInstant(a) - firstInstant(b));
  const allocations = new Map<string, string[]>();
  for (const trade of trades) for (const id of trade.sourceIdentities) {
    const key = `${id.family}:${id.occurrence}`;
    allocations.set(key, [...new Set([...(allocations.get(key) ?? []), trade.tradeId])]);
  }
  for (const trade of trades) for (const id of trade.sourceIdentities) id.allocationIds = allocations.get(`${id.family}:${id.occurrence}`)!;
  return { trades, failures };
}

function groupBySymbol(
  executions: readonly SourceExecution[],
): Map<string, SourceExecution[]> {
  const groups = new Map<string, SourceExecution[]>();
  for (const execution of executions) {
    const held = groups.get(execution.symbol);
    if (held) held.push(execution);
    else groups.set(execution.symbol, [execution]);
  }
  return groups;
}

function toExecution(source: SourceExecution): Execution {
  return {
    sequence: source.sequence,
    side: source.side,
    quantity: source.quantity,
    price: source.price,
    at: source.at,
    feeMinor: source.feeMinor,
    externalId: source.externalId,
    fingerprint: null,
  };
}

/**
 * Which source line a reconstructed fill came from.
 *
 * Matched on sequence, which survives the splitter: a fill divided across a flip keeps
 * the sequence of the row it came from, so both halves point back at the same line —
 * which is the truth, and better than inventing a line number for a half.
 */
/**
 * Each trade's share of the source's realised figures.
 *
 * ─── Why this is not a sum over the trade's lines ──────────────────────────────────
 *
 * It used to be, and that counted money twice. A row whose fill crosses through flat is
 * split into two pieces — one closing the old position, one opening the new — and both
 * pieces keep the row's line, because both came from it. Summing the reported figure of
 * every line a trade drew on therefore gave that row's whole figure to *both* trades:
 * the file's total came out doubled by the size of that row, the trade it closed carried
 * the fee of shares it never held, and the trade it opened carried a profit it never
 * made. Because a source with rounded prices is allowed to have its figure adopted when
 * the two are close, the first of those errors did not stay a label — it was stored.
 *
 * ─── What a row's figure is, and so how it divides ─────────────────────────────────
 *
 * That depends on the source, so the source declares it (reportedPnlSplit) and this
 * never assumes it. For the one source verified so far the figure is per row, realised,
 * and net of that row's fee — every opening row in a real export reported exactly minus
 * its own fee, and every closing row its realised gross less its own fee.
 *
 * Realised P&L can only arise on the quantity a row *closes*. So when a row is split
 * under that declaration:
 *
 *   - the opening piece realised nothing, and its share is exactly minus the fee it was
 *     apportioned — no more is known about it, and no more is claimed;
 *   - the closing piece takes the rest of the row's figure, which is everything the row
 *     realised less the part of the fee that belongs to it.
 *
 * The two shares add back to the row's figure exactly, and the fee side of the split
 * mirrors the fee apportionment splitExecutionsOnFlip already made, so a trade's reported
 * figure and its own fees are drawn from the same division of the same row.
 *
 * A source that has not declared a division gets none guessed: every trade a split row
 * touched carries no reported figure, because a sum missing one row's share would read as
 * a disagreement with Vertsai's own arithmetic, or be adopted as a correction.
 *
 * A row with no figure contributes nothing to either piece: a share is never invented
 * from a fee for a row the source said nothing about. Any missing contribution withholds
 * the trade's entire reported total, which is a different thing from a known zero.
 *
 * Returned in the same order as `groups`.
 */
function allocateReported(
  source: readonly SourceExecution[],
  groups: readonly Execution[][],
  division: SourceCapabilities["reportedPnlSplit"],
): (number | null)[] {
  /* Every piece of every row, in the order the groups run. A single fill can cross zero
   * only once, so a row has one piece, or two — closing, then opening. */
  const pieces = new Map<number, { group: number; feeMinor: number }[]>();
  groups.forEach((group, index) => {
    for (const execution of group) {
      const held = pieces.get(execution.sequence);
      const piece = { group: index, feeMinor: execution.feeMinor };
      if (held) held.push(piece);
      else pieces.set(execution.sequence, [piece]);
    }
  });

  const bySequence = new Map(source.map((row) => [row.sequence, row]));
  const totals: (number | null)[] = groups.map(() => null);
  const withheld = new Set<number>();

  for (const [sequence, rowPieces] of pieces) {
    const figure = bySequence.get(sequence)?.reportedPnlMinor ?? null;
    if (figure === null) {
      // A subtotal is not a reported trade result and cannot justify reconciliation.
      for (const piece of rowPieces) withheld.add(piece.group);
      continue;
    }

    if (rowPieces.length > 1 && division !== "realised-net-of-row-fee") {
      for (const piece of rowPieces) withheld.add(piece.group);
      continue;
    }

    /* Every piece after the first opened a position, realised nothing, and paid its fee. */
    const [closing, ...opening] = rowPieces;
    let remainder = figure;
    for (const piece of opening) {
      const share = -piece.feeMinor;
      totals[piece.group] = (totals[piece.group] ?? 0) + share;
      remainder -= share;
    }
    totals[closing!.group] = (totals[closing!.group] ?? 0) + remainder;
  }

  return totals.map((total, index) => (withheld.has(index) ? null : total));
}

function firstInstant(trade: ReconstructedTrade): number {
  return Date.parse(trade.executions[0]?.at ?? "") || 0;
}
