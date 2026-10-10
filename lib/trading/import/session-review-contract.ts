import { inspectBoundedJson } from "./contract-runtime.ts";
import {
  decodeImportMappingReviewCommand,
  type ImportMappingReviewCommand,
  type ImportMappingReviewStateReport,
  type ImportMappingReviewStateResult,
} from "./mapping-review-state.ts";
import {
  decodeImportSessionRequest,
  type ImportSessionResult,
} from "./session-contract.ts";
import {
  PHASE_3_WORKFLOW_LIMITS,
  type ImportSessionRecord,
} from "./workflow-contract.ts";

export interface ApplyImportSessionReviewRequest {
  accountId: string;
  sessionId: string;
  command: ImportMappingReviewCommand;
}

export interface ImportSessionReviewView {
  version: 1;
  session: ImportSessionRecord;
  report: ImportMappingReviewStateReport;
}

export interface ImportSessionReviewMutation {
  version: 1;
  changed: boolean;
  invalidatedConfirmationRefs: readonly string[];
  session: ImportSessionRecord;
  report: ImportMappingReviewStateReport;
}

export type ImportSessionReviewResult<T> =
  | ImportSessionResult<T>
  | ImportMappingReviewStateResult<T>;

const REQUEST_KEYS = ["accountId", "sessionId", "command"] as const;

function invalid(): ImportSessionResult<never> {
  return { ok: false, code: "session-request-invalid" };
}

function jsonBytes(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value)).byteLength;
}

export function decodeApplyImportSessionReviewRequest(
  input: unknown,
): ImportSessionReviewResult<ApplyImportSessionReviewRequest> {
  try {
    const inspection = inspectBoundedJson(input);
    if (inspection) {
      return {
        ok: false,
        code: inspection.code === "resource-limit"
          ? "session-resource-limit"
          : "session-request-invalid",
      };
    }
    if (input === null || typeof input !== "object" || Array.isArray(input)) return invalid();
    const prototype = Object.getPrototypeOf(input);
    if (prototype !== Object.prototype && prototype !== null) return invalid();
    if (Object.getOwnPropertySymbols(input).length !== 0) return invalid();
    const names = Object.getOwnPropertyNames(input);
    if (names.length !== REQUEST_KEYS.length
      || REQUEST_KEYS.some((key) => !names.includes(key))) return invalid();

    const values = Object.create(null) as Record<string, unknown>;
    for (const key of REQUEST_KEYS) {
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) return invalid();
      values[key] = descriptor.value;
    }

    const session = decodeImportSessionRequest({
      accountId: values.accountId,
      sessionId: values.sessionId,
    });
    if (!session.ok) return session;
    const command = decodeImportMappingReviewCommand(values.command);
    if (!command.ok) return command;

    const value: ApplyImportSessionReviewRequest = {
      accountId: session.value.accountId,
      sessionId: session.value.sessionId,
      command: command.value,
    };
    if (jsonBytes(value) > PHASE_3_WORKFLOW_LIMITS.draftDocumentBytes) {
      return { ok: false, code: "session-resource-limit" };
    }
    return {
      ok: true,
      value: JSON.parse(JSON.stringify(value)) as ApplyImportSessionReviewRequest,
    };
  } catch {
    return invalid();
  }
}
