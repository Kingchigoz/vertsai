import {
  inspectBoundedJson,
  PHASE_2_RUNTIME_LIMITS,
} from "./contract-runtime.ts";
import {
  createEmptyImportMappingDraft,
  decodeImportMappingDraft,
  type ImportMappingDraft,
} from "./mapping-draft.ts";
import {
  applyImportConfirmationCommand,
  decodeImportConfirmationCommand,
  reviewImportMappingConfirmations,
  type ImportConfirmationCommand,
  type ImportConfirmationReview,
} from "./mapping-confirmations.ts";
import {
  applyImportMappingDraftEdit,
  decodeImportMappingDraftEdit,
  type ImportMappingDraftEdit,
  type ImportMappingWorkflowResult,
} from "./mapping-workflow.ts";
import type { MappingConfirmation } from "./provenance.ts";
import {
  PHASE_3_WORKFLOW_LIMITS,
  type WorkflowContractFailureCode,
  type WorkflowContractResult,
} from "./workflow-contract.ts";

export interface ImportMappingReviewState {
  version: 1;
  draftRevision: number;
  structuralSchemaFingerprint: string;
  draft: ImportMappingDraft;
  confirmations: readonly MappingConfirmation[];
}

export interface ImportMappingReviewStateInput {
  version: 1;
  source: unknown;
  state: unknown;
}

export type ImportMappingReviewCommand =
  | {
      version: 1;
      kind: "edit";
      expectedRevision: number;
      edit: ImportMappingDraftEdit;
    }
  | {
      version: 1;
      kind: "confirmation";
      expectedRevision: number;
      command: ImportConfirmationCommand;
    };

export interface ImportMappingReviewStateReport {
  version: 1;
  state: ImportMappingReviewState;
  review: ImportConfirmationReview;
}

export interface ImportMappingReviewTransition {
  version: 1;
  changed: boolean;
  invalidatedConfirmationRefs: readonly string[];
  report: ImportMappingReviewStateReport;
}

export type ImportMappingReviewStateResult<T> =
  | ImportMappingWorkflowResult<T>
  | {
      ok: false;
      code: "stale-revision";
      currentRevision: number;
    };

const COMMAND_KEYS = {
  edit: ["version", "kind", "expectedRevision", "edit"],
  confirmation: ["version", "kind", "expectedRevision", "command"],
} as const;
const REVIEW_INPUT_KEYS = ["version", "source", "state"] as const;
const REVIEW_STATE_KEYS = [
  "version",
  "draftRevision",
  "structuralSchemaFingerprint",
  "draft",
  "confirmations",
] as const;
const DIGEST = /^[a-f0-9]{64}$/;

function failure(code: WorkflowContractFailureCode): WorkflowContractResult<never> {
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
    const expected = new Set(keys);
    if (names.length !== expected.size || names.some((name) => !expected.has(name))) return null;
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

function versionFailure(value: unknown): WorkflowContractResult<never> {
  return failure(Number.isSafeInteger(value)
    ? "workflow-version-unsupported"
    : "workflow-runtime-invalid");
}

function jsonBytes(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value)).byteLength;
}

function boundedDetached<T>(
  value: T,
  limit: number,
): ImportMappingReviewStateResult<T> {
  if (jsonBytes(value) > limit) return failure("workflow-resource-limit");
  return { ok: true, value: JSON.parse(JSON.stringify(value)) as T };
}

function decodeReviewInput(
  input: unknown,
): WorkflowContractResult<{ version: 1; source: unknown; state: unknown }> {
  const values = exactRecordValues(input, REVIEW_INPUT_KEYS);
  if (!values) return failure("workflow-runtime-invalid");
  if (values.version !== 1) return versionFailure(values.version);
  return {
    ok: true,
    value: { version: 1, source: values.source, state: values.state },
  };
}

function draftsEqual(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (left === null || right === null || typeof left !== "object" || typeof right !== "object") {
    return false;
  }
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
    for (let index = 0; index < left.length; index += 1) {
      if (!draftsEqual(left[index], right[index])) return false;
    }
    return true;
  }
  const leftRecord = left as Record<string, unknown>;
  const rightRecord = right as Record<string, unknown>;
  const leftKeys = Object.keys(leftRecord);
  const rightKeys = Object.keys(rightRecord);
  if (leftKeys.length !== rightKeys.length) return false;
  const rightKeySet = new Set(rightKeys);
  for (const key of leftKeys) {
    if (!rightKeySet.has(key) || !draftsEqual(leftRecord[key], rightRecord[key])) return false;
  }
  return true;
}

export function decodeImportMappingReviewCommand(
  input: unknown,
): WorkflowContractResult<ImportMappingReviewCommand> {
  try {
    const inspection = inspectBoundedJson(input);
    if (inspection) {
      return failure(inspection.code === "resource-limit"
        ? "workflow-resource-limit"
        : "workflow-runtime-invalid");
    }
    if (jsonBytes(input) > PHASE_3_WORKFLOW_LIMITS.draftDocumentBytes) {
      return failure("workflow-resource-limit");
    }
    if (input === null || typeof input !== "object" || Array.isArray(input)) {
      return failure("workflow-runtime-invalid");
    }
    const prototype = Object.getPrototypeOf(input);
    if (prototype !== Object.prototype && prototype !== null) {
      return failure("workflow-runtime-invalid");
    }
    const versionDescriptor = Object.getOwnPropertyDescriptor(input, "version");
    const kindDescriptor = Object.getOwnPropertyDescriptor(input, "kind");
    if (!versionDescriptor || !("value" in versionDescriptor) || versionDescriptor.enumerable !== true) {
      return failure("workflow-runtime-invalid");
    }
    if (versionDescriptor.value !== 1) return versionFailure(versionDescriptor.value);
    if (!kindDescriptor || !("value" in kindDescriptor) || kindDescriptor.enumerable !== true) {
      return failure("workflow-runtime-invalid");
    }
    if (kindDescriptor.value !== "edit" && kindDescriptor.value !== "confirmation") {
      return failure("workflow-runtime-invalid");
    }
    const kind = kindDescriptor.value as keyof typeof COMMAND_KEYS;
    const values = exactRecordValues(input, COMMAND_KEYS[kind]);
    if (!values) return failure("workflow-runtime-invalid");
    if (!Number.isSafeInteger(values.expectedRevision) || (values.expectedRevision as number) <= 0) {
      return failure("workflow-runtime-invalid");
    }
    const expectedRevision = values.expectedRevision as number;
    if (kind === "edit") {
      const edit = decodeImportMappingDraftEdit(values.edit);
      if (!edit.ok) return edit;
      return { ok: true, value: { version: 1, kind, expectedRevision, edit: edit.value } };
    }
    const command = decodeImportConfirmationCommand(values.command);
    if (!command.ok) return command;
    return { ok: true, value: { version: 1, kind, expectedRevision, command: command.value } };
  } catch {
    return failure("workflow-runtime-invalid");
  }
}

export function createImportMappingReviewState(
  source: unknown,
): ImportMappingReviewStateResult<ImportMappingReviewStateReport> {
  try {
    const draft = createEmptyImportMappingDraft();
    const reviewed = reviewImportMappingConfirmations({
      version: 1,
      source,
      draft,
      confirmations: [],
    });
    if (!reviewed.ok) return reviewed;
    const report: ImportMappingReviewStateReport = {
      version: 1,
      state: {
        version: 1,
        draftRevision: 1,
        structuralSchemaFingerprint: reviewed.value.evaluation.structuralSchemaFingerprint,
        draft,
        confirmations: reviewed.value.confirmations,
      },
      review: reviewed.value,
    };
    return boundedDetached(report, PHASE_3_WORKFLOW_LIMITS.jobReviewBytes);
  } catch {
    return failure("workflow-runtime-invalid");
  }
}

export function reviewImportMappingReviewState(
  input: unknown,
): ImportMappingReviewStateResult<ImportMappingReviewStateReport> {
  try {
    const root = decodeReviewInput(input);
    if (!root.ok) return root;
    const values = exactRecordValues(root.value.state, REVIEW_STATE_KEYS);
    if (!values) return failure("workflow-runtime-invalid");
    if (values.version !== 1) return versionFailure(values.version);
    if (!Number.isSafeInteger(values.draftRevision) || (values.draftRevision as number) <= 0) {
      return failure("workflow-runtime-invalid");
    }
    if (typeof values.structuralSchemaFingerprint !== "string"
      || !DIGEST.test(values.structuralSchemaFingerprint)) {
      return failure("workflow-runtime-invalid");
    }
    const draft = decodeImportMappingDraft(values.draft);
    if (!draft.ok) return draft;
    if (!Array.isArray(values.confirmations)) return failure("workflow-runtime-invalid");
    const confirmationInspection = inspectBoundedJson(values.confirmations);
    if (confirmationInspection) {
      return failure(confirmationInspection.code === "resource-limit"
        ? "workflow-resource-limit"
        : "workflow-runtime-invalid");
    }
    if (values.confirmations.length > PHASE_2_RUNTIME_LIMITS.confirmations) {
      return failure("workflow-resource-limit");
    }
    if (jsonBytes(values.confirmations) > PHASE_3_WORKFLOW_LIMITS.confirmationBytes) {
      return failure("workflow-resource-limit");
    }
    const normalizedState = {
      version: 1 as const,
      draftRevision: values.draftRevision as number,
      structuralSchemaFingerprint: values.structuralSchemaFingerprint,
      draft: draft.value,
      confirmations: values.confirmations,
    };
    if (jsonBytes(normalizedState) > PHASE_3_WORKFLOW_LIMITS.draftDocumentBytes) {
      return failure("workflow-resource-limit");
    }
    const reviewed = reviewImportMappingConfirmations({
      version: 1,
      source: root.value.source,
      draft: draft.value,
      confirmations: values.confirmations,
    });
    if (!reviewed.ok) return reviewed;
    if (values.structuralSchemaFingerprint
      !== reviewed.value.evaluation.structuralSchemaFingerprint) {
      return failure("workflow-runtime-invalid");
    }
    const report: ImportMappingReviewStateReport = {
      version: 1,
      state: {
        version: 1,
        draftRevision: values.draftRevision as number,
        structuralSchemaFingerprint: values.structuralSchemaFingerprint,
        draft: draft.value,
        confirmations: reviewed.value.confirmations,
      },
      review: reviewed.value,
    };
    return boundedDetached(report, PHASE_3_WORKFLOW_LIMITS.jobReviewBytes);
  } catch {
    return failure("workflow-runtime-invalid");
  }
}

export function applyImportMappingReviewCommand(
  input: unknown,
  command: unknown,
  confirmedAt: unknown,
): ImportMappingReviewStateResult<ImportMappingReviewTransition> {
  try {
    const decodedCommand = decodeImportMappingReviewCommand(command);
    if (!decodedCommand.ok) return decodedCommand;
    const current = reviewImportMappingReviewState(input);
    if (!current.ok) return current;
    if (decodedCommand.value.expectedRevision !== current.value.state.draftRevision) {
      return {
        ok: false,
        code: "stale-revision",
        currentRevision: current.value.state.draftRevision,
      };
    }
    const inputRoot = decodeReviewInput(input);
    if (!inputRoot.ok) return inputRoot;

    if (decodedCommand.value.kind === "edit") {
      if (confirmedAt !== null) return failure("workflow-runtime-invalid");
      const edited = applyImportMappingDraftEdit(
        current.value.state.draft,
        decodedCommand.value.edit,
      );
      if (!edited.ok) return edited;
      if (draftsEqual(current.value.state.draft, edited.value)) {
        return boundedDetached({
          version: 1,
          changed: false,
          invalidatedConfirmationRefs: [],
          report: current.value,
        }, PHASE_3_WORKFLOW_LIMITS.jobReviewBytes);
      }
      if (current.value.state.draftRevision === Number.MAX_SAFE_INTEGER) {
        return failure("workflow-resource-limit");
      }
      const reviewed = reviewImportMappingConfirmations({
        version: 1,
        source: inputRoot.value.source,
        draft: edited.value,
        confirmations: [],
      });
      if (!reviewed.ok) return reviewed;
      const report: ImportMappingReviewStateReport = {
        version: 1,
        state: {
          version: 1,
          draftRevision: current.value.state.draftRevision + 1,
          structuralSchemaFingerprint: reviewed.value.evaluation.structuralSchemaFingerprint,
          draft: edited.value,
          confirmations: reviewed.value.confirmations,
        },
        review: reviewed.value,
      };
      return boundedDetached({
        version: 1,
        changed: true,
        invalidatedConfirmationRefs: current.value.state.confirmations.map(
          (item) => item.confirmationRef,
        ),
        report,
      }, PHASE_3_WORKFLOW_LIMITS.jobReviewBytes);
    }

    const outcome = applyImportConfirmationCommand({
      version: 1,
      source: inputRoot.value.source,
      draft: current.value.state.draft,
      confirmations: current.value.state.confirmations,
    }, decodedCommand.value.command, confirmedAt);
    if (!outcome.ok) return outcome;
    if (outcome.value.changed
      && current.value.state.draftRevision === Number.MAX_SAFE_INTEGER) {
      return failure("workflow-resource-limit");
    }
    const report: ImportMappingReviewStateReport = {
      version: 1,
      state: {
        version: 1,
        draftRevision: outcome.value.changed
          ? current.value.state.draftRevision + 1
          : current.value.state.draftRevision,
        structuralSchemaFingerprint: current.value.state.structuralSchemaFingerprint,
        draft: current.value.state.draft,
        confirmations: outcome.value.review.confirmations,
      },
      review: outcome.value.review,
    };
    return boundedDetached({
      version: 1,
      changed: outcome.value.changed,
      invalidatedConfirmationRefs: [],
      report,
    }, PHASE_3_WORKFLOW_LIMITS.jobReviewBytes);
  } catch {
    return failure("workflow-runtime-invalid");
  }
}
