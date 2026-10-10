/**
 * The stored Insights document, read back defensively. It is only ever written by the server
 * (lib/insights/store), but a document that does not have the shape this version writes (an
 * older engine, a partial write) is treated as absent and recomputed, never trusted.
 */

import type { InsightSummary, InsightsInterpretation, InsightsReport } from "./types.ts";
import { DETECTORS } from "./detectors/index.ts";

/** The checks that measure results: none of them may have run where an analysed result is unknown. */
const MEASURES_RESULTS = new Set(DETECTORS.filter((d) => d.requires === "result").map((d) => d.id));

export interface StoredInsights {
  report: InsightsReport;
  interpretation: InsightsInterpretation | null;
  /** Whether a report existed for this scope before this one: what makes a finding "new". */
  hadPrevious: boolean;
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

function readSummary(value: unknown): InsightSummary | null {
  if (!isObject(value) || typeof value.text !== "string" || !Array.isArray(value.uses) || !isObject(value.accounts)) return null;
  const accounts: Record<string, string> = {};
  for (const [letter, id] of Object.entries(value.accounts)) if (typeof id === "string") accounts[letter] = id;
  return { text: value.text, uses: value.uses.filter((id): id is string => typeof id === "string"), accounts };
}

function readInterpretation(value: unknown): InsightsInterpretation | null {
  if (!isObject(value)) return null;
  if (typeof value.version !== "string" || typeof value.at !== "string") return null;
  if (value.status !== "ready" && value.status !== "pending" && value.status !== "failed") return null;
  const items: InsightsInterpretation["items"] = {};
  if (isObject(value.items)) {
    for (const [id, item] of Object.entries(value.items)) {
      if (isObject(item) && typeof item.why === "string") items[id] = { why: item.why };
    }
  }
  return {
    version: value.version,
    status: value.status,
    items,
    summary: readSummary(value.summary),
    model: typeof value.model === "string" ? value.model : null,
    at: value.at,
    ...(typeof value.leaseUntil === "string" ? { leaseUntil: value.leaseUntil } : {}),
    ...(typeof value.attempt === "string" ? { attempt: value.attempt } : {}),
  };
}

export function readStoredInsights(data: unknown): StoredInsights | null {
  if (!isObject(data) || !isObject(data.report)) return null;
  const report = data.report;
  if (typeof report.engineVersion !== "number" || typeof report.datasetVersion !== "string" || !Array.isArray(report.insights) || !isObject(report.coverage) || typeof report.status !== "string") return null;
  const coverage = report.coverage;
  if (coverage.financialOutcomes !== undefined) {
    const f = coverage.financialOutcomes;
    if (!isObject(f) || !["complete", "incomplete", "unavailable"].includes(String(f.status)) || typeof f.dataComplete !== "boolean" || ![f.closedTrades, f.knownIndividualOutcomes, f.unknownIndividualOutcomes].every(n => typeof n === "number" && Number.isSafeInteger(n) && n >= 0) || (f.knownIndividualOutcomes as number) + (f.unknownIndividualOutcomes as number) !== f.closedTrades || f.closedTrades !== coverage.trades || (f.status === "complete") !== (f.dataComplete && f.unknownIndividualOutcomes === 0)) return null;
    if (report.engineVersion < 8) return null;
    /*
     * With results missing, no check that measures results can have run on this scope's own
     * trades: no insight found here (an account's own, or across the trader's trading) may rest on
     * one. Findings an All accounts report shows from its accounts were each judged on that account.
     */
    const ownScope = (i: Record<string, unknown>) => isObject(i.origin) && i.origin.kind === "trader" || isObject(report.scope) && report.scope.kind === "account";
    if (f.unknownIndividualOutcomes !== 0 && report.insights.some((i) => isObject(i) && ownScope(i) && MEASURES_RESULTS.has(String(i.detector)))) return null;
  }
  /* The retired report-wide state (engine 8): recomputed into per-check withholding, never shown. */
  if (report.status === "financial-unavailable") return null;
  return {
    report: report as unknown as InsightsReport,
    interpretation: readInterpretation(data.interpretation),
    hadPrevious: data.hadPrevious === true,
  };
}
