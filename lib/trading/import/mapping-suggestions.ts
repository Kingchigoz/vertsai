import type { CanonicalMappingTarget, MappingInput } from "./mapping-spec.ts";
import {
  decodeRetainedImportSource,
  type RetainedSourceResult,
} from "./retained-source.ts";
import {
  fingerprintSourceSchema,
  normalizeMatchingHeader,
} from "./schema-fingerprint.ts";
import { PHASE_3_WORKFLOW_LIMITS } from "./workflow-contract.ts";

export type ImportSuggestionConfidence = "strong" | "tentative";

export type ImportSuggestionAmbiguity =
  | "multiple-columns-for-target"
  | "column-matches-multiple-targets"
  | "duplicate-matching-header"
  | "no-nonempty-sample";

export interface ImportSuggestionSampleProfile {
  sampledRows: number;
  emptyCells: number;
  nonEmptyCells: number;
  decimalShapeCells: number;
  dateShapeCells: number;
  timeShapeCells: number;
  offsetTimestampShapeCells: number;
  currencyCodeShapeCells: number;
}

export type ImportSuggestionEvidence =
  | {
      kind: "header-alias";
      normalizedHeader: string;
      alias: string;
    }
  | {
      kind: "sample-profile";
      profile: ImportSuggestionSampleProfile;
    };

export interface ImportColumnSuggestion {
  id: string;
  target: CanonicalMappingTarget;
  input: Extract<MappingInput, { kind: "column" }>;
  confidence: ImportSuggestionConfidence;
  confirmationRequired: true;
  evidence: readonly ImportSuggestionEvidence[];
  ambiguities: readonly ImportSuggestionAmbiguity[];
}

export interface ImportMappingSuggestions {
  version: 1;
  structuralSchemaFingerprint: string;
  sampledRowCount: number;
  sampleComplete: boolean;
  suggestions: readonly ImportColumnSuggestion[];
  unmatchedColumnOrdinals: readonly number[];
  suppressedSuggestionCount: number;
}

interface AliasDefinition {
  target: CanonicalMappingTarget;
  aliases: readonly string[];
}

interface Candidate {
  target: CanonicalMappingTarget;
  targetOrder: number;
  ordinal: number;
  header: string;
  normalizedHeader: string;
  alias: string;
  profile: ImportSuggestionSampleProfile;
}

const aliasDefinitions: readonly AliasDefinition[] = [
  { target: "timestamp", aliases: ["timestamp", "datetime", "executiontimestamp", "executiondatetime"] },
  { target: "timestamp.date", aliases: ["date", "executiondate", "tradedate"] },
  { target: "timestamp.time", aliases: ["time", "executiontime", "tradetime"] },
  { target: "instrument.symbol", aliases: ["symbol", "ticker", "instrumentsymbol"] },
  { target: "instrument.market", aliases: ["market", "assetclass", "instrumenttype"] },
  { target: "instrument.venue", aliases: ["venue", "exchange"] },
  { target: "instrument.securityId", aliases: ["securityid", "isin"] },
  { target: "instrument.settlementCurrency", aliases: ["settlementcurrency"] },
  { target: "instrument.underlying", aliases: ["underlying", "underlyingsymbol"] },
  { target: "instrument.expiry", aliases: ["expiry", "expiration", "expirationdate"] },
  { target: "instrument.strike", aliases: ["strike", "strikeprice"] },
  { target: "instrument.optionRight", aliases: ["optionright", "putcall"] },
  { target: "instrument.multiplier", aliases: ["multiplier", "contractmultiplier"] },
  { target: "instrument.root", aliases: ["root", "rootsymbol"] },
  { target: "instrument.contractMonth", aliases: ["contractmonth"] },
  { target: "instrument.tickSize", aliases: ["ticksize"] },
  { target: "instrument.tickValue", aliases: ["tickvalue"] },
  { target: "instrument.base", aliases: ["basecurrency", "baseasset"] },
  { target: "instrument.quote", aliases: ["quotecurrency", "quoteasset"] },
  { target: "instrument.lotSize", aliases: ["lotsize"] },
  { target: "instrument.contractSize", aliases: ["contractsize"] },
  { target: "instrument.underlyingKind", aliases: ["underlyingkind"] },
  { target: "instrument.settlement", aliases: ["settlementtype"] },
  { target: "instrument.pnlModel", aliases: ["pnlmodel"] },
  { target: "action", aliases: ["action", "side", "buysell"] },
  { target: "quantity", aliases: ["quantity", "qty", "size", "volume"] },
  { target: "quantityUnit", aliases: ["quantityunit", "qtyunit"] },
  { target: "price", aliases: ["price", "executionprice", "fillprice"] },
  { target: "price.denomination", aliases: ["pricedenomination"] },
  { target: "currency", aliases: ["currency", "ccy"] },
  { target: "external.executionId", aliases: ["executionid", "execid", "fillid"] },
  { target: "external.orderId", aliases: ["orderid"] },
  { target: "external.accountRef", aliases: ["accountid", "accountref"] },
  { target: "financial.commission", aliases: ["commission", "commissions"] },
  { target: "financial.executionFee", aliases: ["executionfee", "fee", "fees"] },
  { target: "financial.otherFee", aliases: ["otherfee", "otherfees", "fee", "fees"] },
  { target: "financial.reportedGrossPnl", aliases: ["grosspnl", "grossprofitloss", "pnl", "profitloss"] },
  { target: "financial.reportedNetPnl", aliases: ["netpnl", "netprofitloss", "pnl", "profitloss"] },
] as const;

const decimalShape = /^[+-]?\d+(?:[.,]\d+)?$/;
const dateShape = /^(?:\d{4}[-/.]\d{2}[-/.]\d{2}|\d{2}[-/.]\d{2}[-/.]\d{4})$/;
const timeShape = /^\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?: [AaPp][Mm])?$/;
const offsetTimestampShape = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/;
const currencyCodeShape = /^[A-Z]{3}$/;
const textEncoder = new TextEncoder();

function profileColumn(
  rows: readonly { cells: readonly string[] }[],
  ordinal: number,
): ImportSuggestionSampleProfile {
  const profile: ImportSuggestionSampleProfile = {
    sampledRows: rows.length,
    emptyCells: 0,
    nonEmptyCells: 0,
    decimalShapeCells: 0,
    dateShapeCells: 0,
    timeShapeCells: 0,
    offsetTimestampShapeCells: 0,
    currencyCodeShapeCells: 0,
  };
  for (const row of rows) {
    const value = row.cells[ordinal]!.trim();
    if (value.length === 0) {
      profile.emptyCells += 1;
      continue;
    }
    profile.nonEmptyCells += 1;
    if (decimalShape.test(value)) profile.decimalShapeCells += 1;
    if (dateShape.test(value)) profile.dateShapeCells += 1;
    if (timeShape.test(value)) profile.timeShapeCells += 1;
    if (offsetTimestampShape.test(value)) profile.offsetTimestampShapeCells += 1;
    if (currencyCodeShape.test(value)) profile.currencyCodeShapeCells += 1;
  }
  return profile;
}

function suggestionFromCandidate(
  candidate: Candidate,
  candidatesByTarget: ReadonlyMap<CanonicalMappingTarget, readonly Candidate[]>,
  candidatesByOrdinal: ReadonlyMap<number, readonly Candidate[]>,
  normalizedHeaderCounts: ReadonlyMap<string, number>,
): ImportColumnSuggestion {
  const ambiguities: ImportSuggestionAmbiguity[] = [];
  if ((candidatesByTarget.get(candidate.target)?.length ?? 0) > 1) {
    ambiguities.push("multiple-columns-for-target");
  }
  if ((candidatesByOrdinal.get(candidate.ordinal)?.length ?? 0) > 1) {
    ambiguities.push("column-matches-multiple-targets");
  }
  if ((normalizedHeaderCounts.get(candidate.normalizedHeader) ?? 0) > 1) {
    ambiguities.push("duplicate-matching-header");
  }
  if (candidate.profile.nonEmptyCells === 0) {
    ambiguities.push("no-nonempty-sample");
  }
  return {
    id: `${candidate.target}:${candidate.ordinal}`,
    target: candidate.target,
    input: { kind: "column", ordinal: candidate.ordinal, header: candidate.header },
    confidence: ambiguities.length === 0 ? "strong" : "tentative",
    confirmationRequired: true,
    evidence: [
      {
        kind: "header-alias",
        normalizedHeader: candidate.normalizedHeader,
        alias: candidate.alias,
      },
      { kind: "sample-profile", profile: { ...candidate.profile } },
    ],
    ambiguities,
  };
}

export function suggestImportMappings(
  input: unknown,
): RetainedSourceResult<ImportMappingSuggestions> {
  try {
    const decoded = decodeRetainedImportSource(input);
    if (!decoded.ok) return decoded;
    const source = decoded.value;
    const schema = {
      version: 1 as const,
      delimiter: source.delimiter,
      columns: source.headers.map((header, ordinal) => ({ ordinal, header })),
    };
    const fingerprint = fingerprintSourceSchema(schema);
    const sampledRowCount = Math.min(source.rows.length, PHASE_3_WORKFLOW_LIMITS.inspectedRows);
    const sampledRows = source.rows.slice(0, sampledRowCount);
    const normalizedHeaders = source.headers.map(normalizeMatchingHeader);
    const normalizedHeaderCounts = new Map<string, number>();
    for (const normalizedHeader of normalizedHeaders) {
      normalizedHeaderCounts.set(
        normalizedHeader,
        (normalizedHeaderCounts.get(normalizedHeader) ?? 0) + 1,
      );
    }
    const profiles = source.headers.map((_, ordinal) => profileColumn(sampledRows, ordinal));
    const completeCandidates: Candidate[] = [];
    for (const [targetOrder, definition] of aliasDefinitions.entries()) {
      const aliases = new Set(definition.aliases);
      for (let ordinal = 0; ordinal < source.headers.length; ordinal += 1) {
        const normalizedHeader = normalizedHeaders[ordinal]!;
        if (!aliases.has(normalizedHeader)) continue;
        completeCandidates.push({
          target: definition.target,
          targetOrder,
          ordinal,
          header: source.headers[ordinal]!,
          normalizedHeader,
          alias: normalizedHeader,
          profile: profiles[ordinal]!,
        });
      }
    }
    const candidatesByTarget = new Map<CanonicalMappingTarget, Candidate[]>();
    const candidatesByOrdinal = new Map<number, Candidate[]>();
    for (const candidate of completeCandidates) {
      const targetCandidates = candidatesByTarget.get(candidate.target) ?? [];
      targetCandidates.push(candidate);
      candidatesByTarget.set(candidate.target, targetCandidates);
      const columnCandidates = candidatesByOrdinal.get(candidate.ordinal) ?? [];
      columnCandidates.push(candidate);
      candidatesByOrdinal.set(candidate.ordinal, columnCandidates);
    }
    const completeSuggestions = completeCandidates.map((candidate) => ({
      targetOrder: candidate.targetOrder,
      suggestion: suggestionFromCandidate(
        candidate,
        candidatesByTarget,
        candidatesByOrdinal,
        normalizedHeaderCounts,
      ),
    }));
    const perTarget: ImportColumnSuggestion[] = [];
    for (let targetOrder = 0; targetOrder < aliasDefinitions.length; targetOrder += 1) {
      const suggestions = completeSuggestions
        .filter((item) => item.targetOrder === targetOrder)
        .map((item) => item.suggestion)
        .sort((left, right) => {
          if (left.confidence !== right.confidence) return left.confidence === "strong" ? -1 : 1;
          return left.input.ordinal - right.input.ordinal;
        })
        .slice(0, PHASE_3_WORKFLOW_LIMITS.suggestionsPerTarget);
      perTarget.push(...suggestions);
    }
    const suggestions = perTarget.slice(0, PHASE_3_WORKFLOW_LIMITS.suggestions);
    const report: ImportMappingSuggestions = {
      version: 1,
      structuralSchemaFingerprint: fingerprint.structural,
      sampledRowCount,
      sampleComplete: sampledRowCount === source.rows.length,
      suggestions,
      unmatchedColumnOrdinals: source.headers
        .map((_, ordinal) => ordinal)
        .filter((ordinal) => !candidatesByOrdinal.has(ordinal)),
      suppressedSuggestionCount: completeCandidates.length - suggestions.length,
    };
    if (textEncoder.encode(JSON.stringify(report)).byteLength > PHASE_3_WORKFLOW_LIMITS.displayPageBytes) {
      return { ok: false, code: "source-resource-limit" };
    }
    return { ok: true, value: report };
  } catch {
    return { ok: false, code: "source-runtime-invalid" };
  }
}
