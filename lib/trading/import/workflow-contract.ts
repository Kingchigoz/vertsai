import type {ImportPlatformId} from "./platforms.ts";
import {
  ACCOUNT_CATEGORIES,
  CAPITAL_KINDS,
  type AccountCategory,
  type AccountStatus,
  type CapitalKind,
} from "../accounts.ts";
import { isCurrency } from "../money.ts";
import { isMarket, MARKETS, type Market } from "../markets.ts";
import { isSourcePrecision, type SourcePrecision } from "../pnl-reconciliation.ts";
import { isDayBoundaryMinutes, isTimezone } from "../timezone.ts";
import {
  boundedScalar,
  hasOnlyKeys,
  inspectBoundedJson,
} from "./contract-runtime.ts";
import type { CsvMetrics } from "./csv.ts";
import { digest } from "./event-identity.ts";
import type { ImportMappingDraft } from "./mapping-draft.ts";
import type { GenericMappingSpecification } from "./mapping-spec.ts";
import { isCanonicalImportOrigin } from "./origin-contract.ts";
import type { MappingConfirmation } from "./provenance.ts";
import type { SchemaFingerprint, SourceSchema } from "./schema-fingerprint.ts";

export type WorkflowContractFailureCode =
  | "workflow-runtime-invalid"
  | "workflow-resource-limit"
  | "workflow-version-unsupported"
  | "workflow-account-context-invalid"
  | "workflow-origin-invalid";

export type WorkflowContractResult<T> =
  | { ok: true; value: T }
  | { ok: false; code: WorkflowContractFailureCode };

export type ImportSessionState =
  | "awaiting-upload"
  | "reviewing"
  | "preview-ready"
  | "confirming"
  | "job-linked";

export type ImportWorkflowMode = "generic" | "legacy-ttp";

export type ImportMappingReadiness =
  | "incomplete-draft"
  | "structurally-valid-draft"
  | "semantically-unresolved"
  | "executable-mapping"
  | "blocked";

export type ImportWorkflowFailureCode =
  | "storage-unavailable"
  | "source-unavailable"
  | "source-integrity-invalid"
  | "resource-limit"
  | "stale-revision"
  | "stale-preview"
  | "account-context-changed"
  | "origin-unavailable"
  | "handoff-incomplete";

export const PHASE_3_WORKFLOW_LIMITS = {
  inspectedRows: 100,
  suggestions: 128,
  suggestionsPerTarget: 3,
  evidencePerSuggestion: 8,

  confirmationBytes: 300_000,
  retainedSourceBytes: 6_000_000,
  sourceShardBytes: 700_000,
  sourceShards: 16,
  sourceAcceptanceTransactionBytes: 8_000_000,
  draftDocumentBytes: 600_000,
  jobReviewBytes: 600_000,

  displayPageRows: 100,
  displayPageBytes: 256_000,
  uploadMetadataBytes: 8_192,
  filenameChars: 255,
  mappingLabelChars: 80,

  sessionsPerAccount: 10,
  sessionsPerUid: 20,
  savedMappingsPerUid: 100,
  unacceptedReservationLifetimeMs: 86_400_000,
} as const;

export interface ImportAccountContext {
  version: 1;
  accountId: string;
  status: AccountStatus;
  currency: string;
  markets: readonly Market[];
  category: AccountCategory;
  capitalKind: CapitalKind;
  timezone: string;
  dayBoundaryMinutes: number;
}

export interface ImportWorkflowContext {
  version: 1;
  rowGranularity: "execution";
  sourcePrecision: SourcePrecision;
  reportedPnlSplit: "unavailable";
}

export interface ImportWorkflowAcknowledgment {
  version: 1;
  kind: "source-characteristics";
  sessionId: string;
  ownerUid: string;
  accountId: string;
  draftRevision: number;
  artifactDigest: string;
  structuralSchemaFingerprint: string;
  mappingDigest: string;
  mappingRevision: number;
  accountContextDigest: string;
  context: ImportWorkflowContext;
  confirmedAt: string;
}

export interface ImportSourceManifest {
  version: 1;
  artifactVersion: 1;
  parserVersion: 1;

  artifactDigest: string;
  retainedDigest: string;

  filename: string;
  originalBytes: number;

  schema: SourceSchema;
  fingerprint: SchemaFingerprint;
  metrics: CsvMetrics;

  shardCount: number;
  serializedBytes: number;
}

export interface ImportSessionRecord {
  version: 1;
  /** Optional pair: legacy sessions have no selected platform and revision zero. */
  platformId?: ImportPlatformId;
  platformRevision?: number;
  sessionId: string;
  ownerUid: string;
  accountId: string;

  state: ImportSessionState;
  mode: ImportWorkflowMode;

  createdAt: string;
  updatedAt: string;

  source: ImportSourceManifest | null;
  draftRevision: number;
  previewDigest: string | null;
  approvedJobId: string | null;
  safeFailureCode: ImportWorkflowFailureCode | null;
}

export type ImportTemplateReference =
  | {
      kind: "provider-preset";
      presetId: string;
      presetVersion: number;
    }
  | {
      kind: "saved-mapping";
      mappingId: string;
      mappingRevision: number;
    };

export interface ImportDraftRecord {
  version: 1;
  ownerUid: string;
  accountId: string;
  sessionId: string;

  draftRevision: number;
  structuralSchemaFingerprint: string;

  draft: ImportMappingDraft;
  assembledSpecification: GenericMappingSpecification | null;
  confirmations: readonly MappingConfirmation[];
  workflowAcknowledgment: ImportWorkflowAcknowledgment | null;
  selectedTemplate: ImportTemplateReference | null;

  updatedAt: string;
}

export interface GenericImportPreviewCounts {
  sourceRows: number;
  candidateEvents: number;
  validEvents: number;
  rejectedEvents: number;
  reconstructedTrades: number;
  blockingDiagnostics: number;
  warningDiagnostics: number;
  suppressedDiagnostics: number;
}

export interface GenericImportPreviewReceipt {
  version: 1;
  evaluatorVersion: 1;
  mode: "generic";

  ownerUid: string;
  accountId: string;
  sessionId: string;

  artifactDigest: string;
  retainedDigest: string;
  structuralSchemaFingerprint: string;

  draftRevision: number;
  mappingDigest: string;
  mappingRevision: number;
  confirmationDigest: string;
  workflowContextDigest: string;
  accountContextDigest: string;

  normalizedPlanDigest: string | null;
  previewResultDigest: string;

  mappingReadiness: ImportMappingReadiness;
  canonicalStatus: "not-evaluated" | "valid" | "blocked";
  financialCompleteness: "not-evaluated" | "complete" | "incomplete";
  legacyCompatibility: "not-evaluated" | "compatible" | "blocked";
  reconstructionStatus: "not-evaluated" | "complete" | "blocked";
  duplicateCheckStatus: "not-checked" | "checked" | "blocked";
  importEligibility: "blocked" | "no-work" | "confirmable";

  counts: GenericImportPreviewCounts;
  builtAt: string;
}

/**
 * Persistence validation contract reserved for later slices:
 * all declared fields are required; explicit absence is null; digests are lowercase
 * 64-character SHA-256 strings; timestamps are server-issued ISO UTC strings; and
 * positive revisions are safe integers. draftRevision may be zero only for an
 * unaccepted awaiting-upload session, while accepted drafts begin at one.
 * awaiting-upload has null source, preview and job references; every other state has
 * a source. preview-ready has a preview digest. confirming and job-linked have both a
 * preview digest and deterministic approved job ID, though confirming alone does not
 * prove that job exists. Receipt counts are nonnegative safe integers. A confirmable
 * receipt has passed every relevant gate and has a normalized-plan digest. These are
 * declarations, not runtime decoders or persistence authorization.
 */

const ACCOUNT_CONTEXT_KEYS = [
  "version",
  "accountId",
  "status",
  "currency",
  "markets",
  "category",
  "capitalKind",
  "timezone",
  "dayBoundaryMinutes",
] as const;

const WORKFLOW_CONTEXT_KEYS = [
  "version",
  "rowGranularity",
  "sourcePrecision",
  "reportedPnlSplit",
] as const;

function hasExactKeys(value: unknown, keys: readonly string[]): value is Record<string, unknown> {
  return hasOnlyKeys(value, keys) && keys.every((key) => Object.hasOwn(value as object, key));
}

function inspectWorkflowInput(value: unknown): WorkflowContractFailureCode | null {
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

function versionFailure(value: unknown): WorkflowContractFailureCode | null {
  if (value === 1) return null;
  if (Number.isSafeInteger(value)) return "workflow-version-unsupported";
  return "workflow-runtime-invalid";
}

export function decodeImportAccountContext(
  input: unknown,
): WorkflowContractResult<ImportAccountContext> {
  const inspection = inspectWorkflowInput(input);
  if (inspection) return { ok: false, code: inspection };
  if (!hasExactKeys(input, ACCOUNT_CONTEXT_KEYS)) {
    return { ok: false, code: "workflow-runtime-invalid" };
  }
  const versionIssue = versionFailure(input.version);
  if (versionIssue) return { ok: false, code: versionIssue };

  const stringValues = [
    input.accountId,
    input.status,
    input.currency,
    input.category,
    input.capitalKind,
    input.timezone,
  ];
  if (stringValues.some((value) => typeof value === "string" && !boundedScalar(value))) {
    return { ok: false, code: "workflow-resource-limit" };
  }
  if (!Array.isArray(input.markets)) {
    return { ok: false, code: "workflow-account-context-invalid" };
  }
  if (input.markets.length > MARKETS.length) {
    return { ok: false, code: "workflow-resource-limit" };
  }
  if (input.markets.some((market) => typeof market === "string" && !boundedScalar(market))) {
    return { ok: false, code: "workflow-resource-limit" };
  }

  const accountId = input.accountId;
  const markets = input.markets;
  const category = input.category;
  const capitalKind = input.capitalKind;
  const validAccountId =
    typeof accountId === "string"
    && accountId.length >= 1
    && accountId.length <= 256
    && accountId !== "."
    && accountId !== ".."
    && !accountId.includes("/");
  const validCategoryCapital =
    (category === "cash" && capitalKind === "cash")
    || (category === "prop" && (capitalKind === "funded" || capitalKind === "evaluation"));
  if (
    !validAccountId
    || (input.status !== "active" && input.status !== "archived")
    || typeof input.currency !== "string"
    || input.currency !== input.currency.toUpperCase()
    || !isCurrency(input.currency)
    || markets.length === 0
    || !markets.every(isMarket)
    || new Set(markets).size !== markets.length
    || !ACCOUNT_CATEGORIES.includes(category as AccountCategory)
    || !CAPITAL_KINDS.includes(capitalKind as CapitalKind)
    || !validCategoryCapital
    || !isTimezone(input.timezone)
    || !isDayBoundaryMinutes(input.dayBoundaryMinutes)
  ) {
    return { ok: false, code: "workflow-account-context-invalid" };
  }

  return {
    ok: true,
    value: {
      version: 1,
      accountId,
      status: input.status,
      currency: input.currency,
      markets: [...markets].sort(),
      category,
      capitalKind,
      timezone: input.timezone,
      dayBoundaryMinutes: input.dayBoundaryMinutes,
    },
  };
}

export function importAccountContextDigest(input: unknown): WorkflowContractResult<string> {
  const decoded = decodeImportAccountContext(input);
  if (!decoded.ok) return decoded;
  return {
    ok: true,
    value: digest(["vertsai.import.account-context", 1, decoded.value]),
  };
}

export function decodeImportWorkflowContext(
  input: unknown,
): WorkflowContractResult<ImportWorkflowContext> {
  const inspection = inspectWorkflowInput(input);
  if (inspection) return { ok: false, code: inspection };
  if (!hasExactKeys(input, WORKFLOW_CONTEXT_KEYS)) {
    return { ok: false, code: "workflow-runtime-invalid" };
  }
  const versionIssue = versionFailure(input.version);
  if (versionIssue) return { ok: false, code: versionIssue };
  if (
    !hasExactKeys(input.sourcePrecision, ["pricesAreExact", "priceScale"])
    || !isSourcePrecision(input.sourcePrecision)
    || input.rowGranularity !== "execution"
    || input.reportedPnlSplit !== "unavailable"
  ) {
    return { ok: false, code: "workflow-runtime-invalid" };
  }
  return {
    ok: true,
    value: {
      version: 1,
      rowGranularity: "execution",
      sourcePrecision: {
        pricesAreExact: input.sourcePrecision.pricesAreExact,
        priceScale: input.sourcePrecision.priceScale,
      },
      reportedPnlSplit: "unavailable",
    },
  };
}

export function getImportMappingRevision(origin: unknown): WorkflowContractResult<number> {
  const inspection = inspectWorkflowInput(origin);
  if (inspection) return { ok: false, code: inspection };
  if (!isCanonicalImportOrigin(origin)) {
    return { ok: false, code: "workflow-origin-invalid" };
  }
  if (origin.kind === "generic") return { ok: true, value: 1 };
  return {
    ok: true,
    value: origin.kind === "provider-preset" ? origin.presetVersion : origin.mappingVersion,
  };
}

const SESSION_STATES = new Set<ImportSessionState>([
  "awaiting-upload",
  "reviewing",
  "preview-ready",
  "confirming",
  "job-linked",
]);

const SESSION_TRANSITIONS: Readonly<Record<ImportSessionState, ReadonlySet<ImportSessionState>>> = {
  "awaiting-upload": new Set(["awaiting-upload", "reviewing"]),
  reviewing: new Set(["reviewing", "preview-ready"]),
  "preview-ready": new Set(["preview-ready", "reviewing", "confirming"]),
  confirming: new Set(["confirming", "job-linked"]),
  "job-linked": new Set(["job-linked"]),
};

export function canTransitionImportSession(from: unknown, to: unknown): boolean {
  if (
    typeof from !== "string"
    || typeof to !== "string"
    || !SESSION_STATES.has(from as ImportSessionState)
    || !SESSION_STATES.has(to as ImportSessionState)
  ) return false;
  return SESSION_TRANSITIONS[from as ImportSessionState].has(to as ImportSessionState);
}
