/**
 * The equity curve's history read, with its three outcomes kept apart.
 *
 * "Not counted" is a fact about the account: it has no published day-rollup generation, so
 * there is no history to read. "Failed" is a fact about the read: the history may well exist
 * and Firestore did not return it. Collapsing the second into the first is how a missing
 * index once told a trader with 57 recorded trades that their days had not been counted.
 *
 * No Firestore import here, so the distinction can be tested on its own.
 */
export type EquityHistoryRead<T> =
  | { status: "not-counted" }
  | { status: "failed" }
  | { status: "read"; history: T };

export async function readEquityHistory<T>(
  generation: string | null | undefined,
  read: (generation: string) => Promise<T>,
  onError: (error: unknown) => void = (error) => console.error("[account-equity] history read failed", error),
): Promise<EquityHistoryRead<T>> {
  if (!generation) return { status: "not-counted" };
  try {
    return { status: "read", history: await read(generation) };
  } catch (error) {
    onError(error);
    return { status: "failed" };
  }
}

/** What the curve says where it draws nothing. Only a read that succeeded may say "nothing". */
export function equityCurveNote(status: EquityHistoryRead<unknown>["status"], hasAnyDays: boolean): string {
  if (status === "failed") {
    return "Vertsai could not load this account's history right now, so the curve is not drawn. Your trades and figures are unaffected.";
  }
  if (status === "not-counted") {
    return "Vertsai has not counted this account's trading days yet, so there is no history to draw. It builds as you record trades.";
  }
  return hasAnyDays
    ? "No trading days fall inside this range."
    : "Nothing to draw yet. The line starts on the first day this account records a closed trade.";
}
