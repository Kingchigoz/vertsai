import {
  inspectBoundedJson,
  PHASE_2_RUNTIME_LIMITS,
} from "./contract-runtime.ts";
import {
  evaluateImportMappingDraft,
  type ImportMappingDraftEvaluation,
  type ImportMappingWorkflowResult,
} from "./mapping-workflow.ts";
import {
  confirmationMatches,
  validateMappingConfirmations,
  type MappingConfirmation,
} from "./provenance.ts";
import { parseCanonicalInstant } from "./time-contract.ts";
import {
  PHASE_3_WORKFLOW_LIMITS,
  type WorkflowContractFailureCode,
  type WorkflowContractResult,
} from "./workflow-contract.ts";

export interface ImportConfirmationCommand {
  version: 1;
  kind: "accept" | "revoke";
  confirmationRef: string;
  schemaFingerprint: string;
  mappingDigest: string;
  mappingRevision: number;
}

export interface ImportConfirmationReviewInput {
  version: 1;
  source: unknown;
  draft: unknown;
  confirmations: unknown;
}

export interface ImportConfirmationReview {
  version: 1;
  evaluation: ImportMappingDraftEvaluation;
  confirmations: readonly MappingConfirmation[];
}

export interface ImportConfirmationCommandOutcome {
  version: 1;
  changed: boolean;
  review: ImportConfirmationReview;
}

export type ImportConfirmationResult<T> = ImportMappingWorkflowResult<T>;

const COMMAND_KEYS = [
  "version",
  "kind",
  "confirmationRef",
  "schemaFingerprint",
  "mappingDigest",
  "mappingRevision",
] as const;
const REVIEW_KEYS = ["version", "source", "draft", "confirmations"] as const;
const REF = /^[A-Za-z0-9:_-]{1,160}$/;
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

function boundedDetached<T>(value: T): ImportConfirmationResult<T> {
  if (jsonBytes(value) > PHASE_3_WORKFLOW_LIMITS.jobReviewBytes) {
    return failure("workflow-resource-limit");
  }
  return { ok: true, value: JSON.parse(JSON.stringify(value)) as T };
}

function decodeReviewRoot(input: unknown): WorkflowContractResult<ImportConfirmationReviewInput> {
  const values = exactRecordValues(input, REVIEW_KEYS);
  if (!values) return failure("workflow-runtime-invalid");
  if (values.version !== 1) {
    return failure(Number.isSafeInteger(values.version)
      ? "workflow-version-unsupported"
      : "workflow-runtime-invalid");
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

export function decodeImportConfirmationCommand(
  input: unknown,
): WorkflowContractResult<ImportConfirmationCommand> {
  try {
    const inspection = inspectBoundedJson(input);
    if (inspection) {
      return failure(inspection.code === "resource-limit"
        ? "workflow-resource-limit"
        : "workflow-runtime-invalid");
    }
    if (jsonBytes(input) > PHASE_3_WORKFLOW_LIMITS.confirmationBytes) {
      return failure("workflow-resource-limit");
    }
    const values = exactRecordValues(input, COMMAND_KEYS);
    if (!values) return failure("workflow-runtime-invalid");
    if (values.version !== 1) {
      return failure(Number.isSafeInteger(values.version)
        ? "workflow-version-unsupported"
        : "workflow-runtime-invalid");
    }
    if (values.kind !== "accept" && values.kind !== "revoke") {
      return failure("workflow-runtime-invalid");
    }
    if (typeof values.confirmationRef !== "string" || !REF.test(values.confirmationRef)
      || typeof values.schemaFingerprint !== "string" || !DIGEST.test(values.schemaFingerprint)
      || typeof values.mappingDigest !== "string" || !DIGEST.test(values.mappingDigest)
      || !Number.isSafeInteger(values.mappingRevision) || (values.mappingRevision as number) <= 0) {
      return failure("workflow-runtime-invalid");
    }
    return {
      ok: true,
      value: {
        version: 1,
        kind: values.kind,
        confirmationRef: values.confirmationRef,
        schemaFingerprint: values.schemaFingerprint,
        mappingDigest: values.mappingDigest,
        mappingRevision: values.mappingRevision as number,
      },
    };
  } catch {
    return failure("workflow-runtime-invalid");
  }
}

export function reviewImportMappingConfirmations(
  input: unknown,
): ImportConfirmationResult<ImportConfirmationReview> {
  try {
    const root = decodeReviewRoot(input);
    if (!root.ok) return root;
    const evaluation = evaluateImportMappingDraft(root.value);
    if (!evaluation.ok) return evaluation;
    const confirmations = root.value.confirmations;
    if (!Array.isArray(confirmations)) return failure("workflow-runtime-invalid");
    if (confirmations.length === 0) {
      return boundedDetached({ version: 1, evaluation: evaluation.value, confirmations: [] });
    }
    if (!evaluation.value.specification
      || evaluation.value.mappingDigest === null
      || evaluation.value.mappingRevision === null) {
      return failure("workflow-runtime-invalid");
    }
    const validated = validateMappingConfirmations({
      confirmations: confirmations as readonly MappingConfirmation[],
      schemaFingerprint: evaluation.value.structuralSchemaFingerprint,
      mappingDigest: evaluation.value.mappingDigest,
      mappingRevision: evaluation.value.mappingRevision,
    });
    if (validated.issues.length > 0) {
      return failure(validated.issues.some((issue) => issue.code === "resource-limit")
        ? "workflow-resource-limit"
        : "workflow-runtime-invalid");
    }
    const requestsByRef = new Map<string, typeof evaluation.value.confirmationRequests>();
    for (const request of evaluation.value.confirmationRequests) {
      const existing = requestsByRef.get(request.confirmationRef) ?? [];
      requestsByRef.set(request.confirmationRef, [...existing, request]);
    }
    for (const confirmation of validated.byRef.values()) {
      const requests = requestsByRef.get(confirmation.confirmationRef);
      if (!requests || requests.length !== 1 || !confirmationMatches(confirmation, {
        kind: requests[0]!.kind,
        target: requests[0]!.target,
        context: requests[0]!.context,
        acceptedValue: requests[0]!.acceptedValue,
      })) {
        return failure("workflow-runtime-invalid");
      }
    }
    const ordered: MappingConfirmation[] = [];
    for (const request of evaluation.value.confirmationRequests) {
      const confirmation = validated.byRef.get(request.confirmationRef);
      if (confirmation) ordered.push(confirmation);
    }
    if (ordered.length !== confirmations.length) return failure("workflow-runtime-invalid");
    return boundedDetached({ version: 1, evaluation: evaluation.value, confirmations: ordered });
  } catch {
    return failure("workflow-runtime-invalid");
  }
}

export function applyImportConfirmationCommand(
  input: unknown,
  command: unknown,
  confirmedAt: unknown,
): ImportConfirmationResult<ImportConfirmationCommandOutcome> {
  try {
    const decodedCommand = decodeImportConfirmationCommand(command);
    if (!decodedCommand.ok) return decodedCommand;
    if (decodedCommand.value.kind === "accept") {
      if (typeof confirmedAt !== "string"
        || confirmedAt.length > PHASE_2_RUNTIME_LIMITS.scalarLength
        || parseCanonicalInstant(confirmedAt) === null) {
        return failure("workflow-runtime-invalid");
      }
    } else if (confirmedAt !== null) {
      return failure("workflow-runtime-invalid");
    }
    const reviewed = reviewImportMappingConfirmations(input);
    if (!reviewed.ok) return reviewed;
    const matchingRequests = reviewed.value.evaluation.confirmationRequests.filter(
      (request) => request.confirmationRef === decodedCommand.value.confirmationRef,
    );
    if (matchingRequests.length !== 1) return failure("workflow-runtime-invalid");
    const request = matchingRequests[0]!;
    if (request.schemaFingerprint !== decodedCommand.value.schemaFingerprint
      || request.mappingDigest !== decodedCommand.value.mappingDigest
      || request.mappingRevision !== decodedCommand.value.mappingRevision) {
      return failure("workflow-runtime-invalid");
    }

    const current = reviewed.value.confirmations;
    const existing = current.find((item) => item.confirmationRef === request.confirmationRef);
    let changed: boolean;
    let next: readonly MappingConfirmation[];
    if (decodedCommand.value.kind === "accept") {
      if (reviewed.value.evaluation.readiness !== "semantically-unresolved"
        && reviewed.value.evaluation.readiness !== "executable-mapping") {
        return failure("workflow-runtime-invalid");
      }
      if (existing) {
        changed = false;
        next = current;
      } else {
        changed = true;
        const created: MappingConfirmation = {
          version: 1,
          confirmationRef: request.confirmationRef,
          kind: request.kind,
          target: request.target,
          context: request.context,
          schemaFingerprint: request.schemaFingerprint,
          mappingDigest: request.mappingDigest,
          mappingRevision: request.mappingRevision,
          acceptedValue: request.acceptedValue,
          confirmedAt: confirmedAt as string,
        };
        const byRef = new Map(current.map((item) => [item.confirmationRef, item]));
        byRef.set(created.confirmationRef, created);
        next = reviewed.value.evaluation.confirmationRequests
          .map((item) => byRef.get(item.confirmationRef))
          .filter((item): item is MappingConfirmation => item !== undefined);
      }
    } else {
      changed = existing !== undefined;
      next = current.filter((item) => item.confirmationRef !== request.confirmationRef);
    }

    const root = decodeReviewRoot(input);
    if (!root.ok) return root;
    const rereviewed = reviewImportMappingConfirmations({
      version: 1,
      source: root.value.source,
      draft: root.value.draft,
      confirmations: next,
    });
    if (!rereviewed.ok) return rereviewed;
    return boundedDetached({ version: 1, changed, review: rereviewed.value });
  } catch {
    return failure("workflow-runtime-invalid");
  }
}
