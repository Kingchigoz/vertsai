import type { ImportUiController } from '@/lib/trading/import/import-ui-state';
import type { ImportPlatformId } from '@/lib/trading/import/platforms';
import type { ImportPlatformContext } from '@/lib/trading/import/platform-context';
import type { SharedImportLayoutOffer } from '@/lib/trading/import/learning-contract';
import type { readImportPlatformAction, setImportPlatformAction } from '@/app/app/trades/import/platform-actions';
import type { offerSharedImportLayoutAction } from '@/app/app/trades/import/learning-actions';
export interface ImportFlowHookPort {
  read: typeof readImportPlatformAction;
  set: typeof setImportPlatformAction;
  offer: typeof offerSharedImportLayoutAction;
}
export type FlowOffer = { offer: SharedImportLayoutOffer | null; notice: string | null };
const referenceKey = (controller: ImportUiController) => { const s = controller.getSnapshot(); return JSON.stringify([s.accountId, s.sessionId]); };
const sourceKey = (controller: ImportUiController) => { const s = controller.getSnapshot(); return JSON.stringify([s.accountId, s.sessionId, s.session?.artifactDigest, s.session?.structuralSchemaFingerprint]); };
/** Short-lived subscriptions retain transient navigation drift while an action is awaiting. */
async function bound<T>(controller: ImportUiController, source: boolean, isCurrent: () => boolean, work: (valid: () => boolean) => Promise<T>): Promise<T | null> {
  const key = source ? sourceKey : referenceKey, initial = key(controller); let changed = false;
  const valid = () => !changed && isCurrent() && key(controller) === initial;
  const unsubscribe = controller.subscribe(() => { if (key(controller) !== initial) changed = true; });
  try { const result = await work(valid); return valid() ? result : null; } finally { unsubscribe(); }
}
export class ImportFlowHooks {
  private offers = new Map<string, Promise<FlowOffer>>();
  private controller: ImportUiController;
  private port: ImportFlowHookPort;
  constructor(controller: ImportUiController, port: ImportFlowHookPort) { this.controller = controller; this.port = port; }
  async read(isCurrent: () => boolean = () => true): Promise<ImportPlatformContext | null> {
    const { accountId, sessionId } = this.controller.getSnapshot(); if (!accountId || !sessionId) return null;
    return bound(this.controller, false, isCurrent, async () => {
      const result = await this.port.read({ accountId, sessionId });
      if (!result.ok) throw new Error('The saved platform could not be read. Try again before uploading.');
      if (result.value.accountId !== accountId || result.value.sessionId !== sessionId) throw new Error('The saved import changed. Open it again.');
      return result.value;
    });
  }
  async persist(platformId: ImportPlatformId, explicit: boolean, isCurrent: () => boolean = () => true): Promise<ImportPlatformContext | null> {
    return bound(this.controller, false, isCurrent, async valid => {
      const current = await this.read(valid); if (!current || !valid()) return null;
      // A saved choice wins over a URL hint. Only an explicit picker action may replace it.
      const desired = current.platformId && !explicit ? current.platformId : platformId;
      if (current.platformId === desired) return current;
      const result = await this.port.set({ version: 1, accountId: current.accountId, sessionId: current.sessionId, expectedRevision: current.platformRevision, platformId: desired });
      if (!result.ok) throw new Error('The platform was not saved. Try again before uploading.');
      if (result.value.accountId !== current.accountId || result.value.sessionId !== current.sessionId || result.value.platformId !== desired || result.value.platformRevision !== current.platformRevision + 1) throw new Error('The saved import changed. Read its platform again.');
      return result.value;
    });
  }
  async offer(context: ImportPlatformContext, isCurrent: () => boolean = () => true): Promise<FlowOffer | null> {
    const state = this.controller.getSnapshot(), session = state.session;
    if (!context.platformId || !session?.artifactDigest || !session.structuralSchemaFingerprint || context.accountId !== state.accountId || context.sessionId !== state.sessionId) return null;
    const key = JSON.stringify([state.accountId, state.sessionId, session.artifactDigest, session.structuralSchemaFingerprint, context.platformRevision]);
    return bound(this.controller, true, isCurrent, async () => {
      let pending = this.offers.get(key);
      if (!pending) {
        pending = this.port.offer({ version: 1, accountId: state.accountId, sessionId: state.sessionId, platformRevision: context.platformRevision }).then(result => {
          if (!result.ok) return { offer: null, notice: 'Shared suggestions could not be loaded. You can still match your columns.' };
          const value = result.value;
          if (value && (value.layout.platformId !== context.platformId || value.layout.structuralSchemaFingerprint !== session.structuralSchemaFingerprint)) return { offer: null, notice: 'This suggestion no longer matches your file. Match its columns below.' };
          return { offer: value, notice: null };
        }).catch(() => ({ offer: null, notice: 'Shared suggestions could not be loaded. You can still match your columns.' }));
        this.offers.set(key, pending);
      }
      return pending;
    });
  }
}

/** Linked and archived recovery never depends on optional platform metadata. */
export function needsPlatformContext(state: ReturnType<ImportUiController['getSnapshot']>): boolean {
  return !!state.session && ['awaiting-upload','reviewing','preview-ready'].includes(state.session.state) && !state.progress && !state.archivedSession && !state.jobId;
}
/** Header/file consent and destination stay bound across reservation and paid platform saving. */
export async function uploadSelectedFile(controller: ImportUiController, file: File, isCurrent: () => boolean, persist?: () => Promise<boolean>): Promise<void> {
  const original = controller.getSnapshot(), accountId = original.accountId, initialSession = original.sessionId;
  let invalid = false, phase: 'reserve'|'persist' = original.session?.state === 'awaiting-upload' ? 'persist' : 'reserve', sessionId = initialSession;
  const unsubscribe = controller.subscribe(() => {
    const now = controller.getSnapshot();
    if (now.accountId !== accountId || now.busy === 'Loading saved imports' || (phase === 'persist' && now.sessionId !== sessionId) || (phase === 'reserve' && !now.session && (now.sessionId !== initialSession || now.busy === null))) invalid = true;
  });
  const valid = () => !invalid && isCurrent() && controller.getSnapshot().accountId === accountId;
  try {
    if (phase === 'reserve') { await controller.startNew(); if (!valid() || controller.getSnapshot().error) return; sessionId = controller.getSnapshot().sessionId; phase = 'persist'; }
    if (!valid() || !sessionId || controller.getSnapshot().session?.state !== 'awaiting-upload') return;
    if (persist && !(await persist())) return;
    if (!valid() || controller.getSnapshot().sessionId !== sessionId || controller.getSnapshot().session?.state !== 'awaiting-upload') return;
    controller.setFile(file); await controller.upload('auto', true);
  } finally { unsubscribe(); }
}

export function shouldOfferSharedLayout(state: ReturnType<ImportUiController['getSnapshot']>, context: ImportPlatformContext | null, hasPreset: boolean): boolean {
  return needsPlatformContext(state) && state.session?.state === "reviewing" && !!state.session.artifactDigest && !!state.review && state.review.report.state.draft.entries.length === 0 && !!context?.platformId && context.accountId === state.accountId && context.sessionId === state.sessionId && !hasPreset;
}

/** Mount local controls only after the owned source and its saved review have both arrived. */
export function matchReviewReady(state: ReturnType<ImportUiController['getSnapshot']>, context: ImportPlatformContext | null): boolean {
  const session = state.session, review = state.review, inspection = state.inspection;
  return !!session && !!review && !!inspection && context?.accountId === state.accountId && context.sessionId === state.sessionId
    && review.session.accountId === state.accountId && review.session.sessionId === state.sessionId
    && inspection.accountId === state.accountId && inspection.sessionId === state.sessionId
    && review.session.draftRevision === session.draftRevision && review.report.state.draftRevision === session.draftRevision
    && inspection.draftRevision <= session.draftRevision && inspection.artifactDigest === session.artifactDigest
    && inspection.structuralSchemaFingerprint === session.structuralSchemaFingerprint
    && review.report.review.evaluation.structuralSchemaFingerprint === session.structuralSchemaFingerprint;
}

export interface RetainedMatchSnapshot { binding: string; state: ReturnType<ImportUiController['getSnapshot']> }
/** A provider refresh clears live review/inspection briefly; retain only this exact source. */
export function retainMatchSnapshot(previous: RetainedMatchSnapshot | null, state: ReturnType<ImportUiController['getSnapshot']>, context: ImportPlatformContext | null): RetainedMatchSnapshot | null {
  const source = state.session;
  if (!source?.artifactDigest || source.state !== 'reviewing' || context?.accountId !== state.accountId || context.sessionId !== state.sessionId) return null;
  const binding = JSON.stringify([state.accountId,state.sessionId,source.artifactDigest,source.structuralSchemaFingerprint,context.platformRevision]);
  if (matchReviewReady(state,context)) return previous?.state === state && previous.binding === binding ? previous : {binding,state};
  return previous?.binding === binding ? previous : null;
}
