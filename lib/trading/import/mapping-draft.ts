import { CSV_LIMITS } from "./csv.ts";
import {
  hasOnlyKeys,
  inspectBoundedJson,
  isPlainRecord,
  PHASE_2_RUNTIME_LIMITS,
} from "./contract-runtime.ts";
import {
  isCanonicalMappingTarget,
  isMappingEntryRuntimeValid,
  MAPPING_SPEC_LIMITS,
  isMoneyDenominationBindings,
  type MoneyDenominationBinding,
  type ActionMappingEntry,
  type GenericMappingSpecification,
  type MappingEntry,
} from "./mapping-spec.ts";
import {
  decodeImportWorkflowContext,
  PHASE_3_WORKFLOW_LIMITS,
  type ImportWorkflowContext,
  type WorkflowContractFailureCode,
  type WorkflowContractResult,
} from "./workflow-contract.ts";
import {
  decodeExecutionCostTotalDeclaration,
  EXECUTION_COST_TOTAL_TARGET,
} from "./execution-cost-contract.ts";

export interface ImportDraftAction {
  mappings: readonly ActionMappingEntry[];
  quantitySign: GenericMappingSpecification["action"]["quantitySign"] | null;
}

export type ImportDraftTimezone =
  | { kind: "from-source" }
  | { kind: "confirmed"; value: string };

export interface ImportDraftTime {
  format: string | null;
  timezone: ImportDraftTimezone | null;
  dstFold: GenericMappingSpecification["time"]["dstFold"] | null;
}

export interface ImportDraftCurrency {
  source: GenericMappingSpecification["currency"]["source"] | null;
  value: string | null;
  allowMixed: boolean | null;
}

export interface ImportDraftFeeSemantics {
  sign: GenericMappingSpecification["feeSemantics"]["sign"] | null;
  includes: GenericMappingSpecification["feeSemantics"]["includes"] | null;
}

export interface ImportDraftExternalNamespace {
  issuer: string;
  scope: string | null;
}

export interface ImportDraftExternalIdentifiers {
  execution: ImportDraftExternalNamespace | null;
  order: ImportDraftExternalNamespace | null;
  "provider-account": ImportDraftExternalNamespace | null;
}

export interface ImportMappingDraft {
  version: 1;

  entries: readonly MappingEntry[];
  ignoredColumns: readonly number[];

  action: ImportDraftAction | null;
  time: ImportDraftTime | null;
  currency: ImportDraftCurrency | null;
  feeSemantics: ImportDraftFeeSemantics | null;

  externalIdentifiers: ImportDraftExternalIdentifiers;

  financialSemantics: NonNullable<
    GenericMappingSpecification["financialSemantics"]
  >;

  workflowContext: ImportWorkflowContext | null;
  providerPreset?: { presetId: string; presetVersion: 1; structuralSchemaFingerprint: string };
  moneyDenominations?: readonly MoneyDenominationBinding[];
}

const DRAFT_KEYS = [
  "version",
  "entries",
  "ignoredColumns",
  "action",
  "time",
  "currency",
  "feeSemantics",
  "externalIdentifiers",
  "financialSemantics",
  "workflowContext",
] as const;

function hasExactKeys(value: unknown, keys: readonly string[]): value is Record<string, unknown> {
  return hasOnlyKeys(value, keys) && keys.every((key) => Object.hasOwn(value as object, key));
}

function resourceFailure(): WorkflowContractResult<never> {
  return { ok: false, code: "workflow-resource-limit" };
}

function runtimeFailure(): WorkflowContractResult<never> {
  return { ok: false, code: "workflow-runtime-invalid" };
}

function inspectDraftInput(value: unknown): WorkflowContractFailureCode | null {
  try {
    const issue = inspectBoundedJson(value);
    if (!issue) return null;
    return issue.code === "resource-limit"
      ? "workflow-resource-limit"
      : "workflow-runtime-invalid";
  } catch {
    return "workflow-runtime-invalid";
  }
}

function jsonBytes(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value)).byteLength;
}

function scalarTooLong(
  value: unknown,
  max: number = PHASE_2_RUNTIME_LIMITS.scalarLength,
): boolean {
  return typeof value === "string" && value.length > max;
}

function mappingEntryResourceExceeded(value: unknown): boolean {
  if (!isPlainRecord(value)) return false;
  const transforms = value.transforms;
  if (Array.isArray(transforms) && transforms.length > PHASE_2_RUNTIME_LIMITS.transformsPerMapping) {
    return true;
  }
  const input = value.input;
  if (!isPlainRecord(input)) return false;
  if (input.kind === "column") return scalarTooLong(input.header);
  if (input.kind === "constant") {
    return scalarTooLong(input.value) || scalarTooLong(input.confirmationRef, 160);
  }
  if (input.kind === "compose") {
    if (Array.isArray(input.inputs) && input.inputs.length > MAPPING_SPEC_LIMITS.compositionInputs) {
      return true;
    }
    if (scalarTooLong(input.separator, 16)) return true;
    return Array.isArray(input.inputs)
      && input.inputs.some((part) => isPlainRecord(part) && scalarTooLong(part.header));
  }
  if (input.kind === "unavailable") return scalarTooLong(input.reason);
  return false;
}

function draftResourceExceeded(input: Record<string, unknown>): boolean {
  if (Array.isArray(input.entries)) {
    if (input.entries.length > MAPPING_SPEC_LIMITS.entries) return true;
    if (input.entries.some(mappingEntryResourceExceeded)) return true;
  }
  if (Array.isArray(input.ignoredColumns) && input.ignoredColumns.length > MAPPING_SPEC_LIMITS.ignoredColumns) {
    return true;
  }
  if (isPlainRecord(input.action) && Array.isArray(input.action.mappings)) {
    if (input.action.mappings.length > MAPPING_SPEC_LIMITS.actionMappings) return true;
    if (input.action.mappings.some((item) => isPlainRecord(item) && scalarTooLong(item.sourceValue))) {
      return true;
    }
  }
  if (isPlainRecord(input.time)) {
    if (scalarTooLong(input.time.format)) return true;
    if (isPlainRecord(input.time.timezone) && scalarTooLong(input.time.timezone.value)) return true;
  }
  if (isPlainRecord(input.currency) && scalarTooLong(input.currency.value)) return true;
  if (isPlainRecord(input.externalIdentifiers)) {
    for (const key of ["execution", "order", "provider-account"] as const) {
      const namespace = input.externalIdentifiers[key];
      if (isPlainRecord(namespace) && (scalarTooLong(namespace.issuer) || scalarTooLong(namespace.scope))) {
        return true;
      }
    }
  }
  if (Array.isArray(input.financialSemantics)) {
    if (input.financialSemantics.length > MAPPING_SPEC_LIMITS.entries) return true;
    for (const item of input.financialSemantics) {
      if (!isPlainRecord(item)) continue;
      if ([item.target, item.scope, item.basis, item.authority, item.completeness]
        .some((value) => scalarTooLong(value))) {
        return true;
      }
      if (item.target === EXECUTION_COST_TOTAL_TARGET
        && isPlainRecord(item.executionCostTotal)
        && Array.isArray(item.executionCostTotal.includesComponentTargets)
        && item.executionCostTotal.includesComponentTargets.length > 3) return true;
    }
  }
  return false;
}

function validAction(value: unknown): value is ImportDraftAction {
  if (!hasExactKeys(value, ["mappings", "quantitySign"]) || !Array.isArray(value.mappings)) return false;
  if (!value.mappings.every((item) =>
    hasExactKeys(item, ["sourceValue", "side", "positionEffect"])
    && typeof item.sourceValue === "string"
    && item.sourceValue.length <= PHASE_2_RUNTIME_LIMITS.scalarLength
    && (item.side === "buy" || item.side === "sell")
    && (item.positionEffect === "unspecified" || item.positionEffect === "open" || item.positionEffect === "close")
  )) return false;
  return value.quantitySign === null
    || value.quantitySign === "unsigned"
    || value.quantitySign === "signed-positive-buy"
    || value.quantitySign === "signed-positive-sell";
}

function validTimezone(value: unknown): value is ImportDraftTimezone {
  if (!isPlainRecord(value) || typeof value.kind !== "string") return false;
  if (value.kind === "from-source") return hasExactKeys(value, ["kind"]);
  return value.kind === "confirmed"
    && hasExactKeys(value, ["kind", "value"])
    && typeof value.value === "string"
    && value.value.length <= PHASE_2_RUNTIME_LIMITS.scalarLength;
}

function validTime(value: unknown): value is ImportDraftTime {
  if (!hasExactKeys(value, ["format", "timezone", "dstFold"])) return false;
  return (value.format === null || (typeof value.format === "string" && value.format.length <= PHASE_2_RUNTIME_LIMITS.scalarLength))
    && (value.timezone === null || validTimezone(value.timezone))
    && (value.dstFold === null || value.dstFold === "require-per-value" || value.dstFold === "earlier" || value.dstFold === "later");
}

function validCurrency(value: unknown): value is ImportDraftCurrency {
  if (!hasExactKeys(value, ["source", "value", "allowMixed"])) return false;
  return (value.source === null || value.source === "row" || value.source === "file")
    && (value.value === null || (typeof value.value === "string" && value.value.length <= PHASE_2_RUNTIME_LIMITS.scalarLength))
    && (value.allowMixed === null || typeof value.allowMixed === "boolean");
}

function validFeeSemantics(value: unknown): value is ImportDraftFeeSemantics {
  if (!hasExactKeys(value, ["sign", "includes"])) return false;
  return (value.sign === null || value.sign === "cost-positive" || value.sign === "cost-negative")
    && (value.includes === null
      || value.includes === "commission"
      || value.includes === "execution-fee"
      || value.includes === "other-fee"
      || value.includes === "total-execution-cost");
}

function validNamespace(value: unknown): value is ImportDraftExternalNamespace {
  return hasExactKeys(value, ["issuer", "scope"])
    && typeof value.issuer === "string"
    && value.issuer.length <= PHASE_2_RUNTIME_LIMITS.scalarLength
    && (value.scope === null || (typeof value.scope === "string" && value.scope.length <= PHASE_2_RUNTIME_LIMITS.scalarLength));
}

function validExternalIdentifiers(value: unknown): value is ImportDraftExternalIdentifiers {
  if (!hasExactKeys(value, ["execution", "order", "provider-account"])) return false;
  return [value.execution, value.order, value["provider-account"]]
    .every((namespace) => namespace === null || validNamespace(namespace));
}

function validFinancialSemantics(
  value: unknown,
): value is NonNullable<GenericMappingSpecification["financialSemantics"]> {
  if (!Array.isArray(value)) return false;
  return value.every((item) => {
    if (isPlainRecord(item) && item.target === EXECUTION_COST_TOTAL_TARGET) {
      return hasExactKeys(item, ["target", "scope", "basis", "authority", "completeness", "executionCostTotal"])
        && item.scope === "execution"
        && (item.basis === "source-reported" || item.basis === "user-confirmed")
        && (item.authority === "authoritative" || item.authority === "advisory")
        && (item.completeness === "complete" || item.completeness === "partial" || item.completeness === "unknown")
        && decodeExecutionCostTotalDeclaration(item.executionCostTotal).ok;
    }
    return hasExactKeys(item, ["target", "scope", "basis", "authority", "completeness"])
      && isCanonicalMappingTarget(item.target)
      && item.target.startsWith("financial.")
      && item.target !== EXECUTION_COST_TOTAL_TARGET
      && (item.scope === "execution" || item.scope === "reconstructed-trade" || item.scope === "financial-group" || item.scope === "source-file")
      && (item.basis === "source-reported" || item.basis === "user-confirmed")
      && (item.authority === "authoritative" || item.authority === "advisory")
      && (item.completeness === "complete" || item.completeness === "partial" || item.completeness === "unknown");
  });
}

export function createEmptyImportMappingDraft(): ImportMappingDraft {
  return {
    version: 1,
    entries: [],
    ignoredColumns: [],
    action: null,
    time: null,
    currency: null,
    feeSemantics: null,
    externalIdentifiers: {
      execution: null,
      order: null,
      "provider-account": null,
    },
    financialSemantics: [],
    workflowContext: null,
  };
}

export function decodeImportMappingDraft(input: unknown): WorkflowContractResult<ImportMappingDraft> {
  const inspection = inspectDraftInput(input);
  if (inspection) return { ok: false, code: inspection };
  if (!isPlainRecord(input) || !hasOnlyKeys(input, [...DRAFT_KEYS, "providerPreset", "moneyDenominations"]) || !DRAFT_KEYS.every(key => Object.hasOwn(input, key))) return runtimeFailure();
  if (input.providerPreset !== undefined && (!hasExactKeys(input.providerPreset, ["presetId", "presetVersion", "structuralSchemaFingerprint"]) || !["ttp/desktop-executions", "ttp/web-executions", "ibkr/flex-stock-executions", "tradovate/fills"].includes(String(input.providerPreset.presetId)) || input.providerPreset.presetVersion !== 1 || typeof input.providerPreset.structuralSchemaFingerprint !== "string" || !/^[a-f0-9]{64}$/.test(input.providerPreset.structuralSchemaFingerprint))) return runtimeFailure();
  if (input.moneyDenominations !== undefined && (!isMoneyDenominationBindings(input.moneyDenominations) || input.moneyDenominations.length > 0 && (!Array.isArray(input.entries) || !input.entries.some(entry => isPlainRecord(entry) && entry.target === "financial.commission")))) return runtimeFailure();
  if (input.version !== 1) {
    return Number.isSafeInteger(input.version)
      ? { ok: false, code: "workflow-version-unsupported" }
      : runtimeFailure();
  }
  if (jsonBytes(input) > PHASE_3_WORKFLOW_LIMITS.draftDocumentBytes) return resourceFailure();
  if (draftResourceExceeded(input)) return resourceFailure();

  if (
    !Array.isArray(input.entries)
    || !input.entries.every(isMappingEntryRuntimeValid)
    || !Array.isArray(input.ignoredColumns)
    || !input.ignoredColumns.every((ordinal) =>
      Number.isSafeInteger(ordinal) && (ordinal as number) >= 0 && (ordinal as number) < CSV_LIMITS.columns
    )
    || (input.action !== null && !validAction(input.action))
    || (input.time !== null && !validTime(input.time))
    || (input.currency !== null && !validCurrency(input.currency))
    || (input.feeSemantics !== null && !validFeeSemantics(input.feeSemantics))
    || !validExternalIdentifiers(input.externalIdentifiers)
    || !validFinancialSemantics(input.financialSemantics)
  ) return runtimeFailure();

  if (input.workflowContext !== null) {
    const context = decodeImportWorkflowContext(input.workflowContext);
    if (!context.ok) return context;
  }

  return {
    ok: true,
    value: JSON.parse(JSON.stringify(input)) as ImportMappingDraft,
  };
}
