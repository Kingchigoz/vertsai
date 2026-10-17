import { currencyExponent } from "../money.ts";
import { decimalToString, normalizeDecimal, parseDecimal } from "../decimal.ts";
import type { SourceExecution, SourceWarning } from "./source.ts";
import type { CanonicalExecutionEvent, CanonicalInstrument } from "./canonical.ts";
import type { FuturesInstrument } from "../instruments.ts";
import { FUTURES_CONTRACTS } from "./futures-contracts.ts";
import type { CanonicalFinancialGroup } from "./financial-groups.ts";
import { additiveFinancialObservations, resolveCompleteAuthoritativeObservation, validateFinancialObservations, type FinancialObservation } from "./financial-observations.ts";
import { BoundedDiagnostics, hasOnlyKeys, inspectBoundedJson } from "./contract-runtime.ts";
import { isCanonicalTimestamp } from "./time-contract.ts";
import { validateCanonicalExecutionEvent } from "./canonical-validation.ts";

export interface LegacyBridgeContext {
  accountCurrency: string;
}

export interface LegacyBridgeIssue {
  eventRef?: string;
  code:
    | "legacy-market-unsupported"
    | "futures-contract-unknown"
    | "legacy-instrument-identity-unsupported"
    | "legacy-time-precision-unsupported"
    | "legacy-action-semantics-unsupported"
    | "legacy-currency-unresolved"
    | "legacy-currency-mismatch"
    | "legacy-fee-unavailable"
    | "legacy-financial-group-unsupported"
    | "legacy-external-id-unsupported"
    | "legacy-money-precision-unsupported"
    | "legacy-financial-conflict";
  message: string;
}

export type LegacyBridgeResult =
  | { ok: true; executions: SourceExecution[]; warnings: SourceWarning[] }
  | { ok: false; issues: LegacyBridgeIssue[] };

/** No guessed contract month, tick value, or fallback multiplier enters persistence. */
export function resolveFuturesImportInstrument(instrument: Extract<CanonicalInstrument, { market: "futures" }>): FuturesInstrument | null {
  if (typeof instrument.root !== "string" || typeof instrument.contractMonth !== "string") return null;
  const root = instrument.root.toUpperCase();
  if (!Object.hasOwn(FUTURES_CONTRACTS, root) || !/^(?!0000)\d{4}-(0[1-9]|1[0-2])$/.test(instrument.contractMonth)) return null;
  const spec = FUTURES_CONTRACTS[root]!;
  for (const [evidence, expected] of [[instrument.tickSize, spec.tickSize], [instrument.tickValue, spec.tickValue]] as const) {
    if (evidence?.state === "known") {
      const value = parseDecimal(evidence.value);
      if (!value || decimalToString(normalizeDecimal(value)) !== decimalToString(normalizeDecimal(parseDecimal(expected)!))) return null;
    }
  }
  return { market: "futures", root, contractMonth: instrument.contractMonth, tickSize: spec.tickSize, tickValue: spec.tickValue, settlementCurrency: spec.currency };
}

const isCostPart = (observation: FinancialObservation) => ["commission", "execution-fee", "other-fee"].includes(observation.metric);

/** A known component is usable even when it covers only part of the source's costs.
 * Normalize only the resolver's copy; retained evidence and total completeness stay untouched. */
export function futuresCostComponentEvidence(observations: readonly FinancialObservation[]): FinancialObservation[] {
  return observations.map(observation => isCostPart(observation) && observation.authority === "authoritative" && observation.amount.state === "known" && observation.completeness === "partial"
    ? { ...observation, completeness: "complete" } : observation);
}

function exactMinor(value: string, currency: string): number | null {
  const parsed = parseDecimal(value);
  if (parsed === null) return null;
  const normalized = normalizeDecimal(parsed);
  const exponent = currencyExponent(currency);
  if (normalized.scale > exponent) return null;
  const minor = normalized.units * 10n ** BigInt(exponent - normalized.scale);
  const numeric = Number(minor);
  return Number.isSafeInteger(numeric) ? numeric : null;
}

function executionObservations(
  event: CanonicalExecutionEvent,
  observations: ReadonlyMap<string, FinancialObservation>,
): FinancialObservation[] {
  return event.financialObservationRefs.map((ref) => observations.get(ref)).filter((value): value is FinancialObservation => value !== undefined);
}

export function bridgeFee(
  event: CanonicalExecutionEvent,
  observations: readonly FinancialObservation[],
  currency: string,
): { ok: true; feeMinor: number } | { ok: false; issue: LegacyBridgeIssue } {
  const costMetrics = new Set(["commission", "execution-fee", "other-fee", "total-execution-cost"]);
  const costs = observations.filter((observation) => costMetrics.has(observation.metric) && observation.scope.kind === "execution" && observation.scope.eventRef === event.eventRef);
  const total = resolveCompleteAuthoritativeObservation({ observations: costs, scope: { kind: "execution", eventRef: event.eventRef }, metric: "total-execution-cost" });
  if (!total.ok) {
    if (event.instrument.market === "futures") {
      const parts = additiveFinancialObservations(futuresCostComponentEvidence(costs));
      if (!parts.ok || total.reason === "conflict") return { ok: false, issue: { eventRef: event.eventRef, code: "legacy-financial-conflict", message: "Authoritative futures cost components conflict." } };
      const known = parts.observations.filter(observation => isCostPart(observation) && observation.authority === "authoritative" && observation.amount.state === "known" && observation.completeness === "complete");
      if (known.length > 0) {
        let feeMinor = 0;
        for (const part of known) {
          if (part.amount.state !== "known") continue;
          if (part.amount.value.denomination.kind !== "currency" || part.amount.value.denomination.code !== currency) return { ok: false, issue: { eventRef: event.eventRef, code: "legacy-currency-mismatch", message: "Execution costs are not denominated in the destination account currency." } };
          const minor = exactMinor(part.amount.value.value, currency);
          if (minor === null || !Number.isSafeInteger(feeMinor + minor)) return { ok: false, issue: { eventRef: event.eventRef, code: "legacy-money-precision-unsupported", message: "Execution costs cannot be represented exactly in account minor units." } };
          feeMinor += minor;
        }
        return { ok: true, feeMinor };
      }
    }
    return { ok: false, issue: { eventRef: event.eventRef, code: "legacy-fee-unavailable", message: "Current persistence requires known execution costs; unavailable fees are not converted to zero." } };
  }
  const selected = total.observation;
  if (selected.amount.state !== "known") return { ok: false, issue: { eventRef: event.eventRef, code: "legacy-fee-unavailable", message: "Current persistence requires known execution costs." } };
  {
    const denomination = selected.amount.value.denomination;
    if (denomination.kind !== "currency" || denomination.code !== currency) {
      return { ok: false, issue: { eventRef: event.eventRef, code: "legacy-currency-mismatch", message: "Execution costs are not denominated in the destination account currency." } };
    }
    const minor = exactMinor(selected.amount.value.value, currency);
    if (minor === null) return { ok: false, issue: { eventRef: event.eventRef, code: "legacy-money-precision-unsupported", message: "Execution costs cannot be represented exactly in account minor units." } };
    return { ok: true, feeMinor: minor };
  }
}

export function bridgeCanonicalExecutionsToLegacy(args: {
  events: readonly CanonicalExecutionEvent[];
  observations: readonly FinancialObservation[];
  financialGroups: readonly CanonicalFinancialGroup[];
  context: LegacyBridgeContext;
}): LegacyBridgeResult {
  const structural = inspectBoundedJson(args);
  if (structural) return { ok: false, issues: [{ code: "legacy-financial-conflict", message: structural.message }] };
  if (!hasOnlyKeys(args, ["events", "observations", "financialGroups", "context"]) || !Array.isArray(args.events) || !Array.isArray(args.observations) || !Array.isArray(args.financialGroups) || !hasOnlyKeys(args.context, ["accountCurrency"]) || typeof args.context.accountCurrency !== "string") return { ok: false, issues: [{ code: "legacy-financial-conflict", message: "Legacy projection arguments have an invalid runtime shape." }] };
  const issues = new BoundedDiagnostics<LegacyBridgeIssue>({ code: "legacy-financial-conflict", message: "Additional legacy-bridge diagnostics were suppressed after the bounded limit." });
  const warnings = new BoundedDiagnostics<SourceWarning>({ line: 0, code: "unsupported-allocation", message: "Additional legacy-bridge warnings were suppressed after the bounded limit." });
  if (args.financialGroups.length > 0) {
    return {
      ok: false,
      issues: [{ code: "legacy-financial-group-unsupported", message: "Current persistence cannot retain provider-neutral financial groups." }],
    };
  }
  const validatedEvents: CanonicalExecutionEvent[] = [];
  const eventRefs = new Set<string>();
  const sequences = new Set<number>();
  for (const event of args.events) {
    const validated = validateCanonicalExecutionEvent(event);
    if (validated.status !== "valid") {
      const unknownContract = event?.instrument?.market === "futures" && typeof event.instrument.root === "string" && typeof event.instrument.contractMonth === "string" && !resolveFuturesImportInstrument(event.instrument);
      issues.push({ eventRef: event && typeof event === "object" && typeof event.eventRef === "string" ? event.eventRef : undefined, code: unknownContract ? "futures-contract-unknown" : "legacy-financial-conflict", message: validated.diagnostics[0]?.message ?? "Canonical execution event is invalid." });
    } else if (eventRefs.has(validated.value.eventRef) || sequences.has(validated.value.ordering.sequence)) {
      issues.push({ eventRef: validated.value.eventRef, code: "legacy-financial-conflict", message: "Canonical event references and sequence values must be unique at the projection boundary." });
    } else {
      eventRefs.add(validated.value.eventRef);
      sequences.add(validated.value.ordering.sequence);
      validatedEvents.push(validated.value);
    }
  }
  if (issues.values.length > 0) return { ok: false, issues: issues.values };
  const observationIssues = validateFinancialObservations(args.observations);
  if (observationIssues.length > 0) {
    return {
      ok: false,
      issues: observationIssues.map((issue) => ({ code: "legacy-financial-conflict", message: issue.message })),
    };
  }
  const observations = new Map(args.observations.map((observation) => [observation.observationRef, observation]));
  const referenced = new Set(validatedEvents.flatMap((event) => [...event.financialObservationRefs]));
  for (const event of validatedEvents) {
    if (event.financialObservationRefs.some((ref) => !observations.has(ref))) {
      issues.push({ eventRef: event.eventRef, code: "legacy-financial-conflict", message: "Canonical event references a missing financial observation." });
    }
  }
  for (const observation of args.observations) {
    if (!referenced.has(observation.observationRef) && observation.amount.state === "known") {
      warnings.push({ line: 0, code: "unsupported-allocation", message: "A financial observation is not safely attributable to an execution and was not projected." });
    }
  }
  const executions: SourceExecution[] = [];
  for (const event of validatedEvents) {
    if (event.instrument.market !== "stocks" && event.instrument.market !== "futures") {
      issues.push({ eventRef: event.eventRef, code: "legacy-market-unsupported", message: "The current reconstruction bridge supports stock and futures executions only." });
      continue;
    }
    if (event.instrument.market === "stocks" && (event.instrument.venue.state === "known" || event.instrument.securityId.state === "known")) {
      issues.push({ eventRef: event.eventRef, code: "legacy-instrument-identity-unsupported", message: "Current source identity cannot preserve stock venue or security-identifier evidence without collision risk." });
      continue;
    }
    if (event.action.positionEffect !== "unspecified") {
      issues.push({ eventRef: event.eventRef, code: "legacy-action-semantics-unsupported", message: "Current reconstruction cannot preserve explicit opening/closing constraints." });
      continue;
    }
    if (event.quantityUnit !== (event.instrument.market === "futures" ? "contracts" : "shares")) {
      issues.push({ eventRef: event.eventRef, code: "legacy-market-unsupported", message: "Stock quantities must be shares and futures quantities must be contracts." });
      continue;
    }
    if (event.price.denomination.state !== "known" || event.instrument.settlementCurrency.state !== "known") {
      issues.push({ eventRef: event.eventRef, code: "legacy-currency-unresolved", message: "Current persistence requires confirmed price and settlement currency." });
      continue;
    }
    if (
      event.price.denomination.value.kind !== "currency" ||
      event.price.denomination.value.code !== args.context.accountCurrency ||
      event.instrument.settlementCurrency.value !== args.context.accountCurrency
    ) {
      issues.push({ eventRef: event.eventRef, code: "legacy-currency-mismatch", message: "No implicit FX conversion is permitted by the legacy bridge." });
      continue;
    }
    if (!isCanonicalTimestamp(event.timestamp)) {
      issues.push({ eventRef: event.eventRef, code: "legacy-time-precision-unsupported", message: "Canonical timestamp evidence is invalid or inconsistent." });
      continue;
    }
    const epochNs = BigInt(event.timestamp.epochNanoseconds);
    if (epochNs % 1_000_000n !== 0n) {
      issues.push({ eventRef: event.eventRef, code: "legacy-time-precision-unsupported", message: "Current execution persistence cannot retain sub-millisecond timestamp precision." });
      continue;
    }
    if (event.instrument.market === "futures") {
      const instrument = resolveFuturesImportInstrument(event.instrument);
      if (!instrument) {
        issues.push({ eventRef: event.eventRef, code: "futures-contract-unknown", message: "Futures root, contract month, or contract specification is unknown." });
        continue;
      }
      if (instrument.settlementCurrency !== args.context.accountCurrency) {
        issues.push({ eventRef: event.eventRef, code: "legacy-currency-mismatch", message: "No implicit FX conversion is permitted by the legacy bridge." });
        continue;
      }
    }
    const eventObservations = executionObservations(event, observations);
    const fee = bridgeFee(event, eventObservations, args.context.accountCurrency);
    if (!fee.ok) {
      issues.push(fee.issue);
      continue;
    }
    if (event.externalIdentifiers.length > 0) {
      issues.push({ eventRef: event.eventRef, code: "legacy-external-id-unsupported", message: "Current source identity cannot retain canonical external identifier issuer/scope without loss." });
      continue;
    }
    const reports = eventObservations.filter((observation) => observation.metric === "reported-net-pnl");
    const authoritative = reports.filter((observation) => observation.authority === "authoritative" && observation.completeness === "complete" && observation.basis === "source-reported" && observation.scope.kind === "execution" && observation.scope.eventRef === event.eventRef);
    if (reports.some((observation) => !authoritative.includes(observation))) {
      warnings.push({ line: event.ordering.sourceOrdinal + 1, code: "incomplete-report", message: "A non-authoritative or differently scoped reported result was not projected." });
    }
    let reportedPnlMinor: number | null = null;
    if (authoritative.length > 0) {
      const resolved = resolveCompleteAuthoritativeObservation({ observations: authoritative, scope: { kind: "execution", eventRef: event.eventRef }, metric: "reported-net-pnl" });
      if (!resolved.ok) {
        if (resolved.reason === "unavailable") {
          warnings.push({ line: event.ordering.sourceOrdinal + 1, code: "incomplete-report", message: "An unavailable optional reported result was not projected." });
        } else {
          issues.push({ eventRef: event.eventRef, code: "legacy-financial-conflict", message: "Authoritative reported net observations cannot be resolved deterministically." });
          continue;
        }
      } else {
        const report = resolved.observation;
        if (report.amount.state === "known" && report.amount.value.denomination.kind === "currency" && report.amount.value.denomination.code === args.context.accountCurrency) {
          reportedPnlMinor = exactMinor(report.amount.value.value, args.context.accountCurrency);
          if (reportedPnlMinor === null) {
            issues.push({ eventRef: event.eventRef, code: "legacy-money-precision-unsupported", message: "Reported P&L cannot be represented exactly in account minor units." });
            continue;
          }
        } else if (report.amount.state === "known") {
          issues.push({ eventRef: event.eventRef, code: "legacy-currency-mismatch", message: "Reported P&L is not in the destination account currency." });
          continue;
        }
      }
    }
    const instant = new Date(Number(epochNs / 1_000_000n)).toISOString();
    executions.push({
      sequence: event.ordering.sequence,
      symbol: event.instrument.market === "stocks" ? event.instrument.symbol : event.instrument.root.toUpperCase(),
      side: event.action.side,
      quantity: decimalToString(normalizeDecimal(parseDecimal(event.quantity)!)),
      price: decimalToString(normalizeDecimal(parseDecimal(event.price.value)!)),
      at: instant,
      feeMinor: fee.feeMinor,
      externalId: null,
      orderId: null,
      reportedPnlMinor,
      sourceAccountRef: null,
      line: event.ordering.sourceOrdinal + 1,
      raw: {},
    });
  }
  return issues.values.length > 0 ? { ok: false, issues: issues.values } : { ok: true, executions, warnings: warnings.values };
}
