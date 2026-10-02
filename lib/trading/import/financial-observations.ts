import { addDecimal, compareDecimal, decimalFromInt, decimalToString, normalizeDecimal, parseDecimal } from "../decimal.ts";
import { isCurrency } from "../money.ts";
import type { CanonicalDenomination, Evidence } from "./canonical.ts";
import { CANONICAL_IMPORT_LIMITS } from "./canonical.ts";
import { BoundedDiagnostics, hasOnlyKeys, inspectBoundedJson, PHASE_2_RUNTIME_LIMITS } from "./contract-runtime.ts";

export type FinancialDenomination = CanonicalDenomination;
export interface CanonicalAmount { value: string; denomination: FinancialDenomination }
export type FinancialMetric = "commission" | "execution-fee" | "other-fee" | "total-execution-cost" | "reported-gross-pnl" | "reported-net-pnl" | "calculated-gross-pnl" | "calculated-net-pnl";
export type FinancialObservationScope = { kind: "execution"; eventRef: string } | { kind: "reconstructed-trade"; tradeRef: string } | { kind: "financial-group"; groupRef: string } | { kind: "source-file"; artifactDigest: string };
export interface FinancialObservation {
  version: 1;
  observationRef: string;
  /** Stable identity of the financial fact/charge; several reports may observe one fact. */
  factRef: string;
  relationship: "charge" | "measurement" | "total";
  metric: FinancialMetric;
  scope: FinancialObservationScope;
  amount: Evidence<CanonicalAmount>;
  basis: "source-reported" | "calculated" | "user-confirmed";
  authority: "authoritative" | "advisory";
  completeness: "complete" | "partial" | "unknown";
  includesObservationRefs: readonly string[];
  provenanceRefs: readonly string[];
}
export interface FinancialObservationIssue { code: "observation-runtime-invalid" | "observation-ref-invalid" | "amount-invalid" | "denomination-invalid" | "observation-cycle" | "observation-reference-missing" | "observation-conflict" | "observation-incomplete" | "resource-limit" | "diagnostic-limit"; observationRef?: string; message: string }
const REF = /^[A-Za-z0-9:_-]{1,160}$/;
const METRICS = new Set<FinancialMetric>(["commission", "execution-fee", "other-fee", "total-execution-cost", "reported-gross-pnl", "reported-net-pnl", "calculated-gross-pnl", "calculated-net-pnl"]);
const COSTS = new Set<FinancialMetric>(["commission", "execution-fee", "other-fee", "total-execution-cost"]);
const marker: FinancialObservationIssue = { code: "diagnostic-limit", message: "Additional financial diagnostics were suppressed after the bounded limit." };

function denominationKey(value: FinancialDenomination): string { return `${value.kind}:${value.kind === "currency" ? value.code : value.symbol}` }
function scopeKey(scope: FinancialObservationScope): string {
  if (scope.kind === "execution") return `execution:${scope.eventRef}`;
  if (scope.kind === "reconstructed-trade") return `trade:${scope.tradeRef}`;
  if (scope.kind === "financial-group") return `group:${scope.groupRef}`;
  return `file:${scope.artifactDigest}`;
}
function factKey(observation: FinancialObservation): string { return `${scopeKey(observation.scope)}|${observation.factRef}` }
function scopeValid(scope: unknown): scope is FinancialObservationScope {
  if (!scope || typeof scope !== "object" || !("kind" in scope)) return false;
  const value = scope as Record<string, unknown>;
  if (value.kind === "execution") return hasOnlyKeys(value, ["kind", "eventRef"]) && typeof value.eventRef === "string" && REF.test(value.eventRef);
  if (value.kind === "reconstructed-trade") return hasOnlyKeys(value, ["kind", "tradeRef"]) && typeof value.tradeRef === "string" && REF.test(value.tradeRef);
  if (value.kind === "financial-group") return hasOnlyKeys(value, ["kind", "groupRef"]) && typeof value.groupRef === "string" && REF.test(value.groupRef);
  return value.kind === "source-file" && hasOnlyKeys(value, ["kind", "artifactDigest"]) && typeof value.artifactDigest === "string" && /^[a-f0-9]{64}$/.test(value.artifactDigest);
}
function evidenceValid(amount: unknown): amount is Evidence<CanonicalAmount> {
  if (!amount || typeof amount !== "object" || !("state" in amount)) return false;
  const value = amount as Record<string, unknown>;
  if (value.state === "known") return hasOnlyKeys(value, ["state", "value"]) && !!value.value && typeof value.value === "object";
  if (value.state === "missing") return hasOnlyKeys(value, ["state"]);
  if (value.state === "unknown") return hasOnlyKeys(value, ["state", "reason"]) && (value.reason === undefined || (typeof value.reason === "string" && value.reason.length <= PHASE_2_RUNTIME_LIMITS.scalarLength));
  return ["unresolved", "malformed"].includes(String(value.state)) && hasOnlyKeys(value, ["state", "reason"]) && typeof value.reason === "string" && value.reason.length > 0 && value.reason.length <= PHASE_2_RUNTIME_LIMITS.scalarLength;
}
export function canonicalizeAmount(amount: CanonicalAmount): CanonicalAmount | null {
  const structural = inspectBoundedJson(amount);
  if (structural || !amount || !hasOnlyKeys(amount as unknown as Record<string, unknown>, ["value", "denomination"]) || typeof amount.value !== "string" || amount.value.length > PHASE_2_RUNTIME_LIMITS.decimalLength || !amount.denomination || typeof amount.denomination !== "object") return null;
  const parsed = parseDecimal(amount.value); if (parsed === null) return null;
  if (amount.denomination.kind === "currency") {
    const code = amount.denomination.code;
    if (!hasOnlyKeys(amount.denomination as unknown as Record<string, unknown>, ["kind", "code"]) || typeof code !== "string" || !isCurrency(code) || code !== code.toUpperCase()) return null;
    return { value: decimalToString(normalizeDecimal(parsed)), denomination: { kind: "currency", code } };
  }
  if (amount.denomination.kind !== "asset" || !hasOnlyKeys(amount.denomination as unknown as Record<string, unknown>, ["kind", "symbol"])) return null;
  const symbol = amount.denomination.symbol;
  if (typeof symbol !== "string" || !/^[A-Z0-9._/-]{1,32}$/.test(symbol)) return null;
  return { value: decimalToString(normalizeDecimal(parsed)), denomination: { kind: "asset", symbol } };
}

export function validateFinancialObservations(observations: readonly FinancialObservation[]): FinancialObservationIssue[] {
  const output = new BoundedDiagnostics(marker);
  const structural = inspectBoundedJson(observations);
  if (structural) return [{ code: structural.code === "resource-limit" ? "resource-limit" : "observation-runtime-invalid", message: structural.message }];
  if (!Array.isArray(observations) || observations.length > CANONICAL_IMPORT_LIMITS.observations) return [{ code: "resource-limit", message: "Too many financial observations." }];
  const byRef = new Map<string, FinancialObservation>(); let edgeCount = 0;
  for (const observation of observations) {
    const validShape = observation?.version === 1 && hasOnlyKeys(observation as unknown as Record<string, unknown>, ["version", "observationRef", "factRef", "relationship", "metric", "scope", "amount", "basis", "authority", "completeness", "includesObservationRefs", "provenanceRefs"]) && typeof observation.observationRef === "string" && REF.test(observation.observationRef) && typeof observation.factRef === "string" && REF.test(observation.factRef) && ["charge", "measurement", "total"].includes(observation.relationship) && METRICS.has(observation.metric) && scopeValid(observation.scope) && evidenceValid(observation.amount) && ["source-reported", "calculated", "user-confirmed"].includes(observation.basis) && ["authoritative", "advisory"].includes(observation.authority) && ["complete", "partial", "unknown"].includes(observation.completeness) && Array.isArray(observation.includesObservationRefs) && Array.isArray(observation.provenanceRefs);
    if (!validShape || byRef.has(observation?.observationRef ?? "")) output.push({ code: "observation-runtime-invalid", observationRef: observation?.observationRef, message: "Financial observation is malformed or has a duplicate identifier." });
    else byRef.set(observation.observationRef, observation);
    if (!validShape) continue;
    edgeCount += observation.includesObservationRefs.length;
    if (edgeCount > PHASE_2_RUNTIME_LIMITS.observationEdges || observation.provenanceRefs.length > CANONICAL_IMPORT_LIMITS.provenancePerValue || observation.includesObservationRefs.some((ref: unknown) => typeof ref !== "string" || !REF.test(ref)) || observation.provenanceRefs.some((ref: unknown) => typeof ref !== "string" || !REF.test(ref)) || new Set(observation.includesObservationRefs).size !== observation.includesObservationRefs.length || new Set(observation.provenanceRefs).size !== observation.provenanceRefs.length) output.push({ code: "resource-limit", observationRef: observation.observationRef, message: "Financial observation evidence exceeds its aggregate bound, is malformed, or contains duplicates." });
    if (observation.amount.state === "malformed") output.push({ code: "amount-invalid", observationRef: observation.observationRef, message: observation.amount.reason });
    if (observation.amount.state === "known") {
      const normalized = canonicalizeAmount(observation.amount.value);
      if (normalized === null) output.push({ code: "amount-invalid", observationRef: observation.observationRef, message: "Financial amount or denomination is invalid." });
      else if (COSTS.has(observation.metric) && compareDecimal(parseDecimal(normalized.value)!, decimalFromInt(0)) < 0) output.push({ code: "amount-invalid", observationRef: observation.observationRef, message: "Canonical execution costs are non-negative; source sign belongs in mapping semantics." });
    }
    if (observation.relationship !== "total" && observation.includesObservationRefs.length > 0) output.push({ code: "observation-incomplete", observationRef: observation.observationRef, message: "Only an explicit financial total can include other observations." });
  }
  if (edgeCount > PHASE_2_RUNTIME_LIMITS.observationEdges || output.values.some((issue) => issue.code === "resource-limit")) return output.values;

  // Kahn traversal computes semantic dependency depth independently of input order.
  const indegree = new Map([...byRef.keys()].map((ref) => [ref, 0]));
  const depth = new Map([...byRef.keys()].map((ref) => [ref, 1]));
  for (const observation of byRef.values()) for (const child of observation.includesObservationRefs) {
    const childObservation = byRef.get(child);
    if (!childObservation) { output.push({ code: "observation-reference-missing", observationRef: observation.observationRef, message: `Referenced financial observation ${child} does not exist.` }); continue; }
    if (scopeKey(childObservation.scope) !== scopeKey(observation.scope)) output.push({ code: "observation-conflict", observationRef: observation.observationRef, message: "A financial total cannot include evidence from another scope." });
    if (observation.metric === "total-execution-cost" && (childObservation.relationship !== "charge" || !["commission", "execution-fee", "other-fee"].includes(childObservation.metric))) output.push({ code: "observation-conflict", observationRef: observation.observationRef, message: "Total execution cost can include only distinct execution-cost charges." });
    indegree.set(child, (indegree.get(child) ?? 0) + 1);
  }
  const queue = [...indegree.entries()].filter(([, count]) => count === 0).map(([ref]) => ref);
  let processed = 0;
  for (let cursor = 0; cursor < queue.length; cursor += 1) {
    const ref = queue[cursor]!; processed += 1;
    const currentDepth = depth.get(ref) ?? 1;
    if (currentDepth > PHASE_2_RUNTIME_LIMITS.graphDepth) return [{ code: "resource-limit", observationRef: ref, message: "Financial observation graph exceeds the maximum depth." }];
    for (const child of byRef.get(ref)?.includesObservationRefs ?? []) {
      if (!byRef.has(child)) continue;
      depth.set(child, Math.max(depth.get(child) ?? 1, currentDepth + 1));
      const remaining = (indegree.get(child) ?? 1) - 1; indegree.set(child, remaining);
      if (remaining === 0) queue.push(child);
    }
  }
  if (processed !== byRef.size) output.push({ code: "observation-cycle", message: "Financial observation components contain a cycle." });

  const authoritative = new Map<string, FinancialObservation>();
  const factDefinitions = new Map<string, string>();
  for (const observation of [...byRef.values()].sort((a, b) => a.observationRef.localeCompare(b.observationRef))) {
    const identity = factKey(observation);
    const componentFacts = observation.includesObservationRefs.map((ref) => {
      const child = byRef.get(ref);
      return child ? factKey(child) : `missing:${ref}`;
    }).sort();
    if (new Set(componentFacts).size !== componentFacts.length) output.push({ code: "observation-conflict", observationRef: observation.observationRef, message: "A financial total cannot include multiple reports of the same financial fact." });
    const definition = `${observation.metric}|${observation.relationship}|${componentFacts.join(",")}`;
    const priorDefinition = factDefinitions.get(identity);
    if (priorDefinition !== undefined && priorDefinition !== definition) output.push({ code: "observation-conflict", observationRef: observation.observationRef, message: "Reports of one financial fact disagree about whether it is a charge, measurement, or declared total." });
    else factDefinitions.set(identity, definition);
    if (observation.authority !== "authoritative" || observation.completeness !== "complete" || observation.amount.state !== "known") continue;
    const normalized = canonicalizeAmount(observation.amount.value); if (!normalized) continue;
    const key = identity;
    const previous = authoritative.get(key);
    if (previous?.amount.state === "known" && (denominationKey(previous.amount.value.denomination) !== denominationKey(normalized.denomination) || compareDecimal(parseDecimal(previous.amount.value.value)!, parseDecimal(normalized.value)!) !== 0)) output.push({ code: "observation-conflict", observationRef: observation.observationRef, message: "Complete authoritative financial observations conflict in value or denomination." });
    else if (!previous) authoritative.set(key, observation);
  }
  // A declared total with components must conserve its amount and denomination.
  for (const observation of byRef.values()) {
    if (observation.amount.state !== "known" || observation.includesObservationRefs.length === 0) continue;
    const children = observation.includesObservationRefs.map((ref) => byRef.get(ref)).filter((item): item is FinancialObservation => !!item);
    if (children.length !== observation.includesObservationRefs.length || children.some((item) => item.amount.state !== "known")) continue;
    const sum = sumKnownAmounts(children.map((item) => (item.amount as Extract<Evidence<CanonicalAmount>, { state: "known" }>).value));
    const parent = canonicalizeAmount(observation.amount.value);
    if (!sum.ok || !parent || denominationKey(sum.amount.denomination) !== denominationKey(parent.denomination) || compareDecimal(parseDecimal(sum.amount.value)!, parseDecimal(parent.value)!) !== 0) output.push({ code: "observation-conflict", observationRef: observation.observationRef, message: "Financial total does not exactly conserve its declared components." });
  }
  const includedBy = new Map<string, string>();
  for (const observation of byRef.values()) for (const child of observation.includesObservationRefs) {
    const component = byRef.get(child);
    if (!component) continue;
    const componentIdentity = factKey(component);
    const totalIdentity = factKey(observation);
    const previous = includedBy.get(componentIdentity);
    if (previous && previous !== totalIdentity) output.push({ code: "observation-conflict", observationRef: observation.observationRef, message: "Repeated reports of one financial component cannot be claimed by unrelated totals." });
    else includedBy.set(componentIdentity, totalIdentity);
  }
  return output.values;
}

export function additiveFinancialObservations(observations: readonly FinancialObservation[]): { ok: true; observations: FinancialObservation[] } | { ok: false; issues: FinancialObservationIssue[] } {
  const issues = validateFinancialObservations(observations); if (issues.length > 0) return { ok: false, issues };
  const byRef = new Map(observations.map((observation) => [observation.observationRef, observation])); const suppressedFacts = new Set<string>();
  const byFact = new Map<string, FinancialObservation>();
  const evidenceRank = (observation: FinancialObservation): number =>
    (observation.authority === "authoritative" ? 100 : 0) +
    (observation.completeness === "complete" ? 20 : observation.completeness === "partial" ? 10 : 0) +
    (observation.amount.state === "known" ? 3 : observation.amount.state === "unknown" ? 2 : observation.amount.state === "missing" ? 1 : 0);
  for (const observation of [...observations].sort((a, b) => evidenceRank(b) - evidenceRank(a) || a.observationRef.localeCompare(b.observationRef))) {
    const key = factKey(observation);
    if (!byFact.has(key)) byFact.set(key, observation);
  }
  const coveredFacts = (observation: FinancialObservation): Set<string> => {
    const covered = new Set<string>();
    const stack = [...observation.includesObservationRefs];
    while (stack.length > 0) {
      const ref = stack.pop()!;
      const referenced = byRef.get(ref);
      if (!referenced) continue;
      const identity = factKey(referenced);
      if (covered.has(identity)) continue;
      covered.add(identity);
      for (const child of referenced.includesObservationRefs) stack.push(child);
    }
    return covered;
  };
  for (const [identity, observation] of byFact) {
    if (observation.relationship !== "total" || observation.includesObservationRefs.length === 0) continue;
    const covered = coveredFacts(observation);
    const replaceable = observation.authority === "authoritative" && observation.completeness === "complete" && observation.amount.state === "known";
    if (replaceable) {
      for (const fact of covered) suppressedFacts.add(fact);
    } else if ([...covered].some((fact) => byFact.get(fact)?.authority === "authoritative") || observation.completeness !== "complete" || observation.amount.state !== "known") {
      suppressedFacts.add(identity);
    } else {
      // Advisory evidence can summarize other advisory reports, but never stronger facts.
      for (const fact of covered) suppressedFacts.add(fact);
    }
  }
  return { ok: true, observations: [...byFact].filter(([identity]) => !suppressedFacts.has(identity)).map(([, observation]) => observation).sort((a, b) => a.observationRef.localeCompare(b.observationRef)) };
}

export function resolveCompleteAuthoritativeObservation(args: { observations: readonly FinancialObservation[]; scope: FinancialObservationScope; metric: FinancialMetric }): { ok: true; observation: FinancialObservation } | { ok: false; reason: "missing" | "unavailable" | "conflict" } {
  const structural = inspectBoundedJson(args);
  if (structural || !hasOnlyKeys(args, ["observations", "scope", "metric"]) || !Array.isArray(args.observations) || !scopeValid(args.scope) || !METRICS.has(args.metric)) return { ok: false, reason: "conflict" };
  const issues = validateFinancialObservations(args.observations); if (issues.length > 0) return { ok: false, reason: "conflict" };
  const matches = args.observations.filter((item) => scopeKey(item.scope) === scopeKey(args.scope) && item.metric === args.metric && item.authority === "authoritative" && item.completeness === "complete").sort((a, b) => a.observationRef.localeCompare(b.observationRef));
  if (matches.length === 0) return { ok: false, reason: "missing" };
  if (matches.some((item) => item.amount.state !== "known")) return { ok: false, reason: "unavailable" };
  const facts = new Set(matches.map((item) => item.factRef));
  if (facts.size !== 1) return { ok: false, reason: "conflict" };
  return { ok: true, observation: matches[0]! };
}
export function sumKnownAmounts(amounts: readonly CanonicalAmount[]): { ok: true; amount: CanonicalAmount } | { ok: false; reason: "empty" | "denomination-mismatch" | "invalid" } {
  const structural = inspectBoundedJson(amounts);
  if (structural || !Array.isArray(amounts) || amounts.length > CANONICAL_IMPORT_LIMITS.observations) return { ok: false, reason: "invalid" };
  if (amounts.length === 0) return { ok: false, reason: "empty" }; const canonical = amounts.map(canonicalizeAmount); if (canonical.some((amount) => amount === null)) return { ok: false, reason: "invalid" };
  const first = canonical[0]!; if (canonical.some((amount) => denominationKey(amount!.denomination) !== denominationKey(first.denomination))) return { ok: false, reason: "denomination-mismatch" };
  const total = canonical.reduce((sum, amount) => addDecimal(sum, parseDecimal(amount!.value)!), decimalFromInt(0));
  return { ok: true, amount: { value: decimalToString(normalizeDecimal(total)), denomination: first.denomination } };
}
