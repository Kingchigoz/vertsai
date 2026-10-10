/**
 * The V1 investigations, in the order the orchestrator considers them. Six families, eleven
 * detectors: deliberately few, each answering one question a trader would want answered.
 */

import { afterLoss, sessionDepth } from "./behaviour.ts";
import { dayAfterRed, greenRun, lossConcentration } from "./consistency.ts";
import { directionEdge, symbolEdge } from "./instrument.ts";
import { recentShift } from "./performance-shift.ts";
import { setupEdge } from "./setup.ts";
import type { Detector } from "./shared.ts";
import { hourPattern, weekdayPattern } from "./timing.ts";

export const DETECTORS: readonly Detector[] = [
  recentShift,
  afterLoss,
  sessionDepth,
  setupEdge,
  weekdayPattern,
  hourPattern,
  symbolEdge,
  directionEdge,
  lossConcentration,
  greenRun,
  dayAfterRed,
];
