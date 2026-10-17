import * as batches from "@/app/app/trades/import/batch-actions";
import type {ImportReviewEditBatch,ImportReviewConfirmationBatch} from "@/lib/trading/import/review-batch";
import * as presets from "@/app/app/trades/import/preset-actions";
import * as enrichment from "@/app/app/trades/import/enrichment-actions";
import type {ListEnrichmentUnitsRequest,PreviewEnrichmentUnitRequest,ApplyEnrichmentUnitRequest,ReadEnrichmentReceiptRequest,EnrichmentSessionRequest} from "@/lib/trading/import/enrichment-contract";
import type {ApplyImportProviderPresetRequest} from "@/lib/trading/import/provider-presets";
import * as jobs from "@/app/app/trades/import/job-actions";
import type {JobProgressRequest,JobPageRequest,JobControlRequest} from "@/lib/trading/import/job-progress-contract";
import type {ArchiveSessionRequest,ArchivedSessionRequest} from "@/lib/trading/import/session-archive-contract";
import * as workflow from "@/app/app/trades/import/workflow-actions";
import * as preview from "@/app/app/trades/import/preview-actions";
import * as mappings from "@/app/app/trades/import/mapping-actions";
import * as handoff from "@/app/app/trades/import/handoff-actions";
import { getImportSessionPreviewRecoveryAction } from "@/app/app/trades/import/recovery-actions";
import { getImportSessionInspectionAction } from "@/app/app/trades/import/inspection-actions";
import { importAction } from "@/app/app/trades/import/actions";
import { EMPTY_IMPORT_STATE } from "@/lib/trading/import/preview";
import type { ImportMappingReviewCommand } from "@/lib/trading/import/mapping-review-state";
import type { InspectionRequest } from "@/lib/trading/import/session-inspection-contract";
import type { BuildImportSessionPreviewRequest, ReadImportSessionPreviewRequest, ReadImportSessionPreviewPageRequest, ReturnImportSessionToReviewRequest } from "@/lib/trading/import/session-preview-contract";
import type { SaveMappingRequest, ReadMappingRequest, RemoveMappingRequest, ApplyMappingRequest } from "@/lib/trading/import/saved-mapping-contract";
import type { ApproveImportSessionRequest, ReadHandoffRequest } from "@/lib/trading/import/session-handoff-contract";

type Result<F extends (...args: never[]) => unknown> = Promise<Awaited<ReturnType<F>>>;
export interface ImportClientPort {
  editBatch?(input:ImportReviewEditBatch):Result<typeof batches.applyImportDraftBatchAction>;
  confirmBatch?(input:ImportReviewConfirmationBatch):Result<typeof batches.confirmImportDetailsBatchAction>;
  providerPresets?(input:{accountId:string;sessionId:string}):Result<typeof presets.listImportProviderPresetsAction>;
  applyProviderPreset?(input:ApplyImportProviderPresetRequest):Result<typeof presets.applyImportProviderPresetAction>;
  enrichmentUnits?(input:ListEnrichmentUnitsRequest):Result<typeof enrichment.listEnrichmentUnitsAction>;
  enrichmentPreview?(input:PreviewEnrichmentUnitRequest):Result<typeof enrichment.previewEnrichmentUnitAction>;
  readEnrichmentPreview?(input:EnrichmentSessionRequest):Result<typeof enrichment.readEnrichmentPreviewAction>;
  applyEnrichment?(input:ApplyEnrichmentUnitRequest):Result<typeof enrichment.applyEnrichmentUnitAction>;
  enrichmentReceipt?(input:ReadEnrichmentReceiptRequest):Result<typeof enrichment.readEnrichmentReceiptAction>;
  progress?(input:JobProgressRequest):Result<typeof jobs.getImportJobProgressAction>;
  jobPage?(input:JobPageRequest):Result<typeof jobs.listImportJobPageAction>;
  jobControl?(input:JobControlRequest):Result<typeof jobs.controlImportJobAction>;
  archiveSource?(input:ArchiveSessionRequest):Result<typeof jobs.archiveImportSessionSourceAction>;
  archivedSession?(input:ArchivedSessionRequest):Result<typeof jobs.getArchivedImportSessionAction>;
  begin(accountId: string, requestId: string): Result<typeof workflow.beginImportSessionAction>;
  upload(accountId: string, sessionId: string, form: FormData): Result<typeof workflow.acceptImportUploadAction>;
  get(accountId: string, sessionId: string): Result<typeof workflow.getImportSessionAction>;
  list(accountId: string): Result<typeof workflow.listImportSessionsAction>;
  remove(accountId: string, sessionId: string, expectedRevision: number): Result<typeof workflow.removeImportSessionAction>;
  review(accountId: string, sessionId: string): Result<typeof workflow.getImportSessionReviewAction>;
  edit(accountId: string, sessionId: string, command: ImportMappingReviewCommand): Result<typeof workflow.applyImportSessionReviewAction>;
  inspect(input: InspectionRequest): Result<typeof getImportSessionInspectionAction>;
  recoverPreview(input: { version: 1; accountId: string; sessionId: string }): Result<typeof getImportSessionPreviewRecoveryAction>;
  buildPreview(input: BuildImportSessionPreviewRequest): Result<typeof preview.buildImportSessionPreviewAction>;
  readPreview(input: ReadImportSessionPreviewRequest): Result<typeof preview.readImportSessionPreviewAction>;
  previewPage(input: ReadImportSessionPreviewPageRequest): Result<typeof preview.readImportSessionPreviewPageAction>;
  returnToReview(input: ReturnImportSessionToReviewRequest): Result<typeof preview.returnImportSessionToReviewAction>;
  saveMapping(input: SaveMappingRequest): Result<typeof mappings.saveImportMappingAction>;
  readMapping(input: ReadMappingRequest): Result<typeof mappings.readImportMappingAction>;
  listMappings(input: { version: 1 }): Result<typeof mappings.listImportMappingsAction>;
  removeMapping(input: RemoveMappingRequest): Result<typeof mappings.removeImportMappingAction>;
  applyMapping(input: ApplyMappingRequest): Result<typeof mappings.applyImportMappingAction>;
  approve(input: ApproveImportSessionRequest): Result<typeof handoff.approveImportSessionPreviewAction>;
  handoff(input: ReadHandoffRequest): Result<typeof handoff.readImportSessionHandoffAction>;
  resume(accountId: string, jobId: string): Result<typeof importAction>;
}
export function createProductionImportPort(): ImportClientPort {
  return {
    editBatch:batches.applyImportDraftBatchAction,confirmBatch:batches.confirmImportDetailsBatchAction,
    providerPresets:presets.listImportProviderPresetsAction,applyProviderPreset:presets.applyImportProviderPresetAction,
    enrichmentUnits:enrichment.listEnrichmentUnitsAction,enrichmentPreview:enrichment.previewEnrichmentUnitAction,readEnrichmentPreview:enrichment.readEnrichmentPreviewAction,applyEnrichment:enrichment.applyEnrichmentUnitAction,enrichmentReceipt:enrichment.readEnrichmentReceiptAction,
    progress:jobs.getImportJobProgressAction,jobPage:jobs.listImportJobPageAction,jobControl:jobs.controlImportJobAction,archiveSource:jobs.archiveImportSessionSourceAction,archivedSession:jobs.getArchivedImportSessionAction,
    begin: workflow.beginImportSessionAction, upload: workflow.acceptImportUploadAction, get: workflow.getImportSessionAction,
    list: workflow.listImportSessionsAction, remove: workflow.removeImportSessionAction, review: workflow.getImportSessionReviewAction,
    edit: workflow.applyImportSessionReviewAction, inspect: getImportSessionInspectionAction,
    recoverPreview: getImportSessionPreviewRecoveryAction, buildPreview: preview.buildImportSessionPreviewAction, readPreview: preview.readImportSessionPreviewAction,
    previewPage: preview.readImportSessionPreviewPageAction, returnToReview: preview.returnImportSessionToReviewAction,
    saveMapping: mappings.saveImportMappingAction, readMapping: mappings.readImportMappingAction, listMappings: mappings.listImportMappingsAction,
    removeMapping: mappings.removeImportMappingAction, applyMapping: mappings.applyImportMappingAction,
    approve: handoff.approveImportSessionPreviewAction, handoff: handoff.readImportSessionHandoffAction,
    resume: (accountId, jobId) => { const form = new FormData(); form.set("intent", "resume"); form.set("accountId", accountId); form.set("jobId", jobId); return importAction(EMPTY_IMPORT_STATE, form); },
  };
}
