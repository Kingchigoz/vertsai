import {readFileSync} from "node:fs";
import type {ImportProviderPresetId} from "../../lib/trading/import/provider-presets.ts";
import {phase6PresetSource,phase6Source} from "./import-phase-6.ts";

/** Successor to the locked phase6PresetSource for the 4-preset catalog (King approved tradovate/fills, 2026-10-16).
 * F6-01.01 and tests/helpers/import-phase-6.ts stay byte-identical as phase 6 evidence;
 * see .agent/import-integration-successor/history/superseded-v4.json. */
export function phase6SuccessorPresetSource(presetId: ImportProviderPresetId) {
  if (presetId === "tradovate/fills") return phase6Source(readFileSync(new URL("../fixtures/import-tradovate-fills.csv", import.meta.url), "utf8"));
  return phase6PresetSource(presetId);
}
