import type {ImportJobProgress,ImportJobPage,JobFilter,JobControlRequest} from "./job-progress-contract.ts";
import type {ImportSessionArchiveView} from "./session-archive-contract.ts";
import type { ImportClientPort } from "../../../components/app/import/import-client-port";
import type { ImportSessionView } from "./session-contract.ts";
import type { ImportSessionReviewActionView } from "./session-review-action-contract.ts";
import type { InspectionView } from "./session-inspection-contract.ts";
import type { ImportSessionPreviewView, ImportSessionPreviewPage } from "./session-preview-contract.ts";
import type { ImportSessionPreviewRecoveryView } from "./session-preview-recovery-contract.ts";
import type { ImportSessionHandoffView } from "./session-handoff-contract.ts";
import type { SavedMappingSummary, SavedMappingView } from "./saved-mapping-contract.ts";
import type { ImportMappingDraftEdit, ImportMappingConfirmationRequest } from "./mapping-workflow.ts";
import type { ImportColumnSuggestion } from "./mapping-suggestions.ts";
import { errorMessage } from "./import-ui-labels.ts";

export interface ImportUiAccount { id: string; name: string; firm: string | null; currency: string; markets: string[]; status: "active" | "archived" }
export interface ImportUiHints { mode: "generic" | "ttp"; accountId: string; sessionId: string; jobId?:string }
export function importUiHints(input: Record<string, unknown>, accounts: readonly ImportUiAccount[]): ImportUiHints {
  const mode = input.mode === "ttp" ? "ttp" : "generic";
  const accountId = typeof input.account === "string" && accounts.some(account => account.id === input.account) ? input.account : accounts.find(account => account.status === "active")?.id ?? accounts[0]?.id ?? "";
  const sessionId = typeof input.session === "string" && /^[a-f0-9]{64}$/.test(input.session) && typeof input.account === "string" && accountId === input.account ? input.session : "";
  const jobId=typeof input.job==="string"&&/^job-[a-f0-9]{64}$/.test(input.job)&&typeof input.account==="string"&&accountId===input.account?input.job:"";
  return jobId?{mode:"generic",accountId,sessionId:"",jobId}:{ mode, accountId, sessionId };
}
export interface ImportUiState {
  jobId:string; progress:ImportJobProgress|null; jobPage:ImportJobPage|null; jobFilter:JobFilter; jobCursor:string|null; jobPreviousCursors:readonly (string|null)[]; archivedSession:ImportSessionArchiveView|null;
  accountId: string; sessionId: string; mode: "generic" | "ttp";
  sessions: readonly ImportSessionView[]; session: ImportSessionView | null; review: ImportSessionReviewActionView | null;
  inspection: InspectionView | null; inspectionPages: Readonly<Record<number, InspectionView>>;
  preview: ImportSessionPreviewView | null; previewRecovery: ImportSessionPreviewRecoveryView | null; previewCurrent: boolean; previewPage: ImportSessionPreviewPage | null;
  handoff: ImportSessionHandoffView | null; mappings: readonly SavedMappingSummary[]; savedMapping: SavedMappingView | null;
  file: File | null; acknowledged: boolean; busy: string | null; error: string | null; notice: string | null;
}
class UiRefusal extends Error { constructor(readonly code: string, readonly detail: string | null = null) { super(code); } }
function take<T>(result: { ok: true; value: T } | { ok: false; code: string; reason?: string; line?: number | null }): T { if (!result.ok) throw new UiRefusal(result.code, result.reason ? `${result.reason}${result.line ? ` at line ${result.line}` : ""}` : null); return result.value; }
export class ImportUiController {
  private state: ImportUiState;
  private listeners = new Set<() => void>();
  private generation = 0;
  private sequence = 0;
  private polling:Promise<boolean>|null=null;
  private requestId: string | null = null;
  constructor(readonly port: ImportClientPort, readonly accounts: readonly ImportUiAccount[], hints: ImportUiHints, private readonly onHints: (hints: ImportUiHints) => void = () => {}, private readonly uuid: () => string = () => crypto.randomUUID()) { this.state = this.empty(hints); }
  private empty(hints: ImportUiHints): ImportUiState { return { ...hints,jobId:hints.jobId??"",progress:null,jobPage:null,jobFilter:"all",jobCursor:null,jobPreviousCursors:[],archivedSession:null, sessions: [], session: null, review: null, inspection: null, inspectionPages: {}, preview: null, previewRecovery: null, previewCurrent: false, previewPage: null, handoff: null, mappings: [], savedMapping: null, file: null, acknowledged: false, busy: null, error: null, notice: null }; }
  getSnapshot = () => this.state;
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  private set(patch: Partial<ImportUiState>) { this.state = { ...this.state, ...patch }; this.listeners.forEach(listener => listener()); }
  invalidate() { this.generation++; this.sequence++; this.requestId = null; this.set({ file: null, acknowledged: false, busy: null, preview: null, previewRecovery: null, previewCurrent: false, previewPage: null, inspection: null, inspectionPages: {} }); }
  private current(generation: number, sequence: number) { return generation === this.generation && sequence === this.sequence; }
  private accountActive() { return this.accounts.find(account => account.id === this.state.accountId)?.status === "active"; }
  private reference() { if (!this.state.accountId || !this.state.sessionId || !this.state.session) throw new UiRefusal("session-not-found"); return { accountId: this.state.accountId, sessionId: this.state.sessionId }; }
  private async run(label: string, work: (valid: () => boolean) => Promise<void>, mutation = false) {
    const startedGeneration=this.generation;if(this.polling)await this.polling;if(startedGeneration!==this.generation)return;
    if (this.state.busy) { this.set({ error: errorMessage("client-operation-pending") }); return; }
    if (mutation && !this.accountActive()) { this.set({ error: errorMessage("account-inactive") }); return; }
    const generation = this.generation, sequence = ++this.sequence, valid = () => this.current(generation, sequence);
    this.set({ busy: label, error: null, notice: null });
    try { await work(valid); }
    catch (error) { if (valid()) { const failure = error instanceof UiRefusal ? error : new UiRefusal("session-storage-unavailable"); this.set({ error: `${errorMessage(failure.code)}${failure.detail ? ` ${failure.detail}.` : ""}`, acknowledged: false, previewCurrent: false }); if(failure.code==="worker-stale-control"){try{await this.readJob(valid);}catch{}} if (["stale-revision", "stale-preview", "session-state-conflict"].includes(failure.code)) { try { await this.load(valid); } catch { if (valid()) this.set({ previewCurrent: false, acknowledged: false }); } } } }
    finally { if (valid()) this.set({ busy: null }); }
  }
  async select(hints: ImportUiHints) { this.generation++; this.sequence++; this.requestId = null; this.state = this.empty(hints); this.listeners.forEach(listener => listener()); this.onHints(hints); await this.initialize(); }
  async initialize() { if (!this.state.accountId || this.state.mode !== "generic") return; await this.run("Loading saved imports", async valid => { const sessions = take(await this.port.list(this.state.accountId)); if (!valid()) return; this.set({ sessions }); if (this.state.jobId)await this.readJob(valid);else if (this.state.sessionId) await this.load(valid); }); }
  async refresh() { await this.run("Refreshing saved progress", async valid => { const sessions = take(await this.port.list(this.state.accountId)); if (!valid()) return; this.set({ sessions, acknowledged: false }); if (this.state.sessionId) await this.load(valid);else if(this.state.jobId)await this.readJob(valid); }); }
  private async load(valid: () => boolean) {
    const accountId = this.state.accountId, sessionId = this.state.sessionId;
    const result=await this.port.get(accountId,sessionId);if(!valid())return;
    if(!result.ok&&result.code==="session-not-found"&&this.port.archivedSession){const archivedSession=take(await this.port.archivedSession({version:1,accountId,sessionId}));if(archivedSession.accountId!==accountId||archivedSession.sessionId!==sessionId)throw new UiRefusal("source-archive-invalid");if(valid()){this.set({archivedSession,jobId:archivedSession.jobId,progress:archivedSession.progress,session:null,file:null,preview:null,previewRecovery:null,previewCurrent:false,review:null,inspection:null,handoff:null,acknowledged:false});}return;}
    const session = take(result);
    this.set({ session, review: null, preview: null, previewRecovery: null, previewCurrent: false, previewPage: null, handoff: null, inspection: null, inspectionPages: {}, acknowledged: false, ...(session.state !== "awaiting-upload" ? { file: null } : {}) });
    if (session.state === "job-linked") { const handoff = take(await this.port.handoff({ version: 1, accountId, sessionId })); if (valid()){this.set({ handoff,jobId:handoff.jobId,archivedSession:null });if(this.port.progress)await this.readJob(valid);} return; }
    if (session.state === "awaiting-upload") return;
    const inspection = take(await this.port.inspect({ version: 1, accountId, sessionId, columnPageIndex: 0 })); if (!valid()) return; this.set({ inspection, inspectionPages: { 0: inspection } });
    if (session.state === "reviewing") { const review = take(await this.port.review(accountId, sessionId)); if (valid()) this.set({ review }); }
    if (session.state === "preview-ready") await this.loadPreview(valid);
  }
  private samePreview(a: ImportSessionPreviewView, b: ImportSessionPreviewView) { return a.accountId === b.accountId && a.sessionId === b.sessionId && a.draftRevision === b.draftRevision && a.previewDigest === b.previewDigest && a.receipt.accountContextDigest === b.receipt.accountContextDigest; }
  private async loadPreview(valid: () => boolean, built?: ImportSessionPreviewView) {
    const ref = this.reference(), snapshot = take(await this.port.recoverPreview({ version: 1, ...ref })); if (!valid()) return;
    this.set({ previewRecovery: snapshot, preview: snapshot.preview, previewCurrent: false, previewPage: null, acknowledged: false });
    const result = built ? { ok: true as const, value: built } : await this.port.readPreview({ version: 1, ...ref, previewDigest: snapshot.preview.previewDigest }); if (!valid()) return;
    if (!result.ok) throw new UiRefusal(result.code);
    if (!this.samePreview(result.value, snapshot.preview) || result.value.draftRevision !== this.state.session!.draftRevision) throw new UiRefusal("stale-preview");
    if (snapshot.displayCurrency == null) throw new UiRefusal("account-context-changed");
    this.set({ preview: result.value, previewCurrent: true });
    if (result.value.pageCount) { const previewPage = take(await this.port.previewPage({ version: 1, ...ref, previewDigest: result.value.previewDigest, pageIndex: 0 })); if (valid()) this.set({ previewPage }); }
  }
  setFile(file: File | null) { if (!this.state.busy && this.state.session?.state === "awaiting-upload") this.set({ file, error: null }); }
  acknowledge(value: boolean) { if (!this.state.busy && this.state.previewCurrent && this.state.preview?.receipt.importEligibility === "confirmable" && this.state.previewRecovery?.displayCurrency != null && this.samePreview(this.state.preview, this.state.previewRecovery.preview)) this.set({ acknowledged: value }); }
  async startNew() { await this.run("Reserving an import", async valid => { const accountId = this.state.accountId; this.requestId ??= this.uuid(); const session = take(await this.port.begin(accountId, this.requestId)); if (!valid()) return; this.requestId = null; this.set({ sessionId: session.sessionId, session,jobId:"",progress:null,archivedSession:null, file: null, review: null, preview: null, previewRecovery: null, previewCurrent: false, previewPage: null, inspection: null, inspectionPages: {}, handoff: null, savedMapping: null, acknowledged: false }); this.onHints({ mode: "generic", accountId, sessionId: session.sessionId }); }, true); }
  async upload(delimiter: string, headerConfirmed: boolean) { await this.run("Saving the CSV source", async valid => {
    const ref = this.reference(), file = this.state.file; if (!file || !headerConfirmed) throw new UiRefusal("session-request-invalid", "Choose a CSV and confirm that its first row contains headers");
    const form = new FormData(); form.set("file", file); form.set("delimiter", delimiter); form.set("headerConfirmed", "true");
    let result: Awaited<ReturnType<ImportClientPort["upload"]>>;
    try { result = await this.port.upload(ref.accountId, ref.sessionId, form); } catch { result = { ok: false, code: "session-storage-unavailable" }; }
    if (!valid()) return;
    if (!result.ok && result.code === "session-storage-unavailable") { const durable = take(await this.port.get(ref.accountId, ref.sessionId)); if (!valid()) return; if (durable.state !== "awaiting-upload") { this.set({ session: durable, file: null, notice: "The source was saved. Recovered the accepted upload without sending it again." }); await this.load(valid); return; } }
    const session = take(result); if (!valid()) return; this.set({ session, file: null }); await this.load(valid);
  }, true); }
  async inspectPage(pageIndex: number) { await this.run("Loading source columns", async valid => { const ref = this.reference(), cached = this.state.inspectionPages[pageIndex]; if (cached && cached.draftRevision === this.state.session!.draftRevision) { this.set({ inspection: cached }); return; } const inspection = take(await this.port.inspect({ version: 1, ...ref, columnPageIndex: pageIndex })); if (valid()) this.set({ inspection, inspectionPages: { ...this.state.inspectionPages, [pageIndex]: inspection } }); }); }
  private async submitEdit(edit: ImportMappingDraftEdit, valid: () => boolean) {
    const ref = this.reference(), review = this.state.review; if (!review) throw new UiRefusal("session-state-conflict");
    const result = take(await this.port.edit(ref.accountId, ref.sessionId, { version: 1, kind: "edit", expectedRevision: review.report.state.draftRevision, edit })); if (!valid()) return false;
    this.set({ session: result.session, review: { version: 1, session: result.session, report: result.report }, inspection: this.state.inspection ? { ...this.state.inspection, draftRevision: result.session.draftRevision, selectedTemplate: result.changed ? null : this.state.inspection.selectedTemplate } : null, inspectionPages: {}, acknowledged: false, notice: result.invalidatedConfirmationRefs.length ? `Review changed. Fresh confirmation required for ${result.invalidatedConfirmationRefs.join(", ")}.` : "Mapping updated." }); return true;
  }
  async edit(edit: ImportMappingDraftEdit) { await this.run("Updating the review", valid => this.submitEdit(edit, valid).then(() => {}), true); }
  async applySuggestions(suggestions: readonly ImportColumnSuggestion[], overwrite: boolean) { await this.run("Applying selected suggestions", async valid => {
    let applied = 0;
    for (const suggestion of suggestions.slice(0, 256)) { const existing = this.state.review?.report.state.draft.entries.find(entry => entry.target === suggestion.target); if (existing && !overwrite) throw new UiRefusal("session-request-invalid", `${applied} suggestions applied; explicitly allow replacing ${suggestion.target} before continuing`); if (!(await this.submitEdit({ version: 1, kind: "set-entry", entry: { target: suggestion.target, input: suggestion.input, transforms: [], optional: false } }, valid))) return; applied++; }
    if (valid()) this.set({ notice: `${applied} selected suggestions applied. Confirm their meanings separately.` });
  }, true); }
  async confirm(request: ImportMappingConfirmationRequest, kind: "accept" | "revoke") { await this.run("Updating a confirmation", async valid => {
    const ref = this.reference(), review = this.state.review; if (!review) throw new UiRefusal("session-state-conflict");
    const current = review.report.review.evaluation.confirmationRequests.find(value => value.confirmationRef === request.confirmationRef);
    if (!current || current.mappingDigest !== request.mappingDigest || current.mappingRevision !== request.mappingRevision || current.schemaFingerprint !== request.schemaFingerprint) throw new UiRefusal("stale-revision");
    const result = take(await this.port.edit(ref.accountId, ref.sessionId, { version: 1, kind: "confirmation", expectedRevision: review.report.state.draftRevision, command: { version: 1, kind, confirmationRef: current.confirmationRef, schemaFingerprint: current.schemaFingerprint, mappingDigest: current.mappingDigest, mappingRevision: current.mappingRevision } })); if (valid()) this.set({ session: result.session, review: { version: 1, session: result.session, report: result.report }, acknowledged: false });
  }, true); }
  async listMappings() { await this.run("Loading saved mappings", async valid => { const mappings = take(await this.port.listMappings({ version: 1 })); if (valid()) this.set({ mappings }); }); }
  async readMapping(mappingId: string) { await this.run("Reading a saved mapping", async valid => { const savedMapping = take(await this.port.readMapping({ version: 1, mappingId })); if (valid()) this.set({ savedMapping }); }); }
  async saveMapping(label: string) { await this.run("Saving an immutable mapping", async valid => { const ref = this.reference(); take(await this.port.saveMapping({ version: 1, ...ref, expectedRevision: this.state.session!.draftRevision, label })); if (!valid()) return; const mappings = take(await this.port.listMappings({ version: 1 })); if (valid()) this.set({ mappings, notice: "Saved a new immutable draft snapshot. It carries no confirmations." }); }, true); }
  async removeMapping(mappingId: string) { await this.run("Deleting a saved snapshot", async valid => { take(await this.port.removeMapping({ version: 1, mappingId, expectedMappingRevision: 1 })); if (!valid()) return; const mappings = take(await this.port.listMappings({ version: 1 })); if (valid()) this.set({ mappings, savedMapping: null, notice: "Snapshot deleted. Already copied sessions remain usable." }); }); }
  async applyMapping(mappingId: string) { await this.run("Copying the saved draft", async valid => { const ref = this.reference(), result = take(await this.port.applyMapping({ version: 1, ...ref, expectedRevision: this.state.session!.draftRevision, mappingId, expectedMappingRevision: 1 })); if (valid()) { this.set({ session: result.session, review: { version: 1, session: result.session, report: result.report }, acknowledged: false, inspectionPages: {}, notice: "Draft copied. All confirmations were cleared; review and confirm the current source meanings." }); const inspection = take(await this.port.inspect({ version: 1, ...ref, columnPageIndex: 0 })); if (valid()) this.set({ inspection, inspectionPages: { 0: inspection } }); } }, true); }
  async preview() { await this.run("Building a current preview", async valid => { const ref = this.reference(), preview = take(await this.port.buildPreview({ version: 1, ...ref, expectedRevision: this.state.session!.draftRevision })); if (!valid()) return; this.set({ session: { ...this.state.session!, state: "preview-ready" }, review: null, acknowledged: false, previewCurrent: false }); await this.loadPreview(valid, preview); }, true); }
  async previewPage(pageIndex: number) { await this.run("Loading preview trades", async valid => { const ref = this.reference(), preview = this.state.preview; if (!preview) throw new UiRefusal("preview-not-found"); const previewPage = take(await this.port.previewPage({ version: 1, ...ref, previewDigest: preview.previewDigest, pageIndex })); if (valid()) this.set({ previewPage }); }); }
  async returnToReview() { await this.run("Returning to review", async valid => { const ref = this.reference(), preview = this.state.previewRecovery?.preview ?? this.state.preview; if (!preview) throw new UiRefusal("preview-not-found"); let result: Awaited<ReturnType<ImportClientPort["returnToReview"]>>; try { result = await this.port.returnToReview({ version: 1, ...ref, expectedRevision: preview.draftRevision, previewDigest: preview.previewDigest }); } catch { result = { ok: false, code: "session-storage-unavailable" }; } if (!valid()) return; if (!result.ok && result.code === "session-storage-unavailable") { await this.load(valid); return; } take(result); if (valid()) await this.load(valid); }, true); }
  async remove() { await this.run("Removing the unlinked session", async valid => { const ref = this.reference(); take(await this.port.remove(ref.accountId, ref.sessionId, this.state.session!.draftRevision)); if (!valid()) return; const sessions = take(await this.port.list(ref.accountId)); if (valid()) { this.set({ sessions, sessionId: "", session: null, review: null, preview: null, previewRecovery: null, previewCurrent: false, previewPage: null, inspection: null, inspectionPages: {}, handoff: null, file: null, acknowledged: false }); this.onHints({ mode: "generic", accountId: ref.accountId, sessionId: "" }); } }); }
  async approve() { await this.run("Approving and importing", async valid => {
    const ref = this.reference(), preview = this.state.preview; if (!preview || !this.state.previewCurrent || !this.state.previewRecovery || this.state.previewRecovery.displayCurrency == null || !this.samePreview(preview, this.state.previewRecovery.preview) || preview.receipt.importEligibility !== "confirmable" || !this.state.acknowledged) throw new UiRefusal("preview-approval-blocked");
    let result: Awaited<ReturnType<ImportClientPort["approve"]>>; try { result = await this.port.approve({ version: 1, ...ref, expectedRevision: preview.draftRevision, previewDigest: preview.previewDigest, acknowledgeSourceCharacteristics: true }); } catch { result = { ok: false, code: "session-storage-unavailable" }; }
    if (!valid()) return;
    if (!result.ok && result.code === "session-storage-unavailable") { await this.load(valid); if (valid()) this.set({ notice: "Recovered durable progress after the lost approval response. Continue explicitly when ready." }); return; }
    const handoff = take(result); if (!valid()) return; this.set({ handoff,jobId:handoff.jobId,progress:null,archivedSession:null, file:null, session: { ...this.state.session!, state: "job-linked" }, preview: null, previewRecovery: null, previewCurrent: false, previewPage: null, acknowledged: false });
    await this.resumeOnce(valid);
  }, true); }
  private async resumeOnce(valid: () => boolean) { const ref = this.reference(), handoff = this.state.handoff; if (!handoff || !["preparing", "ready", "applying", "retryable-failure"].includes(handoff.jobState)) return; try { const result = await this.port.resume(ref.accountId, handoff.jobId); if (valid() && result.message) this.set({ notice: result.message }); } catch { if (valid()) this.set({ notice: "Execution response was lost. Reading durable progress; continue explicitly if needed." }); } if (!valid()) return; const current = take(await this.port.handoff({ version: 1, ...ref })); if (valid()){this.set({ handoff: current,jobId:current.jobId });if(this.port.progress)await this.readJob(valid);} }
  async resume() {if(this.state.progress&&this.port.jobControl)return this.controlJob("continue-once"); await this.run("Continuing the durable import", valid => this.resumeOnce(valid), true); }
  private async readJob(valid:()=>boolean){if(!this.port.progress||!this.state.jobId)return;const progress=take(await this.port.progress({version:1,accountId:this.state.accountId,jobId:this.state.jobId}));if(progress.accountId!==this.state.accountId||progress.jobId!==this.state.jobId)throw new UiRefusal("worker-record-invalid");if(valid())this.set({progress});}
  async refreshJob(){await this.run("Refreshing import progress",valid=>this.readJob(valid));}
  async pollJob():Promise<boolean>{if(this.polling)return this.polling;if(this.state.busy||!this.port.progress||!this.state.jobId)return true;const generation=this.generation,sequence=this.sequence,valid=()=>this.current(generation,sequence),accountId=this.state.accountId,jobId=this.state.jobId;
   this.polling=(async()=>{try{const result=await this.port.progress!({version:1,accountId,jobId});if(!valid())return true;if(!result.ok){this.set({notice:"Progress could not be refreshed. Automatic checks will back off; Refresh progress is always available."});return false;}if(result.value.accountId!==accountId||result.value.jobId!==jobId){this.set({error:errorMessage("worker-record-invalid")});return false;}this.set({progress:result.value});return true;}catch{return false;}finally{this.polling=null;}})();return this.polling;
  }
  async selectJob(jobId:string){if(!/^job-[a-f0-9]{64}$/.test(jobId))return;await this.run("Opening import job",async valid=>{this.set({mode:"generic",jobId,sessionId:"",session:null,review:null,inspection:null,preview:null,previewRecovery:null,previewCurrent:false,previewPage:null,handoff:null,archivedSession:null,file:null,acknowledged:false});this.onHints({mode:"generic",accountId:this.state.accountId,sessionId:"",jobId});await this.readJob(valid);});}
  async history(filter:JobFilter=this.state.jobFilter,direction:"first"|"next"|"previous"|"refresh"="first"){if(!this.port.jobPage)return;await this.run("Loading import history",async valid=>{let cursor:string|null=null,previous=[...this.state.jobPreviousCursors];if(direction==="next"){cursor=this.state.jobPage?.nextCursor??null;if(!cursor)return;previous.push(this.state.jobCursor);}else if(direction==="previous"){if(!previous.length)return;cursor=previous.pop()??null;}else if(direction==="refresh"){previous=[];}else previous=[];const page=take(await this.port.jobPage!({version:1,accountId:this.state.accountId,filter,cursor}));if(page.accountId!==this.state.accountId||page.filter!==filter)throw new UiRefusal("worker-record-invalid");if(valid())this.set({jobPage:page,jobFilter:filter,jobCursor:cursor,jobPreviousCursors:previous});});}
  async controlJob(operation:JobControlRequest["operation"]){if(!this.port.jobControl||!this.state.progress)return;await this.run(operation==="pause"?"Pausing background work":operation==="enable-background"?"Enabling background work":"Continuing one processing pass",async valid=>{const current=this.state.progress!;const result=await this.port.jobControl!({version:1,accountId:this.state.accountId,jobId:current.jobId,expectedControlRevision:current.background.revision,operation});if(!valid())return;if(!result.ok)throw new UiRefusal(result.code);if(result.value.accountId!==this.state.accountId||result.value.jobId!==current.jobId)throw new UiRefusal("worker-record-invalid");this.set({progress:result.value,file:null,notice:operation==="continue-once"?"One bounded processing pass finished.":operation==="pause"?"Background work paused. Already committed trades remain.":"Automatic processing requested. The worker runs independently when deployment is available."});},operation!=="pause");}
  async archiveSource(acknowledged:boolean){if(!acknowledged||!this.port.archiveSource||!this.state.session||this.state.session.state!=="job-linked")return;await this.run("Removing retained source",async valid=>{const accountId=this.state.accountId,sessionId=this.state.sessionId,revision=this.state.session!.draftRevision;let result;try{result=await this.port.archiveSource!({version:1,accountId,sessionId,expectedRevision:revision,acknowledgeSourceRemoval:true});}catch{result={ok:false as const,code:"worker-unavailable" as const};}if(!valid())return;
   if(!result.ok&&result.code==="worker-unavailable"&&this.port.archivedSession)result=await this.port.archivedSession({version:1,accountId,sessionId});const archivedSession=take(result);if(!valid())return;if(archivedSession.accountId!==accountId||archivedSession.sessionId!==sessionId)throw new UiRefusal("source-archive-invalid");this.set({archivedSession,jobId:archivedSession.jobId,progress:archivedSession.progress,session:null,handoff:null,file:null,review:null,preview:null,previewRecovery:null,previewCurrent:false,inspection:null,acknowledged:false,notice:"Retained source removed. The approved job and imported trades remain."});const sessions=take(await this.port.list(accountId));if(valid())this.set({sessions});});}

}
