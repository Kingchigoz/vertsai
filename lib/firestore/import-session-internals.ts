import {isImportPlatformId} from "@/lib/trading/import/platforms";
import {decodeEnrichmentPreviewRecord,joinEnrichmentPreview} from "@/lib/trading/import/enrichment-proof";
import {replayEnrichmentProof} from "@/lib/trading/import/enrichment";
import "server-only";
import { financialV2WritesEnabled } from "@/lib/server/import-financial-policy";
import { evaluateGenericImport, genericPreviewResultDigest } from "@/lib/trading/import/generic-evaluation";
import { evaluateImportMappingDraft } from "@/lib/trading/import/mapping-workflow";
import { genericConfirmationDigest, genericWorkflowContextDigest } from "@/lib/trading/import/generic-provenance";
import { importAccountContextDigest } from "@/lib/trading/import/workflow-contract";
import { IMPORT_BUDGET, ImportSafetyError, financialSignature } from "@/lib/trading/import/jobs";
import { readCoverage, readClaimDocuments, resolveClaimOwner, coverageRef, type ClaimDocument } from "./execution-claims";
import { decodeGenericImportPreviewReceipt, decodeImportSessionPreviewRecord, decodeImportSessionPreviewPage, decodeImportSessionPreviewView, importSessionPreviewDigest, importPreviewPageDigest, type ImportSessionPreviewRecord, type ImportSessionPreviewPage, type ImportSessionPreviewView, type ImportSessionPreviewResult } from "@/lib/trading/import/session-preview-contract";

import { getAdminDb } from "@/lib/firestore/admin";
import {decodeTradeForImportIndex} from "@/lib/firestore/trades";
import {financialGroupRef} from "@/lib/firestore/import-financial-groups";
import {isFinancialGroupRecord} from "@/lib/trading/financial-knowledge";
import {validateHistoricalFinancialGroup} from "@/lib/trading/import/financial-plan";
import { getAccount } from "@/lib/firestore/accounts";
import { hasOnlyKeys, inspectBoundedJson, isPlainRecord } from "@/lib/trading/import/contract-runtime";
import { digest } from "@/lib/trading/import/event-identity";
import { decodeImportMappingDraft } from "@/lib/trading/import/mapping-draft";
import { reviewImportMappingReviewState } from "@/lib/trading/import/mapping-review-state";
import { verifyRetainedImportSource } from "@/lib/trading/import/retained-source";

import { decodeListImportSessionsRequest, decodeImportSessionQuota, type ImportSessionFailure, type ImportSessionResult, type ImportSessionQuota, type LoadedImportSession } from "@/lib/trading/import/session-contract";
import { PHASE_3_WORKFLOW_LIMITS as L, type ImportSessionRecord, type ImportDraftRecord } from "@/lib/trading/import/workflow-contract";

import { validSavedReference,decodeSavedMappingSummary } from "@/lib/trading/import/saved-mapping-contract";
import { isJobId,validWorkflowAcknowledgment } from "@/lib/trading/import/session-handoff-contract";

type Tx = FirebaseFirestore.Transaction;
type Ref = FirebaseFirestore.DocumentReference;
const encoder = new TextEncoder();
const rootKeys = ["version", "sessionId", "ownerUid", "accountId", "state", "mode", "createdAt", "updatedAt", "source", "draftRevision", "previewDigest", "approvedJobId", "safeFailureCode"];
const draftKeys = ["version", "ownerUid", "accountId", "sessionId", "draftRevision", "structuralSchemaFingerprint", "draft", "assembledSpecification", "confirmations", "workflowAcknowledgment", "selectedTemplate", "updatedAt"];
export class Refusal extends Error {
  readonly result: ImportSessionFailure;
  constructor(result: ImportSessionFailure) {
    super(result.code);
    this.result = result;
  }
}
export function fail(code: Exclude<ImportSessionFailure["code"], "stale-revision" | "source-csv-invalid">): never { throw new Refusal({ ok: false, code }); }
export function take<T>(result: ImportSessionResult<T>): T { if (!result.ok) throw new Refusal(result); return result.value; }
export async function safe<T>(
  work: () => Promise<T>,
): Promise<ImportSessionResult<T>> {
  try {
    return { ok: true, value: await work() };
  } catch (error) {
    return error instanceof Refusal
      ? error.result
      : { ok: false, code: "session-storage-unavailable" };
  }
}
export function uidCheck(uid: string) {
  if (typeof uid !== "string" || uid.length > 128 || !decodeListImportSessionsRequest({ accountId: uid }).ok) fail("session-request-invalid");
}
export function refs(uid: string) {
  const user = getAdminDb().collection("users").doc(uid);
  return { sessions: user.collection("importSessions"), quota: user.collection("importWorkflowMeta").doc("limits") };
}
export function bytes(value: unknown) { return encoder.encode(JSON.stringify(value)).byteLength; }
export function bounded(value: unknown, maximum: number) { if (bytes(value) > maximum) fail("session-resource-limit"); }
export function detached<T>(value: T): T { return JSON.parse(JSON.stringify(value)) as T; }
export function exact(value: unknown, keys: readonly string[]): value is Record<string, unknown> {
  try { return !inspectBoundedJson(value) && hasOnlyKeys(value, keys) && keys.every((key) => Object.hasOwn(value as object, key)); }
  catch { return false; }
}
export function iso(value: unknown): value is string {
  return typeof value === "string" && value.length === 24 && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
}
export function hash(value: unknown) { return typeof value === "string" && /^[0-9a-f]{64}$/.test(value); }
export function version(value: unknown) {
  if (value !== 1) fail(Number.isSafeInteger(value) ? "session-version-unsupported" : "session-record-invalid");
}
export function envelope(input: unknown, uid: string, sessionId: string): ImportSessionRecord {
  const withPlatform=isPlainRecord(input)&&Object.hasOwn(input,"platformId");
  if (!exact(input, withPlatform?[...rootKeys,"platformId","platformRevision"]:rootKeys)) fail("session-record-invalid");
  if (withPlatform&&(!isImportPlatformId(input.platformId)||!Number.isSafeInteger(input.platformRevision)||(input.platformRevision as number)<1)) fail("session-record-invalid");
  version(input.version);
  bounded(input, L.sourceShardBytes);
  if (input.ownerUid !== uid || input.sessionId !== sessionId || !hash(sessionId)
    || !decodeListImportSessionsRequest({ accountId: input.accountId }).ok
    || !iso(input.createdAt) || !iso(input.updatedAt) || input.updatedAt < input.createdAt
    || !Number.isSafeInteger(input.draftRevision) || (input.draftRevision as number) < 0
    || !["generic", "legacy-ttp"].includes(input.mode as string)
    || !["awaiting-upload", "reviewing", "preview-ready", "confirming", "job-linked"].includes(input.state as string)
    || (input.previewDigest !== null && !hash(input.previewDigest))
    || (input.approvedJobId !== null && !isJobId(input.approvedJobId))
    || (input.safeFailureCode !== null && !["storage-unavailable", "source-unavailable", "source-integrity-invalid", "resource-limit", "stale-revision", "stale-preview", "account-context-changed", "origin-unavailable", "handoff-incomplete"].includes(input.safeFailureCode as string))) fail("session-record-invalid");
  if (input.state === "awaiting-upload") {
    if (input.source !== null || input.draftRevision !== 0 || input.previewDigest !== null || input.approvedJobId !== null) fail("session-record-invalid");
  } else {
    if (!isPlainRecord(input.source) || (input.draftRevision as number) < 1) fail("session-record-invalid");
    if (["reviewing", "preview-ready"].includes(input.state as string) && input.approvedJobId !== null) fail("session-record-invalid");
    if (input.state === "reviewing" && input.previewDigest !== null) fail("session-record-invalid");
    if (input.state !== "reviewing" && !hash(input.previewDigest)) fail("session-record-invalid");
    if (["confirming", "job-linked"].includes(input.state as string) && !isJobId(input.approvedJobId)) fail("session-record-invalid");
  }
  return structuredClone(input) as unknown as ImportSessionRecord;
}
export function supported(session: ImportSessionRecord) {
  if (session.mode !== "generic" || !["awaiting-upload", "reviewing", "preview-ready"].includes(session.state)) fail("session-state-conflict");
}
export function expired(session: ImportSessionRecord, now: string) {
  return session.state === "awaiting-upload" && Date.parse(now) - Date.parse(session.createdAt) >= L.unacceptedReservationLifetimeMs;
}
export async function account(tx: Tx, uid: string, accountId: string, active: boolean) {
  const current = await getAccount(uid, accountId, tx);
  if (!current) fail("account-not-found");
  if (active && current.status !== "active") fail("account-inactive");
}
export async function owned(tx: Tx, ref: Ref, uid: string, accountId: string): Promise<ImportSessionRecord | null> {
  const doc = await tx.get(ref);
  if (!doc.exists) return null;
  const session = envelope(doc.data(), uid, ref.id);
  if (session.accountId !== accountId) fail("session-not-found");
  return session;
}
export function accountKey(accountId: string) { return digest(["vertsai.import.session-account-quota", 1, accountId]); }
export function countsFor(sessions: ImportSessionRecord[]) {
  const counts: Record<string, number> = Object.create(null);
  for (const session of sessions) { const key = accountKey(session.accountId); counts[key] = (counts[key] ?? 0) + 1; }
  return counts;
}
export async function inventory(tx: Tx, uid: string) {
  const r = refs(uid);
  const quotaDoc = await tx.get(r.quota);
  const docs = await tx.get(r.sessions.limit(L.sessionsPerUid + 1));
  if (docs.size > L.sessionsPerUid) fail("session-record-invalid");
  const sessions = docs.docs.map((doc) => envelope(doc.data(), uid, doc.id));
  const quota: ImportSessionQuota = quotaDoc.exists ? take(decodeImportSessionQuota(quotaDoc.data()))
    : { version: 1, sessionCount: 0, sessionCountsByAccount: {}, savedMappingCount: 0 };
  if (!quotaDoc.exists && sessions.length) fail("session-record-invalid");
  const mappings=await tx.get(getAdminDb().collection("users").doc(uid).collection("importMappings").select("version","ownerUid","mappingId","revision","label","structuralSchemaFingerprint","createdAt").limit(L.savedMappingsPerUid+1));
  if(mappings.size>L.savedMappingsPerUid || quota.savedMappingCount!==mappings.size)fail("session-record-invalid");
  for(const doc of mappings.docs){const checked=decodeSavedMappingSummary(doc.data(),uid,doc.id);if(!checked.ok)fail("session-record-invalid");}
  const actual = countsFor(sessions);
  if (quota.sessionCount !== sessions.length || Object.keys(actual).length !== Object.keys(quota.sessionCountsByAccount).length
    || Object.entries(actual).some(([key, count]) => quota.sessionCountsByAccount[key] !== count)) fail("session-record-invalid");
  bounded(quota, L.uploadMetadataBytes);
  return { sessions, quota };
}
export function nextQuota(sessions: ImportSessionRecord[], savedMappingCount: number): ImportSessionQuota {
  const quota = take(decodeImportSessionQuota({ version: 1, sessionCount: sessions.length, sessionCountsByAccount: countsFor(sessions), savedMappingCount }));
  bounded(quota, L.uploadMetadataBytes); return quota;
}
export async function children(tx: Tx, ref: Ref) {
  const source = await tx.get(ref.collection("source").limit(L.sourceShards + 1));
  const state = await tx.get(ref.collection("state").limit(3));
  if (source.size > L.sourceShards || source.docs.some((doc) => !/^(0[0-9]|1[0-5])$/.test(doc.id))
    || state.size > 2 || state.docs.some((doc) => !["draft","enrichmentPreview"].includes(doc.id))) fail("session-record-invalid");
  const preview = await tx.get(ref.collection("preview").limit(25));
  if (preview.size > 24 || preview.docs.some((doc) => !/^(record|page-00(?:0[0-9]|1[0-9])|enrichment-00[0-2])$/.test(doc.id))) fail("session-record-invalid");
  const handoff=await tx.get(ref.collection("handoff").limit(2));
  if(handoff.size>1 || handoff.docs.some(doc=>doc.id!=="record"))fail("session-record-invalid");
  const enrichment=state.docs.find(doc=>doc.id==="enrichmentPreview"),shards=preview.docs.filter(doc=>doc.id.startsWith("enrichment-"));
  if(enrichment){const record=decodeEnrichmentPreviewRecord(enrichment.data());if(!record||record.sessionId!==ref.id||record.ownerUid!==ref.path.split("/")[1]||shards.length!==record.shardCount||shards.some((doc,index)=>doc.id!==`enrichment-${String(index).padStart(3,"0")}`))fail("session-record-invalid");const proof=joinEnrichmentPreview(record,shards.map(doc=>doc.data()));if(!proof||!replayEnrichmentProof(proof))fail("session-record-invalid");}else if(shards.length)fail("session-record-invalid");
  return { source, state, preview, handoff };
}
export function clearEnrichmentChildren(tx:Tx,docs:Awaited<ReturnType<typeof children>>):void{
 for(const doc of [...docs.state.docs.filter(doc=>doc.id==="enrichmentPreview"),...docs.preview.docs.filter(doc=>doc.id.startsWith("enrichment-"))])tx.delete(doc.ref);
}
export async function load(tx: Tx, ref: Ref, session: ImportSessionRecord, allowLinked=false): Promise<LoadedImportSession> {
  if(!(allowLinked && session.mode==="generic" && session.state==="job-linked"))supported(session);
  const docs = await children(tx, ref);
  if(session.state!=="job-linked" && docs.handoff.size)fail("session-record-invalid");
  if (session.state === "awaiting-upload") {
    if (docs.source.size || docs.state.size || docs.preview.size) fail("session-record-invalid");
    return { session, source: null, draft: null };
  }
  const enrichment=docs.state.docs.find(doc=>doc.id==="enrichmentPreview"),ordinary=docs.preview.docs.filter(doc=>!doc.id.startsWith("enrichment-"));
  if(session.state!=="reviewing"&&enrichment)fail("session-record-invalid");
  if (session.state === "reviewing" && ordinary.length) fail("session-record-invalid");
  if (["preview-ready","job-linked"].includes(session.state)) storedPreview(docs.preview.docs,session);
  const shards = docs.source.docs.map((doc) => doc.data());
  // Firestore field ordering is not part of source identity; document IDs are.
  for (let i = 0; i < docs.source.docs.length; i++) if (docs.source.docs[i].id !== String(i).padStart(2, "0")) fail("source-integrity-invalid");
  const source = take(verifyRetainedImportSource({ manifest: session.source, shards }));
  const draftDoc=docs.state.docs.find(doc=>doc.id==="draft");if(!draftDoc)fail("session-record-invalid");
  const data = draftDoc.data();
  if (!exact(data, draftKeys)) fail("session-record-invalid");
  version(data.version); bounded(data, L.draftDocumentBytes);
  if (data.ownerUid !== session.ownerUid || data.accountId !== session.accountId || data.sessionId !== session.sessionId
    || data.draftRevision !== session.draftRevision || data.structuralSchemaFingerprint !== session.source!.fingerprint.structural
    || !iso(data.updatedAt) || data.updatedAt < session.createdAt || data.updatedAt > session.updatedAt
    || data.assembledSpecification !== null || !validSavedReference(data.selectedTemplate) || (session.state==="job-linked" ? !validWorkflowAcknowledgment(data.workflowAcknowledgment) : data.workflowAcknowledgment !== null)
    || !Array.isArray(data.confirmations)) fail("session-record-invalid");
  if(enrichment){const record=decodeEnrichmentPreviewRecord(enrichment.data());if(!record||record.accountId!==session.accountId||record.draftRevision!==session.draftRevision||record.sourceBinding.artifactDigest!==session.source!.artifactDigest||record.sourceBinding.retainedSourceDigest!==session.source!.retainedDigest||record.sourceBinding.structuralSchemaFingerprint!==session.source!.fingerprint.structural)fail("session-record-invalid");}
  const decoded = decodeImportMappingDraft(data.draft);
  if (!decoded.ok) fail(decoded.code === "workflow-resource-limit" ? "session-resource-limit" : "session-record-invalid");
  const reviewed = reviewImportMappingReviewState({
    version: 1,
    source,
    state: {
      version: 1,
      draftRevision: data.draftRevision,
      structuralSchemaFingerprint: data.structuralSchemaFingerprint,
      draft: decoded.value,
      confirmations: data.confirmations,
    },
  });
  if (!reviewed.ok) fail(reviewed.code === "workflow-resource-limit" ? "session-resource-limit" : "session-record-invalid");
  return {
    session,
    source,
    draft: {
      ...data,
      draft: reviewed.value.state.draft,
      confirmations: reviewed.value.state.confirmations,
    } as unknown as ImportDraftRecord,
  };
}

export class PreviewRefusal extends Error {
  constructor(readonly result: Exclude<ImportSessionPreviewResult<never>, { ok: true }>) { super(result.code); }
}
export function previewTake<T>(result: ImportSessionPreviewResult<T>): T { if (!result.ok) throw new PreviewRefusal(result); return result.value; }
export function previewFail(code: "preview-not-found" | "preview-record-invalid" | "stale-preview" | "account-context-changed" | "preview-mapping-not-executable"): never { throw new PreviewRefusal({ ok: false, code }); }
export async function previewSafe<T>(work: () => Promise<T>): Promise<ImportSessionPreviewResult<T>> {
  try { return { ok: true, value: await work() }; }
  catch (error) {
    if (error instanceof Refusal || error instanceof PreviewRefusal) return error.result;
    if (error instanceof ImportSafetyError) return { ok: false, code: error.code === "resource-limit" ? "session-resource-limit" : "stale-preview" };
    return { ok: false, code: "session-storage-unavailable" };
  }
}
export function storedPreview(docs: readonly FirebaseFirestore.QueryDocumentSnapshot[], session: ImportSessionRecord) {
  const held = docs.find((doc) => doc.id === "record");
  if (!held || !exact(held.data(),["version","payload"]) || held.data().version !== 1) previewFail("preview-record-invalid");
  const record = previewTake(decodeImportSessionPreviewRecord(held.data().payload));
  if (record.previewDigest !== session.previewDigest || record.receipt.ownerUid !== session.ownerUid || record.receipt.accountId !== session.accountId || record.receipt.sessionId !== session.sessionId || record.receipt.draftRevision !== session.draftRevision || docs.length !== record.pageDigests.length + 1) previewFail("preview-record-invalid");
  const pages: ImportSessionPreviewPage[] = [];
  for (let index = 0; index < record.pageDigests.length; index++) {
    const heldPage = docs.find((doc) => doc.id === `page-${String(index).padStart(4,"0")}`);
    if (!heldPage || !exact(heldPage.data(),["version","payload"]) || heldPage.data().version !== 1) previewFail("preview-record-invalid");
    const page = previewTake(decodeImportSessionPreviewPage(heldPage.data().payload));
    if (page.version !== record.version || page.pageIndex !== index || page.pageCount !== record.pageDigests.length || importPreviewPageDigest(page) !== record.pageDigests[index]) previewFail("preview-record-invalid");
    pages.push(page);
  }
  if (pages.reduce((sum,page) => sum+page.trades.length,0) !== record.receipt.counts.reconstructedTrades) previewFail("preview-record-invalid");
  bounded({ record, pages },IMPORT_BUDGET.previewBytes);
  return { record, pages };
}
export function previewView(record: ImportSessionPreviewRecord): ImportSessionPreviewView {
  const { ownerUid: _owner, accountId, sessionId, ...receipt } = record.receipt;
  void _owner;
  return previewTake(decodeImportSessionPreviewView({ version: record.version, accountId, sessionId, state: "preview-ready", draftRevision: receipt.draftRevision, previewDigest: record.previewDigest, receipt, pageCount: record.pageDigests.length, diagnostics: record.diagnostics }));
}
export async function previewReplay(tx: Tx, uid: string, ref: Ref, session: ImportSessionRecord, now: string, evaluatorVersion: 1|2 = financialV2WritesEnabled() ? 2 : 1) {
  const current = await getAccount(uid,session.accountId,tx); if (!current) fail("account-not-found");
  if (current.status !== "active") fail("account-inactive");
  const loaded = await load(tx,ref,session); if (!loaded.source || !loaded.draft || !session.source) fail("session-record-invalid");
  const mapping = evaluateImportMappingDraft({ version: 1, source: loaded.source, draft: loaded.draft.draft, confirmations: loaded.draft.confirmations });
  if (!mapping.ok) fail(mapping.code === "workflow-resource-limit" || mapping.code === "source-resource-limit" ? "session-resource-limit" : "session-record-invalid");
  if (mapping.value.readiness !== "executable-mapping" || !loaded.draft.draft.workflowContext) throw new PreviewRefusal({ ok: false, code: "preview-mapping-not-executable", diagnostics: mapping.value.diagnostics.slice(0,256).map((item) => ({ code: item.code, message: item.message.slice(0,512), sourceOrdinal: null, severity: "blocking" })) });
  const context = loaded.draft.draft.workflowContext;
  const accountContextDigest = importAccountContextDigest({ version: 1, accountId: current.id, status: current.status, currency: current.currency, markets: current.markets, category: current.category, capitalKind: current.capitalKind, timezone: current.timezone, dayBoundaryMinutes: current.dayBoundaryMinutes });
  if (!accountContextDigest.ok) fail("session-record-invalid");
  const input = { version: 1 as const, source: loaded.source, mapping: mapping.value, confirmations: loaded.draft.confirmations, workflowContext: context, account: current, knownFingerprints: null, now };
  let evaluation = evaluateGenericImport(input,evaluatorVersion);
  let duplicateSnapshotDigest = digest(["vertsai.import.duplicate-snapshot",1,{ kind: "not-checked" }]);
  if (evaluation.candidateWork.length && evaluation.reconstructionStatus === "complete") {
    const coverage = await readCoverage(tx,uid,session.accountId);
    const coverageDocument = await tx.get(coverageRef(uid,session.accountId));
    const documents = new Map<string,ClaimDocument>();
    const families = new Set(evaluation.candidateWork.flatMap((item) => item.identities.map((identity) => identity.family)));
    if (families.size > 400) fail("session-resource-limit");
    for (const item of evaluation.candidateWork) {
      const read = await readClaimDocuments(tx,uid,session.accountId,coverage,item.identities);
      for (const [family,document] of read) documents.set(family,document);
    }
    const ordered = [...documents].sort(([a],[b]) => a.localeCompare(b));
    if (inspectBoundedJson(ordered)) fail("session-record-invalid"); bounded(ordered,IMPORT_BUDGET.claimBytes);
    const coverageBinding = coverageDocument.exists && digest(coverageDocument.data()) === digest(coverage) ? coverage : { kind: "empty-account", token: coverage.token };
    duplicateSnapshotDigest = digest(["vertsai.import.duplicate-snapshot",1,{ coverage: coverageBinding, claims: ordered }]);
    const known: [string,string][] = [];
    try {
      const financialRecords: [string,string][] = [],readGroups=new Map<string,unknown>();let financialReadBytes=0;
      for (const item of evaluation.candidateWork) {
        const owner = resolveClaimOwner(documents,item.identities,item.tradeId);
        if (!owner) continue;
        if(evaluatorVersion===2){
          const stored=await tx.get(getAdminDb().collection("users").doc(uid).collection("trades").doc(owner));
          if(!stored.exists)throw new ImportSafetyError("financial-conflict","Existing execution evidence has no matching owned trade.");
          const raw=stored.data();financialReadBytes+=new TextEncoder().encode(JSON.stringify(raw)).length;if(financialReadBytes>IMPORT_BUDGET.previewBytes)fail("session-resource-limit");
          const existing=await decodeTradeForImportIndex(owner,raw!,{uid,transaction:tx});
          financialRecords.push([`trade:${owner}`,digest(raw)]);
          if(existing.accountId!==session.accountId||financialSignature(existing)!==financialSignature(item.input))throw new ImportSafetyError("financial-conflict","Existing executions carry different financial authority or amounts.");
          const descriptor=evaluation.candidateWork.find(candidate=>candidate.financialGroup?.groupId===existing.financial?.groupRef)?.financialGroup;
          if(existing.financial?.groupRef){
            if(!descriptor)throw new ImportSafetyError("financial-conflict","Existing combined result has different membership.");
            if(!readGroups.has(descriptor.groupId)){const group=(await tx.get(financialGroupRef(uid,descriptor.groupId))).data();financialReadBytes+=new TextEncoder().encode(JSON.stringify(group??null)).length;if(financialReadBytes>IMPORT_BUDGET.previewBytes)fail("session-resource-limit");readGroups.set(descriptor.groupId,group);financialRecords.push([`group:${descriptor.groupId}`,digest(group??null)]);}
            const group=readGroups.get(descriptor.groupId);
            if(!isFinancialGroupRecord(group)||!validateHistoricalFinancialGroup(group.descriptor)||group.state!=="complete"||group.accountId!==session.accountId||group.descriptor.financialSignature!==descriptor.financialSignature||!group.committedMemberIds.includes(owner))throw new ImportSafetyError("financial-conflict","Existing combined result is incomplete, invalidated or changed.");
          }
        }
        known.push([`trade:${item.tradeId}`,owner]);
      }
      if(evaluatorVersion===2)duplicateSnapshotDigest=digest(["vertsai.import.duplicate-snapshot",2,{coverage:coverageBinding,claims:ordered,financialRecords:financialRecords.sort(([a],[b])=>a.localeCompare(b))}]);
      evaluation = evaluateGenericImport({ ...input, knownFingerprints: known },evaluatorVersion);
    } catch (error) {
      if (!(error instanceof ImportSafetyError) || !["identity-ambiguous","financial-conflict"].includes(error.code)) throw error;
      const diagnostic = { code: error.code === "financial-conflict" ? "financial-conflict" : "execution-overlap", message: error.code === "financial-conflict" ? "Existing executions carry changed financial authority, amounts or group membership." : "Existing execution evidence has an ambiguous or partial overlap.", sourceOrdinal: null, severity: "blocking" as const };
      evaluation = { ...evaluation, ...(evaluatorVersion===2?{importEligibility:"blocked" as const,normalizedPlan:null,normalizedPlanDigest:null}:{}), duplicateCheckStatus: "blocked", counts: { ...evaluation.counts, blockingDiagnostics: evaluation.counts.blockingDiagnostics + 1, suppressedDiagnostics: evaluation.counts.suppressedDiagnostics + (evaluation.diagnostics.length >= 256 ? 1 : 0) }, diagnostics: [...evaluation.diagnostics,diagnostic].slice(0,256) };
      evaluation.previewResultDigest = genericPreviewResultDigest(evaluation);
    }
  }
  if (!evaluation.evidenceDigest) {
    if (evaluation.diagnostics.some((item) => item.code === "financial-scope-unsupported")) throw new PreviewRefusal({ ok: false, code: "financial-scope-unsupported", diagnostics: evaluation.diagnostics });
    if (evaluation.diagnostics.some((item) => item.code === "generic-evidence-resource-limit")) fail("session-resource-limit");
    fail("session-record-invalid");
  }
  const sourceDocs = await tx.get(ref.collection("source").limit(L.sourceShards+1));
  const rawDraft = await tx.get(ref.collection("state").doc("draft"));
  const sourceSnapshotDigest = digest(["vertsai.import.source-snapshot",1,{ manifest: session.source, shards: sourceDocs.docs.map((doc) => doc.data()) }]);
  const draftSnapshotDigest = digest(["vertsai.import.draft-snapshot",1,rawDraft.data()]);
  const receipt = previewTake(decodeGenericImportPreviewReceipt({ version: evaluatorVersion, evaluatorVersion, ...(evaluation.evaluatorVersion === 2 ? {financialSummary:evaluation.financialSummary,financialSummaryDigest:evaluation.financialSummaryDigest} : {}), mode: "generic", ownerUid: uid, accountId: session.accountId, sessionId: session.sessionId, artifactDigest: session.source.artifactDigest, retainedDigest: session.source.retainedDigest, structuralSchemaFingerprint: session.source.fingerprint.structural, draftRevision: session.draftRevision, mappingDigest: mapping.value.mappingDigest!, mappingRevision: mapping.value.mappingRevision!, confirmationDigest: genericConfirmationDigest(loaded.draft.confirmations), workflowContextDigest: genericWorkflowContextDigest(context), accountContextDigest: accountContextDigest.value, normalizedPlanDigest: evaluation.normalizedPlanDigest, previewResultDigest: evaluation.previewResultDigest, mappingReadiness: "executable-mapping", canonicalStatus: evaluation.canonicalStatus, financialCompleteness: evaluation.financialCompleteness, legacyCompatibility: evaluation.legacyCompatibility, reconstructionStatus: evaluation.reconstructionStatus, duplicateCheckStatus: evaluation.duplicateCheckStatus, importEligibility: evaluation.importEligibility, counts: evaluation.counts, builtAt: now }));
  const pageCount = Math.ceil(evaluation.trades.length/L.displayPageRows);
  if (pageCount > 20) fail("session-resource-limit");
  const pages = Array.from({ length: pageCount },(_,index) => previewTake(decodeImportSessionPreviewPage({ version: evaluatorVersion, pageIndex: index, pageCount, trades: evaluation.trades.slice(index*L.displayPageRows,(index+1)*L.displayPageRows) })));
  const bound = { version: evaluatorVersion, receipt, evidenceDigest: evaluation.evidenceDigest, sourceSnapshotDigest, draftSnapshotDigest, duplicateSnapshotDigest, pageDigests: pages.map(importPreviewPageDigest), diagnostics: evaluation.diagnostics };
  const record = previewTake(decodeImportSessionPreviewRecord({ ...bound, previewDigest: importSessionPreviewDigest(bound) }));
  bounded({ record, pages },IMPORT_BUDGET.previewBytes);
  return { record, pages, evaluation };
}
export async function currentPreview(tx: Tx, uid: string, ref: Ref, session: ImportSessionRecord, expectedDigest: string) {
  if (session.state !== "preview-ready" || session.previewDigest !== expectedDigest) previewFail("stale-preview");
  const docs = await children(tx,ref); const stored = storedPreview(docs.preview.docs,session);
  const replayed = await previewReplay(tx,uid,ref,session,stored.record.receipt.builtAt,stored.record.receipt.evaluatorVersion);
  if (replayed.record.receipt.accountContextDigest !== stored.record.receipt.accountContextDigest) previewFail("account-context-changed");
  if (replayed.record.previewDigest !== stored.record.previewDigest) previewFail("stale-preview");
  return stored;
}
