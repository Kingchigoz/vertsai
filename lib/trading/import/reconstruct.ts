import { splitExecutionsOnFlip } from "../trade-derivation.ts";
import { executionFingerprints, type Execution } from "../executions.ts";
import type { Market } from "../markets.ts";
import type { SourceExecution } from "./source.ts";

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
  symbol: string;
  executions: Execution[];
  /** The fingerprints of those fills, in the same order. */
  fingerprints: string[];
  /** Lines in the source file, so a preview can point back at them. */
  lines: number[];
  /** The source's own realised figure, summed over the fills. Null when it gave none. */
  reportedNetPnlMinor: number | null;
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
 */
export function reconstruct(
  executions: readonly SourceExecution[],
  accountId: string,
  market: Market,
): Reconstruction {
  const trades: ReconstructedTrade[] = [];
  const failures: ReconstructionFailure[] = [];

  for (const [symbol, fills] of groupBySymbol(executions)) {
    /*
     * Sorted by the source's own sequence, not by timestamp. parseExecutions inside the
     * splitter sorts by (instant, sequence) afterwards, so a tie in the clock falls back
     * to the order the file actually had — which is the only evidence there is.
     */
    const ordered = [...fills].sort((a, b) => a.sequence - b.sequence);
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

    for (const group of split.groups) {
      /*
       * Fingerprinted per trade, which is also the scope repeats are numbered in. Two
       * identical fills inside one position are told apart; two in separate positions
       * cannot collide, because a position would have to close and reopen inside the
       * same second for their content to match.
       */
      const fingerprints = executionFingerprints(accountId, symbol, group);
      const lines = group.map((execution) => lineOf(ordered, execution));

      trades.push({
        symbol,
        executions: group.map((execution, index) => ({
          ...execution,
          fingerprint: fingerprints[index]!,
        })),
        fingerprints,
        lines,
        reportedNetPnlMinor: sumReported(ordered, lines),
      });
    }
  }

  /* Oldest first, so a preview reads the way a trading day did. */
  trades.sort((a, b) => firstInstant(a) - firstInstant(b));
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
function lineOf(source: readonly SourceExecution[], execution: Execution): number {
  return source.find((row) => row.sequence === execution.sequence)?.line ?? 0;
}

/**
 * The source's own realised figure for this trade.
 *
 * Summed over the distinct source rows the trade drew on, never over the fills — a fill
 * split across a flip would otherwise count its row's P&L twice. Null when the source
 * publishes none, which is a different thing from zero.
 */
function sumReported(source: readonly SourceExecution[], lines: readonly number[]): number | null {
  const rows = source.filter((row) => lines.includes(row.line));
  if (rows.length === 0 || rows.every((row) => row.reportedPnlMinor === null)) return null;
  return rows.reduce((total, row) => total + (row.reportedPnlMinor ?? 0), 0);
}

function firstInstant(trade: ReconstructedTrade): number {
  return Date.parse(trade.executions[0]?.at ?? "") || 0;
}
