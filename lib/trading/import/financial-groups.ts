import { compareDecimal, parseDecimal } from "../decimal.ts";
import type { CanonicalTimestamp } from "./time-contract.ts";
import { isCanonicalTimestamp, parseCanonicalInstant } from "./time-contract.ts";
import { CANONICAL_IMPORT_LIMITS, type CanonicalExecutionEvent } from "./canonical.ts";
import { BoundedDiagnostics, hasOnlyKeys, inspectBoundedJson, inspectBoundedMap, inspectBoundedSet, PHASE_2_RUNTIME_LIMITS } from "./contract-runtime.ts";
import { digest } from "./event-identity.ts";
import { additiveFinancialObservations, validateFinancialObservations, type FinancialObservation } from "./financial-observations.ts";
import { confirmationMatches, validateMappingConfirmations, type MappingConfirmation } from "./provenance.ts";
import { civilTimeAt } from "../trading-day.ts";
import { isDayBoundaryMinutes, isTimezone } from "../timezone.ts";
import { validateCanonicalExecutionEvent } from "./canonical-validation.ts";

export interface FinancialAllocation {
  observationRef: string;
  target: { kind: "execution"; eventRef: string } | { kind: "reconstructed-trade"; tradeRef: string };
  tradingDay: string;
  amount: string;
}
export type FinancialAllocationAuthority =
  | { basis: "source-reported"; allocationDigest: string; provenanceRefs: readonly string[] }
  | { basis: "user-confirmed"; confirmationRef: string; provenanceRefs: readonly string[] };
export interface CanonicalFinancialGroup {
  version: 1;
  groupRef: string;
  identityDigest: string;
  accountScope: string;
  relationship: "reconstruction-sequence" | "provider-reporting-group" | "source-position-cycle";
  memberEventRefs: readonly string[];
  memberTradeRefs: readonly string[];
  observationRefs: readonly string[];
  membership: "complete" | "incomplete" | "unknown";
  temporalExtent: { firstInstant: string; lastInstant: string };
  tradingDays: readonly string[];
  accountingDay: { state: "known"; value: string } | { state: "unattributed"; reason: string };
  attribution:
    | { state: "group-only"; reason: string }
    | { state: "unresolved"; reason: string }
    | { state: "conflicting"; reason: string }
    | { state: "allocated"; authority: FinancialAllocationAuthority; allocations: readonly FinancialAllocation[] };
}
export interface FinancialGroupMemberContext { kind: "execution" | "reconstructed-trade"; ref: string; accountScope: string; timestamp: CanonicalTimestamp; tradingDay: string }
export interface FinancialGroupTradingDayPolicy { timezone: string; dayBoundaryMinutes: number }
export interface FinancialAllocationContext { members: readonly FinancialGroupMemberContext[]; executionEvents: readonly CanonicalExecutionEvent[]; validatedTradeMembers?: ReadonlyMap<string, FinancialGroupMemberContext>; tradingDayPolicy: FinancialGroupTradingDayPolicy }
export interface FinancialAllocationProvenanceBinding { target: string; normalizedValue: string | null }
export interface FinancialGroupIssue { code: "group-runtime-invalid" | "group-invalid" | "resource-limit" | "reference-missing" | "allocation-invalid" | "allocation-authority-missing" | "allocation-not-conserved" | "cross-day-attribution" | "diagnostic-limit"; groupRef: string; message: string }
const REF = /^[A-Za-z0-9:_-]{1,160}$/; const DAY = /^\d{4}-\d{2}-\d{2}$/;
const validDay = (value: string): boolean => DAY.test(value) && parseCanonicalInstant(`${value}T00:00:00Z`) !== null;
const plausibleTradingDay = (day: string, timestamp: CanonicalTimestamp): boolean => {
  const dayInstant = parseCanonicalInstant(`${day}T00:00:00Z`);
  if (!dayInstant || !isCanonicalTimestamp(timestamp)) return false;
  const delta = BigInt(timestamp.epochNanoseconds) - BigInt(dayInstant.epochNanoseconds);
  return delta > -86_400_000_000_000n && delta < 172_800_000_000_000n;
};
const derivedTradingDay = (timestamp: CanonicalTimestamp, policy: FinancialGroupTradingDayPolicy): string => {
  const civil = civilTimeAt(new Date(timestamp.instant), policy.timezone);
  const rollsForward = policy.dayBoundaryMinutes > 0 && civil.hour * 60 + civil.minute >= policy.dayBoundaryMinutes;
  const day = new Date(0);
  day.setUTCFullYear(civil.year, civil.month - 1, civil.day + (rollsForward ? 1 : 0));
  day.setUTCHours(0, 0, 0, 0);
  return `${String(day.getUTCFullYear()).padStart(4, "0")}-${String(day.getUTCMonth() + 1).padStart(2, "0")}-${String(day.getUTCDate()).padStart(2, "0")}`;
};
const marker: FinancialGroupIssue = { code: "diagnostic-limit", groupRef: "", message: "Additional financial-group diagnostics were suppressed after the bounded limit." };

export function financialGroupIdentity(group: Omit<CanonicalFinancialGroup, "identityDigest"> | CanonicalFinancialGroup): string {
  const structural = inspectBoundedJson(group);
  if (structural || !group || !Array.isArray(group.memberEventRefs) || !Array.isArray(group.memberTradeRefs) || !Array.isArray(group.observationRefs) || [group.memberEventRefs, group.memberTradeRefs, group.observationRefs].some((refs) => refs.some((ref) => typeof ref !== "string"))) return "";
  return digest({ version: group.version, accountScope: group.accountScope, relationship: group.relationship, memberEventRefs: [...group.memberEventRefs].sort(), memberTradeRefs: [...group.memberTradeRefs].sort(), observationRefs: [...group.observationRefs].sort() });
}
export function financialAllocationDigest(
  group: Pick<CanonicalFinancialGroup, "version" | "groupRef" | "accountScope" | "relationship" | "memberEventRefs" | "memberTradeRefs" | "observationRefs" | "membership" | "temporalExtent" | "tradingDays" | "accountingDay" | "attribution">,
  observations: readonly FinancialObservation[] = [],
  context?: FinancialAllocationContext,
): string {
  if (!context || !hasOnlyKeys(context, ["members", "executionEvents", "validatedTradeMembers", "tradingDayPolicy"])) return "";
  const structural = inspectBoundedJson({ group, observations, members: context.members, executionEvents: context.executionEvents, tradingDayPolicy: context.tradingDayPolicy });
  if (structural || !group || !hasOnlyKeys(group, ["version", "groupRef", "accountScope", "relationship", "memberEventRefs", "memberTradeRefs", "observationRefs", "membership", "temporalExtent", "tradingDays", "accountingDay", "attribution", "identityDigest"]) ||
    !Array.isArray(group.memberEventRefs) || !Array.isArray(group.memberTradeRefs) || !Array.isArray(group.observationRefs) || !Array.isArray(group.tradingDays) ||
    [group.memberEventRefs, group.memberTradeRefs, group.observationRefs, group.tradingDays].some((refs) => refs.some((ref) => typeof ref !== "string")) ||
    !hasOnlyKeys(group.temporalExtent, ["firstInstant", "lastInstant"]) || !hasOnlyKeys(group.accountingDay, group.accountingDay?.state === "known" ? ["state", "value"] : ["state", "reason"]) ||
    !hasOnlyKeys(group.attribution, ["state", "authority", "allocations"]) || group.attribution.state !== "allocated" || !Array.isArray(group.attribution.allocations) ||
    group.attribution.allocations.some((item) => !hasOnlyKeys(item, ["observationRef", "target", "tradingDay", "amount"]) || typeof item.observationRef !== "string" || typeof item.tradingDay !== "string" || typeof item.amount !== "string" || !hasOnlyKeys(item.target, item.target?.kind === "execution" ? ["kind", "eventRef"] : ["kind", "tradeRef"])) ||
    !Array.isArray(observations) || validateFinancialObservations(observations).length > 0 ||
    !Array.isArray(context.members) || !Array.isArray(context.executionEvents) || !hasOnlyKeys(context.tradingDayPolicy, ["timezone", "dayBoundaryMinutes"]) || !isTimezone(context.tradingDayPolicy.timezone) || !isDayBoundaryMinutes(context.tradingDayPolicy.dayBoundaryMinutes) ||
    (context.validatedTradeMembers !== undefined && inspectBoundedMap(context.validatedTradeMembers, CANONICAL_IMPORT_LIMITS.financialGroupMembers)) ||
    group.attribution.allocations.some((item) => item.amount.length > PHASE_2_RUNTIME_LIMITS.decimalLength)) return "";
  if (context.members.length > CANONICAL_IMPORT_LIMITS.financialGroupMembers || context.executionEvents.length > CANONICAL_IMPORT_LIMITS.events) return "";
  const memberByKey = new Map<string, FinancialGroupMemberContext>();
  for (const member of context.members) {
    if (!hasOnlyKeys(member, ["kind", "ref", "accountScope", "timestamp", "tradingDay"]) || !["execution", "reconstructed-trade"].includes(member.kind) || typeof member.ref !== "string" || !isCanonicalTimestamp(member.timestamp) || typeof member.accountScope !== "string" || typeof member.tradingDay !== "string") return "";
    const key = `${member.kind}:${member.ref}`;
    if (memberByKey.has(key)) return "";
    memberByKey.set(key, member);
  }
  const eventByRef = new Map<string, CanonicalExecutionEvent>();
  for (const event of context.executionEvents) {
    const validated = validateCanonicalExecutionEvent(event);
    if (validated.status !== "valid" || eventByRef.has(validated.value.eventRef)) return "";
    eventByRef.set(validated.value.eventRef, validated.value);
  }
  const memberEvidence: unknown[] = [];
  for (const ref of group.memberEventRefs) {
    const member = memberByKey.get(`execution:${ref}`);
    const event = eventByRef.get(ref);
    if (!member || !event || member.accountScope !== group.accountScope || member.timestamp.epochNanoseconds !== event.timestamp.epochNanoseconds || derivedTradingDay(member.timestamp, context.tradingDayPolicy) !== member.tradingDay) return "";
    memberEvidence.push({ kind: "execution", ref, accountScope: member.accountScope, timestamp: member.timestamp, tradingDay: member.tradingDay, executionIdentityDigest: digest({ eventRef: event.eventRef, ordering: event.ordering, timestamp: event.timestamp, instrument: event.instrument, action: event.action, quantity: event.quantity, quantityUnit: event.quantityUnit, price: event.price, externalIdentifiers: event.externalIdentifiers }) });
  }
  for (const ref of group.memberTradeRefs) {
    const member = memberByKey.get(`reconstructed-trade:${ref}`);
    const trade = context.validatedTradeMembers?.get(ref);
    if (!member || !trade || !isCanonicalTimestamp(member.timestamp) || !isCanonicalTimestamp(trade.timestamp) || member.accountScope !== group.accountScope || trade.accountScope !== member.accountScope || trade.timestamp.epochNanoseconds !== member.timestamp.epochNanoseconds || trade.tradingDay !== member.tradingDay || derivedTradingDay(member.timestamp, context.tradingDayPolicy) !== member.tradingDay) return "";
    memberEvidence.push({ kind: "reconstructed-trade", ref, accountScope: member.accountScope, timestamp: member.timestamp, tradingDay: member.tradingDay, tradeDigest: digest(trade) });
  }
  memberEvidence.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  const observationRefSet = new Set(group.observationRefs);
  const groupObservations = observations.filter((item) => observationRefSet.has(item.observationRef));
  const evidence = groupObservations
    .map((item) => ({ observationRef: item.observationRef, factRef: item.factRef, relationship: item.relationship, metric: item.metric, scope: item.scope, amount: item.amount, basis: item.basis, authority: item.authority, completeness: item.completeness, includesObservationRefs: [...item.includesObservationRefs].sort() }))
    .sort((a, b) => a.observationRef.localeCompare(b.observationRef));
  const allocations = group.attribution.allocations.map((item) => ({ observationRef: item.observationRef, target: item.target, tradingDay: item.tradingDay, amount: item.amount })).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  const resolved = additiveFinancialObservations(groupObservations);
  if (!resolved.ok) return "";
  return digest({ version: group.version, groupRef: group.groupRef, accountScope: group.accountScope, relationship: group.relationship, memberEventRefs: [...group.memberEventRefs].sort(), memberTradeRefs: [...group.memberTradeRefs].sort(), observationRefs: [...group.observationRefs].sort(), membership: group.membership, temporalExtent: group.temporalExtent, tradingDays: [...group.tradingDays].sort(), accountingDay: group.accountingDay, evidence, resolvedFactRefs: resolved.observations.map((item) => `${item.scope.kind}:${item.factRef}`).sort(), memberEvidence, tradingDayPolicy: context.tradingDayPolicy, allocations });
}

export function validateFinancialGroups(args: {
  groups: readonly CanonicalFinancialGroup[];
  observations: readonly FinancialObservation[];
  members: readonly FinancialGroupMemberContext[];
  /** Validated canonical executions are the authority for execution membership. */
  executionEvents?: readonly CanonicalExecutionEvent[];
  /** Trade membership must come from a separately validated reconstruction context. */
  validatedTradeMembers?: ReadonlyMap<string, FinancialGroupMemberContext>;
  tradingDayPolicy?: FinancialGroupTradingDayPolicy;
  accountScope: string;
  provenanceRefs: ReadonlySet<string>;
  provenanceBindings?: ReadonlyMap<string, FinancialAllocationProvenanceBinding>;
  confirmations: ReadonlyMap<string, MappingConfirmation>;
  confirmationContext?: { schemaFingerprint: string; mappingDigest: string; mappingRevision: number };
}): FinancialGroupIssue[] {
  const output = new BoundedDiagnostics(marker);
  if (!hasOnlyKeys(args, ["groups", "observations", "members", "executionEvents", "validatedTradeMembers", "tradingDayPolicy", "accountScope", "provenanceRefs", "provenanceBindings", "confirmations", "confirmationContext"])) return [{ code: "group-runtime-invalid", groupRef: "", message: "Financial group arguments have an invalid runtime shape." }];
  const structural = inspectBoundedJson({ groups: args.groups, observations: args.observations, members: args.members, executionEvents: args.executionEvents ?? [], tradingDayPolicy: args.tradingDayPolicy ?? null, confirmationContext: args.confirmationContext ?? null });
  if (structural) return [{ code: structural.code === "resource-limit" ? "resource-limit" : "group-runtime-invalid", groupRef: "", message: structural.message }];
  const indexIssue = inspectBoundedSet(args.provenanceRefs, CANONICAL_IMPORT_LIMITS.provenanceRecords)
    ?? inspectBoundedMap(args.confirmations, PHASE_2_RUNTIME_LIMITS.confirmations)
    ?? (args.provenanceBindings === undefined ? null : inspectBoundedMap(args.provenanceBindings, CANONICAL_IMPORT_LIMITS.provenanceRecords))
    ?? (args.validatedTradeMembers === undefined ? null : inspectBoundedMap(args.validatedTradeMembers, CANONICAL_IMPORT_LIMITS.financialGroupMembers));
  if (!Array.isArray(args.groups) || !Array.isArray(args.observations) || !Array.isArray(args.members) || (args.executionEvents !== undefined && !Array.isArray(args.executionEvents)) || indexIssue || args.groups.length > CANONICAL_IMPORT_LIMITS.financialGroups) return [{ code: indexIssue?.code === "resource-limit" ? "resource-limit" : "group-runtime-invalid", groupRef: "", message: indexIssue?.message ?? "Financial group collections or authority indexes are malformed or exceed their bound." }];
  const observationIssues = validateFinancialObservations(args.observations);
  if (observationIssues.length > 0) return [{ code: observationIssues.some((issue) => issue.code === "resource-limit") ? "resource-limit" : "allocation-invalid", groupRef: "", message: "Financial groups cannot be validated while their observation evidence is invalid, conflicting, or resource-exhausted." }];
  const observations = new Map(args.observations.map((observation) => [observation.observationRef, observation]));
  const members = new Map<string, FinancialGroupMemberContext>(); let memberContextInvalid = false;
  const policy = args.tradingDayPolicy;
  const policyValid = !!policy && hasOnlyKeys(policy as unknown as Record<string, unknown>, ["timezone", "dayBoundaryMinutes"]) && isTimezone(policy.timezone) && isDayBoundaryMinutes(policy.dayBoundaryMinutes);
  const executions = new Map<string, CanonicalExecutionEvent>();
  for (const event of args.executionEvents ?? []) {
    const validated = validateCanonicalExecutionEvent(event);
    if (validated.status !== "valid" || (validated.status === "valid" && executions.has(validated.value.eventRef))) memberContextInvalid = true;
    else executions.set(validated.value.eventRef, validated.value);
  }
  for (const member of args.members) {
    const key = `${member?.kind}:${member?.ref}`;
    if (!member || !hasOnlyKeys(member as unknown as Record<string, unknown>, ["kind", "ref", "accountScope", "timestamp", "tradingDay"]) || !["execution", "reconstructed-trade"].includes(member.kind) || typeof member.ref !== "string" || !REF.test(member.ref) || typeof member.accountScope !== "string" || !REF.test(member.accountScope) || typeof member.tradingDay !== "string" || !validDay(member.tradingDay) || !isCanonicalTimestamp(member.timestamp) || !plausibleTradingDay(member.tradingDay, member.timestamp) || members.has(key) || !policyValid) memberContextInvalid = true;
    else {
      if (derivedTradingDay(member.timestamp, policy) !== member.tradingDay) memberContextInvalid = true;
      if (member.kind === "execution") {
        const event = executions.get(member.ref);
        if (!event || !isCanonicalTimestamp(event.timestamp) || event.timestamp.epochNanoseconds !== member.timestamp.epochNanoseconds || member.accountScope !== args.accountScope) memberContextInvalid = true;
      } else {
        const validatedTrade = args.validatedTradeMembers?.get(member.ref);
        if (!validatedTrade || !hasOnlyKeys(validatedTrade as unknown as Record<string, unknown>, ["kind", "ref", "accountScope", "timestamp", "tradingDay"]) || validatedTrade.kind !== "reconstructed-trade" || validatedTrade.ref !== member.ref || validatedTrade.accountScope !== member.accountScope || !isCanonicalTimestamp(validatedTrade.timestamp) || validatedTrade.timestamp.epochNanoseconds !== member.timestamp.epochNanoseconds || validatedTrade.tradingDay !== member.tradingDay || derivedTradingDay(validatedTrade.timestamp, policy) !== validatedTrade.tradingDay) memberContextInvalid = true;
      }
      members.set(key, member);
    }
  }
  if (memberContextInvalid && args.groups.length === 0) return [{ code: "group-runtime-invalid", groupRef: "", message: "Financial group member or canonical execution context is invalid." }];
  const seen = new Set<string>(); let edges = 0;
  for (const group of args.groups) {
    if (!group || !hasOnlyKeys(group as unknown as Record<string, unknown>, ["version", "groupRef", "identityDigest", "accountScope", "relationship", "memberEventRefs", "memberTradeRefs", "observationRefs", "membership", "temporalExtent", "tradingDays", "accountingDay", "attribution"]) || !Array.isArray(group.memberEventRefs) || !Array.isArray(group.memberTradeRefs) || !Array.isArray(group.observationRefs) || !Array.isArray(group.tradingDays) || !group.attribution || !group.accountingDay || !group.temporalExtent || !hasOnlyKeys(group.temporalExtent as unknown as Record<string, unknown>, ["firstInstant", "lastInstant"]) || !hasOnlyKeys(group.accountingDay as unknown as Record<string, unknown>, group.accountingDay.state === "known" ? ["state", "value"] : ["state", "reason"]) || !hasOnlyKeys(group.attribution as unknown as Record<string, unknown>, group.attribution.state === "allocated" ? ["state", "authority", "allocations"] : ["state", "reason"])) { output.push({ code: "group-runtime-invalid", groupRef: group?.groupRef ?? "", message: "Financial group runtime shape is invalid or contains unsupported fields." }); continue; }
    if (group.version !== 1 || typeof group.groupRef !== "string" || !REF.test(group.groupRef) || seen.has(group.groupRef) || typeof group.accountScope !== "string" || group.accountScope !== args.accountScope || typeof group.identityDigest !== "string" || !/^[a-f0-9]{64}$/.test(group.identityDigest)) output.push({ code: "group-invalid", groupRef: typeof group.groupRef === "string" ? group.groupRef : "", message: "Financial group identity, deterministic digest, or account scope is invalid." });
    seen.add(typeof group.groupRef === "string" ? group.groupRef : "");
    if (memberContextInvalid) output.push({ code: "group-runtime-invalid", groupRef: typeof group.groupRef === "string" ? group.groupRef : "", message: "Financial group member context is invalid or duplicated." });
    if (!["reconstruction-sequence", "provider-reporting-group", "source-position-cycle"].includes(group.relationship) || !["complete", "incomplete", "unknown"].includes(group.membership) || !["known", "unattributed"].includes(group.accountingDay.state) || !["group-only", "unresolved", "conflicting", "allocated"].includes(group.attribution.state)) { output.push({ code: "group-runtime-invalid", groupRef: group.groupRef, message: "Financial group contains an invalid semantic discriminant." }); continue; }
    if ((group.accountingDay.state === "unattributed" && (typeof group.accountingDay.reason !== "string" || group.accountingDay.reason.length === 0 || group.accountingDay.reason.length > PHASE_2_RUNTIME_LIMITS.scalarLength)) || (group.attribution.state !== "allocated" && (typeof group.attribution.reason !== "string" || group.attribution.reason.length === 0 || group.attribution.reason.length > PHASE_2_RUNTIME_LIMITS.scalarLength))) { output.push({ code: "group-runtime-invalid", groupRef: group.groupRef, message: "Financial group unresolved states require bounded reasons." }); continue; }
    if (group.attribution.state === "allocated" && (!Array.isArray(group.attribution.allocations) || !group.attribution.authority)) { output.push({ code: "group-runtime-invalid", groupRef: group.groupRef, message: "Allocated financial group shape is invalid." }); continue; }
    const allocationCount = group.attribution?.state === "allocated" && Array.isArray(group.attribution.allocations) ? group.attribution.allocations.length : 0;
    edges += group.memberEventRefs.length + group.memberTradeRefs.length + group.observationRefs.length + allocationCount;
    if (edges > PHASE_2_RUNTIME_LIMITS.edges || group.memberEventRefs.length > CANONICAL_IMPORT_LIMITS.financialGroupMembers || group.memberTradeRefs.length > CANONICAL_IMPORT_LIMITS.financialGroupMembers || group.observationRefs.length > CANONICAL_IMPORT_LIMITS.financialGroupObservations || allocationCount > CANONICAL_IMPORT_LIMITS.financialGroupAllocations) { output.push({ code: "resource-limit", groupRef: group.groupRef, message: "Financial groups exceed the aggregate edge or per-group bound." }); continue; }
    if (group.identityDigest !== financialGroupIdentity(group)) output.push({ code: "group-invalid", groupRef: group.groupRef, message: "Financial group deterministic identity digest is inconsistent." });
    const memberContexts: FinancialGroupMemberContext[] = [];
    const eventRefs = group.memberEventRefs as readonly string[]; const tradeRefs = group.memberTradeRefs as readonly string[];
    const memberKeys = [...eventRefs.map((ref: string) => `execution:${ref}`), ...tradeRefs.map((ref: string) => `reconstructed-trade:${ref}`)];
    const memberKeySet = new Set(memberKeys); const observationRefSet = new Set(group.observationRefs);
    if (memberKeySet.size !== memberKeys.length || memberKeys.length === 0 || observationRefSet.size !== group.observationRefs.length) output.push({ code: "reference-missing", groupRef: group.groupRef, message: "Financial group membership and observation references must be non-empty/unique." });
    for (const key of memberKeys) {
      const member = members.get(key);
      if (!member || member.accountScope !== group.accountScope) output.push({ code: "reference-missing", groupRef: group.groupRef, message: "Financial group contains a missing member or a member from another account." });
      else memberContexts.push(member);
    }
    const first = parseCanonicalInstant(group.temporalExtent?.firstInstant); const last = parseCanonicalInstant(group.temporalExtent?.lastInstant);
    if (!first || !last || BigInt(first.epochNanoseconds) > BigInt(last.epochNanoseconds)) output.push({ code: "group-invalid", groupRef: group.groupRef, message: "Financial group temporal extent must use ordered strict canonical instants." });
    if (first && last && memberKeys.length > 0 && memberContexts.length === memberKeys.length) {
      const instants = memberContexts.map((member) => BigInt(member.timestamp.epochNanoseconds)); const min = instants.reduce((a, b) => a < b ? a : b); const max = instants.reduce((a, b) => a > b ? a : b);
      if (min !== BigInt(first.epochNanoseconds) || max !== BigInt(last.epochNanoseconds)) output.push({ code: "group-invalid", groupRef: group.groupRef, message: "Financial group temporal extent must equal its resolved member extent." });
    }
    const actualDays = [...new Set(memberContexts.map((member) => member.tradingDay))].sort(); const declaredDays = [...group.tradingDays];
    if (declaredDays.some((day) => !validDay(day)) || new Set(declaredDays).size !== declaredDays.length || JSON.stringify([...declaredDays].sort()) !== JSON.stringify(actualDays)) output.push({ code: "group-invalid", groupRef: group.groupRef, message: "Financial group trading days must exactly match resolved members." });
    if (group.accountingDay.state === "known" && (group.membership !== "complete" || actualDays.length !== 1 || group.accountingDay.value !== actualDays[0])) output.push({ code: "cross-day-attribution", groupRef: group.groupRef, message: "A group accounting day requires complete membership and one validated member day; cross-day or incomplete totals remain unattributed." });
    for (const ref of group.observationRefs) {
      const observation = observations.get(ref);
      if (!observation || observation.scope.kind !== "financial-group" || observation.scope.groupRef !== group.groupRef) output.push({ code: "reference-missing", groupRef: group.groupRef, message: "Financial group observation scope does not match the group." });
      else if (group.attribution.state === "allocated") {
        if (observationIssues.some((issue) => issue.observationRef === ref)) output.push({ code: "allocation-invalid", groupRef: group.groupRef, message: "Allocated group observations must be valid." });
      }
    }
    if (group.attribution.state !== "allocated") continue;
    const groupObservations = (group.observationRefs as readonly string[]).map((ref: string) => observations.get(ref)).filter((item: FinancialObservation | undefined): item is FinancialObservation => !!item);
    const additive = additiveFinancialObservations(groupObservations);
    const additiveRefs = additive.ok ? new Set(additive.observations.map((item) => item.observationRef)) : new Set<string>();
    if (!additive.ok) output.push({ code: "allocation-invalid", groupRef: group.groupRef, message: "Financial group observations cannot be resolved into a non-overlapping additive set." });
    if (additive.ok && additive.observations.some((item) => item.authority !== "authoritative" || item.completeness !== "complete" || item.amount.state !== "known")) output.push({ code: "allocation-invalid", groupRef: group.groupRef, message: "Allocated financial facts must be complete, authoritative, and known." });
    if (group.membership !== "complete") output.push({ code: "group-invalid", groupRef: group.groupRef, message: "Allocated financial attribution requires complete group membership." });
    const authority = group.attribution.authority;
    const resolvedTradeMembers = new Map<string, FinancialGroupMemberContext>();
    for (const ref of tradeRefs) { const member = args.validatedTradeMembers?.get(ref); if (member) resolvedTradeMembers.set(ref, member); }
    const allocationContext: FinancialAllocationContext = { members: memberContexts, executionEvents: eventRefs.map((ref) => executions.get(ref)).filter((item): item is CanonicalExecutionEvent => !!item), validatedTradeMembers: resolvedTradeMembers, tradingDayPolicy: policy! };
    const allocationDigest = policyValid && memberContexts.length === memberKeys.length ? financialAllocationDigest(group, groupObservations, allocationContext) : "";
    const provenance = authority && Array.isArray(authority.provenanceRefs) ? authority.provenanceRefs : [];
    let authorityValid = !!authority && hasOnlyKeys(authority as unknown as Record<string, unknown>, authority.basis === "user-confirmed" ? ["basis", "confirmationRef", "provenanceRefs"] : ["basis", "allocationDigest", "provenanceRefs"]) && provenance.length > 0 && provenance.length <= CANONICAL_IMPORT_LIMITS.provenancePerValue && provenance.every((ref: string) => args.provenanceRefs.has(ref)) && new Set(provenance).size === provenance.length;
    if (authority?.basis === "user-confirmed") {
      const confirmation = args.confirmations.get(authority.confirmationRef); const context = args.confirmationContext;
      const validation = context && confirmation ? validateMappingConfirmations({ confirmations: [confirmation], ...context }) : null;
      authorityValid &&= !!allocationDigest && !!context && !!confirmation && validation?.issues.length === 0 && validation.byRef.has(confirmation.confirmationRef) && confirmationMatches(confirmation, { kind: "financial-allocation", target: group.groupRef, acceptedValue: allocationDigest });
    }
    else if (authority?.basis === "source-reported") {
      authorityValid &&= !!allocationDigest && authority.allocationDigest === allocationDigest && provenance.every((ref: string) => {
        const binding = args.provenanceBindings?.get(ref);
        return binding?.target === `financial-allocation:${group.groupRef}` && binding.normalizedValue === allocationDigest;
      });
    }
    else authorityValid = false;
    if (!authorityValid) output.push({ code: "allocation-authority-missing", groupRef: group.groupRef, message: "Exact arithmetic does not authorize attribution; source or user-confirmed allocation evidence is required." });
    const byObservation = new Map<string, FinancialAllocation[]>(); const targetKeys = new Set<string>();
    for (const allocation of group.attribution.allocations) {
      if (!allocation || !hasOnlyKeys(allocation as unknown as Record<string, unknown>, ["observationRef", "target", "tradingDay", "amount"]) || !allocation.target || typeof allocation.target !== "object" || typeof allocation.observationRef !== "string" || typeof allocation.tradingDay !== "string" || typeof allocation.amount !== "string" || allocation.amount.length > PHASE_2_RUNTIME_LIMITS.decimalLength) {
        output.push({ code: "allocation-invalid", groupRef: group.groupRef, message: "Financial allocation runtime shape or amount exceeds its bound." });
        continue;
      }
      const targetRef = allocation.target?.kind === "execution" ? allocation.target.eventRef : allocation.target?.kind === "reconstructed-trade" ? allocation.target.tradeRef : "";
      const member = members.get(`${allocation.target?.kind}:${targetRef}`); const key = `${allocation.observationRef}|${allocation.target?.kind}|${targetRef}`;
      const observation = observations.get(allocation.observationRef);
      const parsedAmount = parseDecimal(allocation.amount);
      const isCost = observation ? ["commission", "execution-fee", "other-fee", "total-execution-cost"].includes(observation.metric) : false;
      const valid = hasOnlyKeys(allocation.target as unknown as Record<string, unknown>, allocation.target?.kind === "execution" ? ["kind", "eventRef"] : ["kind", "tradeRef"]) && observationRefSet.has(allocation.observationRef) && additiveRefs.has(allocation.observationRef) && memberKeySet.has(`${allocation.target?.kind}:${targetRef}`) && !targetKeys.has(key) && member && member.accountScope === group.accountScope && member.tradingDay === allocation.tradingDay && parsedAmount !== null && (!isCost || compareDecimal(parsedAmount, parseDecimal("0")!) >= 0);
      if (!valid) output.push({ code: "allocation-invalid", groupRef: group.groupRef, message: "Financial allocation target, day, amount, or resolved membership is invalid." });
      targetKeys.add(key); const list = byObservation.get(allocation.observationRef) ?? []; list.push(allocation); byObservation.set(allocation.observationRef, list);
    }
    for (const ref of additiveRefs) {
      const observation = observations.get(ref); const allocations = byObservation.get(ref) ?? [];
      if (!observation || observation.amount.state !== "known" || allocations.length === 0) { output.push({ code: "allocation-not-conserved", groupRef: group.groupRef, message: "Every known group observation requires a complete exact allocation." }); continue; }
      let total = parseDecimal("0")!;
      for (const allocation of allocations) { const amount = parseDecimal(allocation.amount); if (!amount) continue; const scale = Math.max(total.scale, amount.scale); total = { units: total.units * 10n ** BigInt(scale - total.scale) + amount.units * 10n ** BigInt(scale - amount.scale), scale }; }
      if (compareDecimal(total, parseDecimal(observation.amount.value.value)!) !== 0) output.push({ code: "allocation-not-conserved", groupRef: group.groupRef, message: "Financial allocations must conserve the authoritative group amount exactly." });
    }
  }
  return output.values;
}
