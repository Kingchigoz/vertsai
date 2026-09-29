/* Relative, like lib/trading's own imports, so the node test runner can load this file. */
import { formatCapital, formatMoney } from "../../../../lib/trading/money.ts";

/**
 * The Maximum loss row in Evaluation Progress, read as the allowance USED.
 *
 * The red bar fills towards removal, so it may only ever mean how much of the configured
 * maximum loss the realised balance has given away: empty at or above the opening balance,
 * full at the configured floor, and full (with the amount beyond it) once the floor is
 * breached. A "remaining" share was tried and rejected: for a profitable account it passes
 * 100%, which no bar can draw honestly, and a full red bar then reads as a breached limit.
 *
 * Nothing here calculates a rule. It is handed the page's existing figures: usedOfCushion
 * (the share used), realisedCushion's result, the configured maximum loss, and the floor
 * ruleLevels already draws on the equity curve.
 */
export function maxLossLine({
  usedOfCushion,
  cushion,
  maxLossMinor,
  floorMinor,
  currency,
}: {
  usedOfCushion: number | undefined;
  cushion: { remaining: { minor: number }; exceeded: boolean } | null;
  maxLossMinor: number | null;
  floorMinor: number | null;
  currency: string;
}): { share: number; line: string } | null {
  if (usedOfCushion === undefined || cushion === null || maxLossMinor === null || maxLossMinor <= 0) {
    return null;
  }

  const money = (minor: number) => formatMoney({ minor, currency });
  const floor = floorMinor === null ? "" : ` · Floor ${formatCapital({ minor: floorMinor, currency })}`;

  if (cushion.exceeded) {
    return { share: 1, line: `${money(cushion.remaining.minor)} beyond limit (100%)${floor}` };
  }

  /* The allowance given away: none while the cushion is at or above the whole limit. */
  const usedMinor = Math.max(maxLossMinor - cushion.remaining.minor, 0);
  return {
    share: usedOfCushion,
    line: `${money(usedMinor)} used (${Math.round(usedOfCushion * 100)}%)${floor}`,
  };
}
