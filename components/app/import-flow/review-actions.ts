import type { ImportUiController, ImportUiState } from '@/lib/trading/import/import-ui-state';
import type { ImportMappingConfirmationRequest, ImportMappingDraftEdit } from '@/lib/trading/import/mapping-workflow';
import type { ImportMappingDraft } from '@/lib/trading/import/mapping-draft';

export const hasMappedFees = (draft: ImportMappingDraft) => draft.entries.some(entry => /^financial\.(commission|otherFee|executionFee|totalExecutionCost)$/.test(entry.target));
/** Inert when no amount is mapped: supplies no fee value, zero, or completeness. */
export function unmappedFeeConvention(draft: ImportMappingDraft): ImportMappingDraftEdit | null {
  return !hasMappedFees(draft) && draft.feeSemantics?.sign === null && draft.feeSemantics.includes !== null
    ? { version: 1, kind: 'set-fee-semantics', value: { ...draft.feeSemantics, sign: 'cost-positive' } } : null;
}
type ComparableRequest = Pick<ImportMappingConfirmationRequest, 'confirmationRef' | 'kind' | 'target' | 'mappingDigest' | 'mappingRevision' | 'schemaFingerprint' | 'acceptedValue'>;
export function sameReviewRequest(a: ComparableRequest, b: ComparableRequest): boolean {
  return a.confirmationRef === b.confirmationRef && a.kind === b.kind && a.target === b.target && a.mappingDigest === b.mappingDigest && a.mappingRevision === b.mappingRevision && a.schemaFingerprint === b.schemaFingerprint && a.acceptedValue === b.acceptedValue;
}
export function openReviewRequests(state: ImportUiState): readonly ImportMappingConfirmationRequest[] {
  const review = state.review?.report.review;
  return review ? review.evaluation.confirmationRequests.filter(request => !review.confirmations.some(confirmation => sameReviewRequest(request, confirmation))) : [];
}
function sourceBinding(state: ImportUiState): string | null {
  const session = state.session;
  return session?.artifactDigest && session.structuralSchemaFingerprint ? JSON.stringify([state.accountId, state.sessionId, session.artifactDigest, session.structuralSchemaFingerprint]) : null;
}
/** A multi-request answer operation stays attached to its original file, even after transient navigation. */
export function bindCurrentImportSource(controller: ImportUiController, isCurrent: () => boolean) {
  const source = sourceBinding(controller.getSnapshot());
  let invalid = source === null;
  const unchanged = () => isCurrent() && sourceBinding(controller.getSnapshot()) === source;
  const unsubscribe = controller.subscribe(() => { if (!unchanged()) invalid = true; });
  return { check() { if (invalid || !unchanged()) throw new ReviewChanged(); }, dispose: unsubscribe };
}
function semanticBinding(state: ImportUiState): string | null {
  const review = state.review?.report, source = sourceBinding(state);
  return review && source ? JSON.stringify([source, review.review.evaluation.mappingDigest, review.review.evaluation.mappingRevision, review.state.draft, review.review.evaluation.confirmationRequests]) : null;
}
export interface ReviewedImportDetails { source: string; semantics: string; draftRevision: number; requests: readonly ImportMappingConfirmationRequest[] }
export function captureReviewedDetails(state: ImportUiState): ReviewedImportDetails | null {
  const source = sourceBinding(state), semantics = semanticBinding(state), revision = state.review?.report.state.draftRevision;
  return source && semantics && revision !== undefined && revision === state.session?.draftRevision ? { source, semantics, draftRevision: revision, requests: structuredClone(openReviewRequests(state)) } : null;
}
const sameRequests = (a: readonly ImportMappingConfirmationRequest[], b: readonly ImportMappingConfirmationRequest[]) => a.length === b.length && a.every(request => b.some(other => sameReviewRequest(request, other)));
export class ReviewChanged extends Error { constructor() { super('Some details changed. Check the list again.'); } }
/** The button's visible consent applies only to this source, interpretation, and exact list. */
export async function confirmReviewedDetails(controller: ImportUiController, shown: ReviewedImportDetails | null, isCurrent: () => boolean = () => true): Promise<void> {
  if (!shown) throw new ReviewChanged();
  let invalid = false, phase: 'confirm' | 'preview' = 'confirm', revision = shown.draftRevision;
  const remaining = [...shown.requests];
  const unchanged = () => isCurrent() && sourceBinding(controller.getSnapshot()) === shown.source && (phase === 'preview' || semanticBinding(controller.getSnapshot()) === shown.semantics);
  const unsubscribe = controller.subscribe(() => { if (!unchanged()) invalid = true; });
  const check = () => {
    const state = controller.getSnapshot();
    if (invalid || !unchanged() || state.error || state.busy || state.session?.draftRevision !== revision || !sameRequests(openReviewRequests(state), remaining)) throw new ReviewChanged();
  };
  try {
    check();
    if (shown.requests.length) {
      await controller.confirmBatch(shown.requests, isCurrent);
      const finalRevision = controller.getSnapshot().review?.report.state.draftRevision;
      if (finalRevision !== revision + shown.requests.length) throw new ReviewChanged();
      revision = finalRevision;
      remaining.length = 0;
      check();
    }
    const evaluation = controller.getSnapshot().review?.report.review.evaluation;
    if (evaluation?.readiness !== 'executable-mapping') throw new Error(evaluation?.diagnostics.map(d => d.message).slice(0, 4).join(' ') || 'Some details still need a look.');
    check(); phase = 'preview';
    await controller.preview();
    const state = controller.getSnapshot(), receipt = state.preview?.receipt;
    if (invalid || !unchanged() || state.error || !receipt || state.preview?.draftRevision !== revision || receipt.mappingDigest !== evaluation.mappingDigest || receipt.mappingRevision !== evaluation.mappingRevision) throw new ReviewChanged();
  } finally { unsubscribe(); }
}
