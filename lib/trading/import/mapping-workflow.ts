import {
  inspectBoundedJson,
  PHASE_2_RUNTIME_LIMITS,
} from "./contract-runtime.ts";
import { digest } from "./event-identity.ts";
import {
  createEmptyImportMappingDraft,
  decodeImportMappingDraft,
  type ImportDraftAction,
  type ImportDraftCurrency,
  type ImportDraftExternalNamespace,
  type ImportDraftFeeSemantics,
  type ImportDraftTime,
  type ImportMappingDraft,
} from "./mapping-draft.ts";
import {
  actionSemanticsDigest,
  COMMISSION_DENOMINATION_TARGET,
  COMMISSION_DENOMINATION_CONFIRMATION_REF,
  moneyDenominationConfirmationValue,
  isCanonicalMappingTarget,
  isMappingSpecificationRuntimeValid,
  mappingSpecificationDigest,
  MAPPING_SPEC_LIMITS,
  validateMappingSpecification,
  type CanonicalMappingTarget,
  type GenericMappingSpecification,
  type MappingEntry,
  type MappingSpecIssue,
} from "./mapping-spec.ts";
import type {
  MappingConfirmation,
  MappingConfirmationKind,
} from "./provenance.ts";
import {
  decodeRetainedImportSource,
  type RetainedSourceFailure,
} from "./retained-source.ts";
import { fingerprintSourceSchema } from "./schema-fingerprint.ts";
import {
  decodeImportWorkflowContext,
  getImportMappingRevision,
  PHASE_3_WORKFLOW_LIMITS,
  type ImportMappingReadiness,
  type ImportWorkflowContext,
  type WorkflowContractFailureCode,
  type WorkflowContractResult,
} from "./workflow-contract.ts";
import {
  EXECUTION_COST_TOTAL_CONFIRMATION_REF,
  EXECUTION_COST_TOTAL_TARGET,
  executionCostTotalConfirmationValue,
} from "./execution-cost-contract.ts";

export type ImportDraftExternalIdentifierKind =
  | "execution"
  | "order"
  | "provider-account";

export type ImportMappingDraftEdit =
  | { version: 1; kind: "set-entry"; entry: MappingEntry }
  | { version: 1; kind: "remove-entry"; target: CanonicalMappingTarget }
  | { version: 1; kind: "set-ignored-columns"; ordinals: readonly number[] }
  | { version: 1; kind: "set-action"; value: ImportDraftAction | null }
  | { version: 1; kind: "set-time"; value: ImportDraftTime | null }
  | { version: 1; kind: "set-currency"; value: ImportDraftCurrency | null }
  | { version: 1; kind: "set-fee-semantics"; value: ImportDraftFeeSemantics | null }
  | {
      version: 1;
      kind: "set-external-identifier";
      identifier: ImportDraftExternalIdentifierKind;
      value: ImportDraftExternalNamespace | null;
    }
  | {
      version: 1;
      kind: "set-financial-semantics";
      value: ImportMappingDraft["financialSemantics"];
    }
  | { version: 1; kind: "set-money-denominations"; value: NonNullable<ImportMappingDraft["moneyDenominations"]> }
  | { version: 1; kind: "set-workflow-context"; value: ImportWorkflowContext | null };

export interface ImportMappingDraftEvaluationInput {
  version: 1;
  source: unknown;
  draft: unknown;
  confirmations: unknown;
}

export interface ImportMappingConfirmationRequest {
  version: 1;
  confirmationRef: string;
  kind: MappingConfirmationKind;
  target: string;
  context: null;
  schemaFingerprint: string;
  mappingDigest: string;
  mappingRevision: number;
  acceptedValue: string;
}

export type ImportMappingDraftDiagnosticCode =
  | "draft-action-required"
  | "draft-time-required"
  | "draft-currency-required"
  | "draft-fee-semantics-required"
  | "draft-workflow-context-required"
  | MappingSpecIssue["code"];

export interface ImportMappingDraftDiagnostic {
  code: ImportMappingDraftDiagnosticCode;
  target: string | null;
  message: string;
  source: "draft" | "phase-2";
  blocking: true;
}

export interface ImportMappingDraftEvaluation {
  version: 1;
  readiness: ImportMappingReadiness;
  structuralSchemaFingerprint: string;
  specification: GenericMappingSpecification | null;
  mappingDigest: string | null;
  mappingRevision: number | null;
  confirmationRequests: readonly ImportMappingConfirmationRequest[];
  diagnostics: readonly ImportMappingDraftDiagnostic[];
}

export type ImportMappingWorkflowResult<T> =
  | { ok: true; value: T }
  | RetainedSourceFailure
  | { ok: false; code: WorkflowContractFailureCode };

const EDIT_KEYS: Readonly<Record<ImportMappingDraftEdit["kind"], readonly string[]>> = {
  "set-entry": ["version", "kind", "entry"],
  "remove-entry": ["version", "kind", "target"],
  "set-ignored-columns": ["version", "kind", "ordinals"],
  "set-action": ["version", "kind", "value"],
  "set-time": ["version", "kind", "value"],
  "set-currency": ["version", "kind", "value"],
  "set-fee-semantics": ["version", "kind", "value"],
  "set-external-identifier": ["version", "kind", "identifier", "value"],
  "set-financial-semantics": ["version", "kind", "value"],
  "set-money-denominations": ["version", "kind", "value"],
  "set-workflow-context": ["version", "kind", "value"],
};

const DRAFT_DIAGNOSTICS = {
  action: {
    code: "draft-action-required",
    target: "action",
    message: "Action and quantity-sign semantics must be specified.",
  },
  time: {
    code: "draft-time-required",
    target: "timestamp",
    message: "Timestamp format, timezone, and DST-fold semantics must be specified.",
  },
  currency: {
    code: "draft-currency-required",
    target: "currency",
    message: "Currency source and interpretation must be specified.",
  },
  fee: {
    code: "draft-fee-semantics-required",
    target: "financial",
    message: "Fee sign and inclusion semantics must be specified.",
  },
  workflow: {
    code: "draft-workflow-context-required",
    target: "workflow-context",
    message: "Execution row granularity and source precision must be specified.",
  },
} as const;

function workflowFailure(code: WorkflowContractFailureCode): WorkflowContractResult<never> {
  return { ok: false, code };
}

function exactRecordValues(
  input: unknown,
  keys: readonly string[],
): Record<string, unknown> | null {
  try {
    if (input === null || typeof input !== "object" || Array.isArray(input)) return null;
    const prototype = Object.getPrototypeOf(input);
    if (prototype !== Object.prototype && prototype !== null) return null;
    if (Object.getOwnPropertySymbols(input).length !== 0) return null;
    const names = Object.getOwnPropertyNames(input);
    if (names.length !== keys.length || keys.some((key) => !names.includes(key))) return null;
    const values = Object.create(null) as Record<string, unknown>;
    for (const key of keys) {
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) return null;
      values[key] = descriptor.value;
    }
    return values;
  } catch {
    return null;
  }
}

function jsonBytes(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value)).byteLength;
}

function draftWith(
  key: keyof ImportMappingDraft,
  value: unknown,
): WorkflowContractResult<ImportMappingDraft> {
  return decodeImportMappingDraft({ ...createEmptyImportMappingDraft(), [key]: value });
}

export function decodeImportMappingDraftEdit(
  input: unknown,
): WorkflowContractResult<ImportMappingDraftEdit> {
  try {
    const inspection = inspectBoundedJson(input);
    if (inspection) {
      return workflowFailure(inspection.code === "resource-limit"
        ? "workflow-resource-limit"
        : "workflow-runtime-invalid");
    }
    if (input === null || typeof input !== "object" || Array.isArray(input)) {
      return workflowFailure("workflow-runtime-invalid");
    }
    const prototype = Object.getPrototypeOf(input);
    if (prototype !== Object.prototype && prototype !== null) {
      return workflowFailure("workflow-runtime-invalid");
    }
    const kindDescriptor = Object.getOwnPropertyDescriptor(input, "kind");
    const versionDescriptor = Object.getOwnPropertyDescriptor(input, "version");
    if (!kindDescriptor
      || !("value" in kindDescriptor)
      || kindDescriptor.enumerable !== true
      || typeof kindDescriptor.value !== "string") {
      return workflowFailure("workflow-runtime-invalid");
    }
    if (!versionDescriptor
      || !("value" in versionDescriptor)
      || versionDescriptor.enumerable !== true) {
      return workflowFailure("workflow-runtime-invalid");
    }
    if (versionDescriptor.value !== 1) {
      return workflowFailure(Number.isSafeInteger(versionDescriptor.value)
        ? "workflow-version-unsupported"
        : "workflow-runtime-invalid");
    }
    if (!Object.hasOwn(EDIT_KEYS, kindDescriptor.value)) {
      return workflowFailure("workflow-runtime-invalid");
    }
    const kind = kindDescriptor.value as ImportMappingDraftEdit["kind"];
    const values = exactRecordValues(input, EDIT_KEYS[kind]);
    if (!values) return workflowFailure("workflow-runtime-invalid");
    if (jsonBytes(input) > PHASE_3_WORKFLOW_LIMITS.draftDocumentBytes) {
      return workflowFailure("workflow-resource-limit");
    }

    if (kind === "set-entry") {
      const decoded = draftWith("entries", [values.entry]);
      if (!decoded.ok) return decoded;
      return { ok: true, value: { version: 1, kind, entry: decoded.value.entries[0]! } };
    }
    if (kind === "remove-entry") {
      if (!isCanonicalMappingTarget(values.target)) return workflowFailure("workflow-runtime-invalid");
      return { ok: true, value: { version: 1, kind, target: values.target } };
    }
    if (kind === "set-ignored-columns") {
      const decoded = draftWith("ignoredColumns", values.ordinals);
      if (!decoded.ok) return decoded;
      return { ok: true, value: { version: 1, kind, ordinals: decoded.value.ignoredColumns } };
    }
    if (kind === "set-action") {
      const decoded = draftWith("action", values.value);
      if (!decoded.ok) return decoded;
      return { ok: true, value: { version: 1, kind, value: decoded.value.action } };
    }
    if (kind === "set-time") {
      const decoded = draftWith("time", values.value);
      if (!decoded.ok) return decoded;
      return { ok: true, value: { version: 1, kind, value: decoded.value.time } };
    }
    if (kind === "set-currency") {
      const decoded = draftWith("currency", values.value);
      if (!decoded.ok) return decoded;
      return { ok: true, value: { version: 1, kind, value: decoded.value.currency } };
    }
    if (kind === "set-fee-semantics") {
      const decoded = draftWith("feeSemantics", values.value);
      if (!decoded.ok) return decoded;
      return { ok: true, value: { version: 1, kind, value: decoded.value.feeSemantics } };
    }
    if (kind === "set-external-identifier") {
      if (values.identifier !== "execution"
        && values.identifier !== "order"
        && values.identifier !== "provider-account") {
        return workflowFailure("workflow-runtime-invalid");
      }
      const identifier = values.identifier;
      const decoded = draftWith("externalIdentifiers", {
        execution: null,
        order: null,
        "provider-account": null,
        [identifier]: values.value,
      });
      if (!decoded.ok) return decoded;
      return {
        ok: true,
        value: { version: 1, kind, identifier, value: decoded.value.externalIdentifiers[identifier] },
      };
    }
    if (kind === "set-financial-semantics") {
      const decoded = draftWith("financialSemantics", values.value);
      if (!decoded.ok) return decoded;
      return { ok: true, value: { version: 1, kind, value: decoded.value.financialSemantics } };
    }
    if (kind === "set-money-denominations") {
      const decoded = decodeImportMappingDraft({ ...createEmptyImportMappingDraft(), entries: [{ target: "financial.commission", input: {kind: "unavailable", state: "unknown", reason: "Edit validation"}, transforms: [], optional: true }], moneyDenominations: values.value });
      if (!decoded.ok) return decoded;
      return { ok: true, value: {version: 1, kind, value: decoded.value.moneyDenominations!} };
    }
    if (values.value === null) {
      return { ok: true, value: { version: 1, kind, value: null } };
    }
    const context = decodeImportWorkflowContext(values.value);
    if (!context.ok) return context;
    return { ok: true, value: { version: 1, kind, value: context.value } };
  } catch {
    return workflowFailure("workflow-runtime-invalid");
  }
}

export function applyImportMappingDraftEdit(
  draft: unknown,
  edit: unknown,
): WorkflowContractResult<ImportMappingDraft> {
  const decodedDraft = decodeImportMappingDraft(draft);
  if (!decodedDraft.ok) return decodedDraft;
  const decodedEdit = decodeImportMappingDraftEdit(edit);
  if (!decodedEdit.ok) return decodedEdit;

  const next: ImportMappingDraft = JSON.parse(JSON.stringify(decodedDraft.value)) as ImportMappingDraft;
  const operation = decodedEdit.value;
  switch (operation.kind) {
    case "set-entry": {
      let replaced = false;
      const entries: MappingEntry[] = [];
      for (const entry of next.entries) {
        if (entry.target !== operation.entry.target) {
          entries.push(entry);
        } else if (!replaced) {
          entries.push(operation.entry);
          replaced = true;
        }
      }
      if (!replaced) entries.push(operation.entry);
      return decodeImportMappingDraft({ ...next, entries });
    }
    case "remove-entry":
      return decodeImportMappingDraft({
        ...next,
        entries: next.entries.filter((entry) => entry.target !== operation.target),
        ...(operation.target === "financial.commission" && next.moneyDenominations !== undefined ? { moneyDenominations: [] } : {}),
      });
    case "set-ignored-columns":
      return decodeImportMappingDraft({ ...next, ignoredColumns: [...operation.ordinals] });
    case "set-action":
      return decodeImportMappingDraft({ ...next, action: operation.value });
    case "set-time":
      return decodeImportMappingDraft({ ...next, time: operation.value });
    case "set-currency":
      return decodeImportMappingDraft({ ...next, currency: operation.value });
    case "set-fee-semantics":
      return decodeImportMappingDraft({ ...next, feeSemantics: operation.value });
    case "set-external-identifier":
      return decodeImportMappingDraft({
        ...next,
        externalIdentifiers: {
          ...next.externalIdentifiers,
          [operation.identifier]: operation.value,
        },
      });
    case "set-financial-semantics":
      return decodeImportMappingDraft({ ...next, financialSemantics: operation.value });
    case "set-money-denominations":
      return decodeImportMappingDraft({ ...next, moneyDenominations: operation.value });
    case "set-workflow-context":
      return decodeImportMappingDraft({ ...next, workflowContext: operation.value });
  }
}

function draftDiagnostic(
  value: (typeof DRAFT_DIAGNOSTICS)[keyof typeof DRAFT_DIAGNOSTICS],
): ImportMappingDraftDiagnostic {
  return { ...value, source: "draft", blocking: true };
}

function missingAssemblyDiagnostics(draft: ImportMappingDraft): ImportMappingDraftDiagnostic[] {
  const diagnostics: ImportMappingDraftDiagnostic[] = [];
  if (!draft.action || draft.action.quantitySign === null) {
    diagnostics.push(draftDiagnostic(DRAFT_DIAGNOSTICS.action));
  }
  if (!draft.time || draft.time.format === null || draft.time.timezone === null || draft.time.dstFold === null) {
    diagnostics.push(draftDiagnostic(DRAFT_DIAGNOSTICS.time));
  }
  if (!draft.currency
    || draft.currency.source === null
    || draft.currency.allowMixed === null
    || (draft.currency.source === "file" && (!draft.currency.value || draft.currency.value.length === 0))) {
    diagnostics.push(draftDiagnostic(DRAFT_DIAGNOSTICS.currency));
  }
  if (!draft.feeSemantics
    || draft.feeSemantics.sign === null
    || draft.feeSemantics.includes === null) {
    diagnostics.push(draftDiagnostic(DRAFT_DIAGNOSTICS.fee));
  }
  if (draft.workflowContext === null) {
    diagnostics.push(draftDiagnostic(DRAFT_DIAGNOSTICS.workflow));
  }
  return diagnostics;
}

function assembleSpecification(
  draft: ImportMappingDraft,
  structuralSchemaFingerprint: string,
  diagnostics: readonly ImportMappingDraftDiagnostic[],
): GenericMappingSpecification | null {
  if (diagnostics.some((diagnostic) => diagnostic.code !== "draft-workflow-context-required")) return null;
  const action = draft.action!;
  const time = draft.time!;
  const currency = draft.currency!;
  const fee = draft.feeSemantics!;
  const entries = draft.entries.map((entry, index): MappingEntry => ({
    target: entry.target,
    input: entry.input.kind === "constant"
      ? { kind: "constant", value: entry.input.value, confirmationRef: `draft:constant:${index}` }
      : JSON.parse(JSON.stringify(entry.input)) as MappingEntry["input"],
    transforms: entry.transforms.map((transform) => ({ ...transform })),
    optional: entry.optional,
  }));
  const financialMapped = entries.some((entry) => entry.target.startsWith("financial."));
  const externalIdentifiers: NonNullable<GenericMappingSpecification["externalIdentifiers"]> = {};
  for (const kind of ["execution", "order", "provider-account"] as const) {
    const namespace = draft.externalIdentifiers[kind];
    if (!namespace) continue;
    externalIdentifiers[kind] = {
      issuer: namespace.issuer,
      scope: namespace.scope,
      confirmationRef: `draft:external-${kind}`,
    };
  }
  const timezone: GenericMappingSpecification["time"]["timezone"] = time.timezone!.kind === "from-source"
    ? { kind: "from-source" }
    : {
        kind: "confirmed",
        value: time.timezone!.value,
        confirmationRef: "draft:timestamp-timezone",
      };
  const specification: GenericMappingSpecification = {
    version: 1,
    schemaFingerprint: structuralSchemaFingerprint,
    origin: draft.providerPreset ? {kind: "provider-preset", presetId: draft.providerPreset.presetId, presetVersion: draft.providerPreset.presetVersion} : { kind: "generic" },
    entries,
    ...(draft.moneyDenominations !== undefined ? { moneyDenominations: structuredClone(draft.moneyDenominations) } : {}),
    ignoredColumns: [...draft.ignoredColumns],
    ordering: { sourceOrdinal: "row-order", equalTimestamp: "preserve-source-order" },
    action: {
      mappings: action.mappings.map((mapping) => ({ ...mapping })),
      quantitySign: action.quantitySign!,
      contradiction: "block",
      confirmationRef: "draft:action",
    },
    time: {
      format: time.format!,
      formatConfirmationRef: "draft:timestamp-format",
      timezone,
      dstFold: time.dstFold!,
      ...(time.dstFold === "require-per-value"
        ? {}
        : { dstFoldConfirmationRef: "draft:timestamp-dst-fold" }),
    },
    currency: currency.source === "file"
      ? {
          source: "file",
          value: currency.value!,
          confirmationRef: "draft:currency",
          allowMixed: currency.allowMixed!,
          fx: "none",
        }
      : { source: "row", allowMixed: currency.allowMixed!, fx: "none" },
    feeSemantics: {
      sign: fee.sign!,
      includes: fee.includes!,
      ...(financialMapped ? { confirmationRef: "draft:fee-semantics" } : {}),
    },
    ...(Object.keys(externalIdentifiers).length > 0 ? { externalIdentifiers } : {}),
    ...(draft.financialSemantics.length > 0
      ? { financialSemantics: draft.financialSemantics.map((item) => item.target === EXECUTION_COST_TOTAL_TARGET
          ? { ...item, executionCostTotal: { version: 1, includesComponentTargets: [...item.executionCostTotal.includesComponentTargets] } }
          : { ...item }) }
      : {}),
  };
  return specification;
}

function confirmationRequests(
  specification: GenericMappingSpecification,
  schemaFingerprint: string,
  mappingDigest: string,
  mappingRevision: number,
): ImportMappingConfirmationRequest[] {
  const common = { version: 1 as const, context: null, schemaFingerprint, mappingDigest, mappingRevision };
  const requests: ImportMappingConfirmationRequest[] = [];
  for (const binding of specification.moneyDenominations ?? []) requests.push({...common, confirmationRef: COMMISSION_DENOMINATION_CONFIRMATION_REF, kind: "currency", target: COMMISSION_DENOMINATION_TARGET, acceptedValue: moneyDenominationConfirmationValue(binding)});
  for (const entry of specification.entries) {
    if (entry.input.kind === "constant") {
      requests.push({
        ...common,
        confirmationRef: entry.input.confirmationRef,
        kind: "mapping",
        target: entry.target,
        acceptedValue: entry.input.value,
      });
    }
  }
  requests.push({
    ...common,
    confirmationRef: "draft:action",
    kind: "action-semantics",
    target: "action",
    acceptedValue: actionSemanticsDigest(specification.action),
  });
  requests.push({
    ...common,
    confirmationRef: "draft:timestamp-format",
    kind: "date-format",
    target: "timestamp",
    acceptedValue: specification.time.format,
  });
  if (specification.time.timezone.kind === "confirmed") {
    requests.push({
      ...common,
      confirmationRef: "draft:timestamp-timezone",
      kind: "timezone",
      target: "timestamp.timezone",
      acceptedValue: specification.time.timezone.value,
    });
  }
  if (specification.time.dstFold !== "require-per-value") {
    requests.push({
      ...common,
      confirmationRef: "draft:timestamp-dst-fold",
      kind: "timezone",
      target: "timestamp.dstFold",
      acceptedValue: specification.time.dstFold,
    });
  }
  if (specification.currency.source === "file") {
    requests.push({
      ...common,
      confirmationRef: "draft:currency",
      kind: "currency",
      target: "currency",
      acceptedValue: specification.currency.value!,
    });
  }
  if (specification.entries.some((entry) => entry.target.startsWith("financial."))) {
    requests.push({
      ...common,
      confirmationRef: "draft:fee-semantics",
      kind: "fee-semantics",
      target: "financial",
      acceptedValue: digest({
        sign: specification.feeSemantics.sign,
        includes: specification.feeSemantics.includes,
      }),
    });
  }
  if (specification.entries.some((entry) => entry.target === EXECUTION_COST_TOTAL_TARGET)) {
    requests.push({
      ...common,
      confirmationRef: EXECUTION_COST_TOTAL_CONFIRMATION_REF,
      kind: "fee-semantics",
      target: EXECUTION_COST_TOTAL_TARGET,
      acceptedValue: executionCostTotalConfirmationValue(mappingDigest),
    });
  }
  const external = [
    ["external.executionId", "execution", "draft:external-execution"],
    ["external.orderId", "order", "draft:external-order"],
    ["external.accountRef", "provider-account", "draft:external-provider-account"],
  ] as const;
  const targets = new Set(specification.entries.map((entry) => entry.target));
  for (const [target, kind, confirmationRef] of external) {
    const namespace = specification.externalIdentifiers?.[kind];
    if (!targets.has(target) || !namespace) continue;
    requests.push({
      ...common,
      confirmationRef,
      kind: "external-identifier",
      target,
      acceptedValue: digest({ issuer: namespace.issuer, scope: namespace.scope }),
    });
  }
  return requests;
}

function boundedDiagnostics(
  draft: readonly ImportMappingDraftDiagnostic[],
  issues: readonly MappingSpecIssue[],
): ImportMappingDraftDiagnostic[] {
  const combined = [
    ...draft,
    ...issues.map((issue): ImportMappingDraftDiagnostic => ({
      code: issue.code,
      target: issue.target ?? null,
      message: issue.message,
      source: "phase-2",
      blocking: true,
    })),
  ];
  if (combined.length <= PHASE_2_RUNTIME_LIMITS.diagnostics) return combined;
  return [
    ...combined.slice(0, PHASE_2_RUNTIME_LIMITS.diagnostics - 1),
    {
      code: "diagnostic-limit",
      target: null,
      message: "Additional mapping diagnostics were suppressed after the bounded limit.",
      source: "phase-2",
      blocking: true,
    },
  ];
}

function decodeEvaluationRoot(input: unknown): WorkflowContractResult<ImportMappingDraftEvaluationInput> {
  const values = exactRecordValues(input, ["version", "source", "draft", "confirmations"]);
  if (!values) return workflowFailure("workflow-runtime-invalid");
  if (values.version !== 1) {
    return workflowFailure(Number.isSafeInteger(values.version)
      ? "workflow-version-unsupported"
      : "workflow-runtime-invalid");
  }
  if (!Array.isArray(values.confirmations)) return workflowFailure("workflow-runtime-invalid");
  const confirmationInspection = inspectBoundedJson(values.confirmations);
  if (confirmationInspection) {
    return workflowFailure(confirmationInspection.code === "resource-limit"
      ? "workflow-resource-limit"
      : "workflow-runtime-invalid");
  }
  if (values.confirmations.length > PHASE_2_RUNTIME_LIMITS.confirmations) {
    return workflowFailure("workflow-resource-limit");
  }
  if (jsonBytes(values.confirmations) > PHASE_3_WORKFLOW_LIMITS.confirmationBytes) {
    return workflowFailure("workflow-resource-limit");
  }
  return {
    ok: true,
    value: {
      version: 1,
      source: values.source,
      draft: values.draft,
      confirmations: values.confirmations,
    },
  };
}

export function evaluateImportMappingDraft(
  input: unknown,
): ImportMappingWorkflowResult<ImportMappingDraftEvaluation> {
  try {
    const root = decodeEvaluationRoot(input);
    if (!root.ok) return root;
    const source = decodeRetainedImportSource(root.value.source);
    if (!source.ok) return source;
    const draftResult = decodeImportMappingDraft(root.value.draft);
    if (!draftResult.ok) return draftResult;
    const draft = draftResult.value;
    const fingerprint = fingerprintSourceSchema({
      version: 1,
      delimiter: source.value.delimiter,
      columns: source.value.headers.map((header, ordinal) => ({ ordinal, header })),
    }).structural;
    if (draft.providerPreset && draft.providerPreset.structuralSchemaFingerprint !== fingerprint) return workflowFailure("workflow-runtime-invalid");
    const draftIssues = missingAssemblyDiagnostics(draft);
    const specification = assembleSpecification(draft, fingerprint, draftIssues);
    let phaseIssues: MappingSpecIssue[] = [];
    let mappingDigest: string | null = null;
    let mappingRevision: number | null = null;
    let requests: ImportMappingConfirmationRequest[] = [];
    let runtimeValid = false;

    if (specification) {
      runtimeValid = isMappingSpecificationRuntimeValid(specification);
      if (runtimeValid) {
        const revision = getImportMappingRevision(specification.origin);
        if (!revision.ok) return revision;
        mappingRevision = revision.value;
        mappingDigest = mappingSpecificationDigest(specification);
        requests = confirmationRequests(specification, fingerprint, mappingDigest, mappingRevision);
        if (requests.length > MAPPING_SPEC_LIMITS.entries + 8) {
          return workflowFailure("workflow-resource-limit");
        }
      }
      phaseIssues = validateMappingSpecification({
        specification,
        headers: source.value.headers,
        structuralFingerprint: fingerprint,
        confirmations: root.value.confirmations as readonly MappingConfirmation[],
      });
      if (!runtimeValid && !phaseIssues.some((issue) => issue.code === "mapping-runtime-invalid")) {
        phaseIssues.unshift({
          code: "mapping-runtime-invalid",
          message: "Mapping specification has an invalid runtime shape or unsupported fields.",
        });
      }
    }

    const severe = phaseIssues.some((issue) =>
      issue.code !== "mapping-confirmation-required"
      && issue.code !== "mapping-required-target-missing");
    let readiness: ImportMappingReadiness;
    if (severe) readiness = "blocked";
    else if (draft.entries.length === 0) readiness = "incomplete-draft";
    else if (!specification || phaseIssues.some((issue) => issue.code === "mapping-required-target-missing")) {
      readiness = "structurally-valid-draft";
    } else if (phaseIssues.length > 0 || draft.workflowContext === null || !runtimeValid) {
      readiness = "semantically-unresolved";
    } else {
      readiness = "executable-mapping";
    }

    const evaluation: ImportMappingDraftEvaluation = {
      version: 1,
      readiness,
      structuralSchemaFingerprint: fingerprint,
      specification,
      mappingDigest,
      mappingRevision,
      confirmationRequests: requests,
      diagnostics: boundedDiagnostics(draftIssues, phaseIssues),
    };
    if (jsonBytes(evaluation) > PHASE_3_WORKFLOW_LIMITS.displayPageBytes) {
      return workflowFailure("workflow-resource-limit");
    }
    return {
      ok: true,
      value: JSON.parse(JSON.stringify(evaluation)) as ImportMappingDraftEvaluation,
    };
  } catch {
    return workflowFailure("workflow-runtime-invalid");
  }
}
