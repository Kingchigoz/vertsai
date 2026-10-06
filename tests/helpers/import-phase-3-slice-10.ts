import assert from "node:assert/strict";
import { createEmptyImportMappingDraft, type ImportMappingDraft } from "../../lib/trading/import/mapping-draft.ts";
import { evaluateImportMappingDraft } from "../../lib/trading/import/mapping-workflow.ts";
import { parseRetainedImportSource } from "../../lib/trading/import/retained-source.ts";
import type { MappingConfirmation } from "../../lib/trading/import/provenance.ts";
import type { MappingEntry } from "../../lib/trading/import/mapping-spec.ts";
import type { TradingAccount } from "../../lib/trading/accounts.ts";
import { testAccount } from "./import-firestore.ts";
export const SLICE10_NOW = "2026-10-05T12:00:00.000Z";
export function slice10Fixture(text?: string, modify?: (draft: ImportMappingDraft) => void) {
  const parsed = parseRetainedImportSource({ text: text ?? "Timestamp,Symbol,Action,Quantity,Price,Currency,Commission,Execution fee,Other fee,Total\n2026-01-02 03:04:05-07:00,AAPL,Buy,2,100,USD,1,1.5,0.5,3\n2026-01-02 04:04:05-07:00,AAPL,Sell,2,110,USD,1,1.5,0.5,3", filename: "slice10.csv", delimiter: null });
  assert.ok(parsed.ok); if (!parsed.ok) throw new Error("source fixture");
  const source = parsed.value;
  const column = (target: MappingEntry["target"], ordinal: number): MappingEntry => ({ target, input: { kind: "column", ordinal, header: source.headers[ordinal]! }, transforms: [], optional: false });
  const constant = (target: MappingEntry["target"], value: string): MappingEntry => ({ target, input: { kind: "constant", value, confirmationRef: "fixture:constant" }, transforms: [], optional: false });
  const components = ["financial.commission", "financial.executionFee", "financial.otherFee"] as const;
  const draft: ImportMappingDraft = { ...createEmptyImportMappingDraft(), entries: [column("timestamp",0), constant("instrument.market","stocks"), column("instrument.symbol",1), column("instrument.settlementCurrency",5), column("action",2), column("quantity",3), constant("quantityUnit","shares"), column("price",4), column("currency",5), ...components.map((target,index) => column(target,6+index)), column("financial.totalExecutionCost",9)], action: { mappings: [{ sourceValue: "Buy", side: "buy", positionEffect: "unspecified" }, { sourceValue: "Sell", side: "sell", positionEffect: "unspecified" }], quantitySign: "unsigned" }, time: { format: "yyyy-MM-dd HH:mm:ssXXX", timezone: { kind: "from-source" }, dstFold: "require-per-value" }, currency: { source: "row", value: null, allowMixed: false }, feeSemantics: { sign: "cost-positive", includes: "total-execution-cost" }, financialSemantics: [...components.map((target) => ({ target, scope: "execution" as const, basis: "source-reported" as const, authority: "advisory" as const, completeness: "complete" as const })), { target: "financial.totalExecutionCost", scope: "execution", basis: "source-reported", authority: "authoritative", completeness: "complete", executionCostTotal: { version: 1, includesComponentTargets: [...components] } }], workflowContext: { version: 1, rowGranularity: "execution", sourcePrecision: { pricesAreExact: true, priceScale: 0 }, reportedPnlSplit: "unavailable" } };
  modify?.(draft);
  const first = evaluateImportMappingDraft({ version: 1, source, draft, confirmations: [] }); assert.ok(first.ok); if (!first.ok) throw new Error("mapping fixture");
  const confirmations: MappingConfirmation[] = first.value.confirmationRequests.map((request) => ({ ...request, confirmedAt: SLICE10_NOW }));
  const current = evaluateImportMappingDraft({ version: 1, source, draft, confirmations }); assert.ok(current.ok); if (!current.ok) throw new Error("mapping fixture");
  const mapping = current.value;
  const account = { ...structuredClone(testAccount), id: "account" } as TradingAccount;
  const input = { version: 1 as const, source, mapping, confirmations, workflowContext: draft.workflowContext!, account, knownFingerprints: [] as readonly (readonly [string,string])[], now: SLICE10_NOW };
  const authority = { source, specification: mapping.specification!, confirmations, workflowContext: draft.workflowContext! };
  return { source, draft, mapping, confirmations, account, input, authority };
}

export async function slice10RepositoryFixture(modify?: (draft: ImportMappingDraft) => void, text?: string) {
  const f = slice10Fixture(text,modify);
  const { importHarness } = await import("./import-firestore.ts");
  const { shardRetainedImportSource } = await import("../../lib/trading/import/retained-source.ts");
  const h = importHarness(); const uid = "owner"; h.seed(uid,"account");
  const started = await h.sessions.beginImportSession(uid,{ accountId: "account", requestId: "00000000-0000-4000-8000-000000000001" }); assert.ok(started.ok); if (!started.ok) throw new Error("session");
  const request = { accountId: "account", sessionId: started.value.sessionId };
  const bundle = shardRetainedImportSource(f.source); assert.ok(bundle.ok); if (!bundle.ok) throw new Error("source bundle");
  const accepted = await h.sessions.acceptImportSessionSource(uid,request,bundle.value); assert.ok(accepted.ok); if (!accepted.ok) throw new Error("accept");
  const path = `users/${uid}/importSessions/${request.sessionId}`;
  h.put(`${path}/state/draft`,{ ...h.store.get(`${path}/state/draft`)!, draft: f.draft, confirmations: f.confirmations });
  const buildRequest = { version: 1, ...request, expectedRevision: 1 };
  return { ...f, h, uid, path, request, buildRequest };
}
export async function slice10PublishedFixture(modify?: (draft: ImportMappingDraft) => void, text?: string) {
  const f = await slice10RepositoryFixture(modify,text); const built = await f.h.sessions.buildImportSessionPreview(f.uid,f.buildRequest);
  assert.ok(built.ok,JSON.stringify(built)); if (!built.ok) throw new Error("publish");
  return { ...f, view: built.value, readRequest: { version: 1, ...f.request, previewDigest: built.value.previewDigest } };
}

export function slice10TradesText(count:number,open=false){const rows=Array.from({length:count},(_,i)=>[`${new Date(Date.UTC(2026,0,2,0,i*2)).toISOString().slice(0,19).replace("T"," ")}+00:00,S${i},Buy,2,100,USD,1,1.5,0.5,3`,`${new Date(Date.UTC(2026,0,2,0,i*2+1)).toISOString().slice(0,19).replace("T"," ")}+00:00,S${i},Sell,2,110,USD,1,1.5,0.5,3`]).flat();if(open)rows.push("2026-01-03 00:00:00+00:00,OPEN,Buy,2,100,USD,1,1.5,0.5,3");return "Timestamp,Symbol,Action,Quantity,Price,Currency,Commission,Execution fee,Other fee,Total\n"+rows.join("\n");}
export function slice10PriceDenominationText(value:string){return `Timestamp,Symbol,Action,Quantity,Price,Currency,Commission,Execution fee,Other fee,Total,Price denomination\n2026-01-02 03:04:05-07:00,AAPL,Buy,2,100,USD,1,1.5,0.5,3,${value}\n2026-01-02 04:04:05-07:00,AAPL,Sell,2,110,USD,1,1.5,0.5,3,${value}`;}
export function slice10MappedPriceDenomination(d:ImportMappingDraft){d.entries=[...d.entries,{target:"price.denomination",input:{kind:"column",ordinal:10,header:"Price denomination"},transforms:[],optional:false}];}
export function slice10TotalOnly(d:ImportMappingDraft){d.entries=d.entries.filter(e=>!["financial.commission","financial.executionFee","financial.otherFee"].includes(e.target));d.financialSemantics=d.financialSemantics.filter(e=>e.target==="financial.totalExecutionCost");const total=d.financialSemantics[0]!;if(total.target==="financial.totalExecutionCost")total.executionCostTotal.includesComponentTargets=[];d.ignoredColumns=[6,7,8];}
