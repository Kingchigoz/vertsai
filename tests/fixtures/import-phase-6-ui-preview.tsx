"use client";
import {useEffect,useState,useRef} from "react";
import {Button} from "@/components/ui/Button";
import {ImportUiController} from "@/lib/trading/import/import-ui-state";
import type {ImportClientPort} from "@/components/app/import/import-client-port";
import type {Phase6BrowserModels} from "../helpers/import-phase-6";
import {ImportProviderPresets} from "@/components/app/import/ImportProviderPresets";
import {ImportEnrichment} from "@/components/app/import/ImportEnrichment";
import {ImportContextEditor} from "@/components/app/import/ImportContextEditor";
import {ImportConfirmationReview} from "@/components/app/import/ImportConfirmationReview";
import {ImportPreview} from "@/components/app/import/ImportPreview";
import {TradeEnrichmentHistory} from "@/components/app/TradeEnrichmentHistory";
import {TradeFinancialEvidence} from "@/components/app/TradeFinancialEvidence";
import type {EnrichmentPreviewView} from "@/lib/trading/import/enrichment-contract";
export type Phase6PreviewModels=Phase6BrowserModels;
const scenarios=["Provider suggestions","Current blank meanings","IBKR unknown costs","Desktop enrichment","Reversal enrichment","Conflict blocked","Receipt recovery","Historical unavailable","Component-only enrichment","Allocation after combined"] as const;
type Scenario=typeof scenarios[number];
export function Phase6PreviewSurface({models,scenario}:{models:Phase6BrowserModels;scenario:Scenario}){
 const [operations,setOperations]=useState<string[]>([]);
 const [controller]=useState(()=>{
  const group=scenario==="Component-only enrichment"?models.correction!.component:scenario==="Allocation after combined"?models.correction!.laterAllocation:scenario==="Desktop enrichment"?models.desktop:models.reversal;
  let current=scenario==="Provider suggestions"?models.suggested:scenario==="Current blank meanings"?models.blank:scenario==="IBKR unknown costs"?models.ibkr:scenario==="Conflict blocked"?models.conflict:group.state;
  let saved:EnrichmentPreviewView|null=null,committed=scenario==="Receipt recovery";
  const success=<T,>(value:T)=>({ok:true as const,value:structuredClone(value)});
  const record=(name:string,request:unknown)=>setOperations(values=>[...values,`${name}: ${JSON.stringify(request)}`]);
  const denied=async()=>{throw new Error("Operation is outside the isolated fixture scenario");};
  const port:ImportClientPort={begin:denied,upload:denied,remove:denied,edit:denied,recoverPreview:async()=>{if(!models.ibkr.previewRecovery)throw new Error("Missing actual recovery projection");return success(models.ibkr.previewRecovery);},buildPreview:denied,readPreview:async()=>{if(!models.ibkr.preview)throw new Error("Missing actual preview projection");return success(models.ibkr.preview);},previewPage:async()=>{if(!models.ibkr.previewPage)throw new Error("Missing actual preview page projection");return success(models.ibkr.previewPage);},returnToReview:denied,saveMapping:denied,readMapping:denied,removeMapping:denied,applyMapping:denied,approve:denied,handoff:denied,resume:denied,
   list:async request=>{record("read sessions",request);return success(current.sessions);},get:async(accountId,sessionId)=>{record("read session",{accountId,sessionId});if(!current.session)throw new Error("Missing real session model");return success(current.session);},
   review:async(accountId,sessionId)=>{record("read review",{accountId,sessionId});if(!current.review)throw new Error("Missing real review model");return success(current.review);},inspect:async request=>{record("read inspection",request);if(!current.inspection)throw new Error("Missing real inspection model");return success(current.inspection);},listMappings:async()=>success([]),
   providerPresets:async request=>{record("read preset suggestions",request);return success(current.providerPresets??[]);},applyProviderPreset:async request=>{record("explicit apply provider",request);current=models.blank;return success(models.blank.review!);},
   enrichmentUnits:async request=>{record("read enrichment units",request);return success(scenario==="Conflict blocked"?models.conflict.enrichmentUnits!:committed?group.pageAfter:group.page);},
   enrichmentPreview:async request=>{record("build bounded enrichment preview",request);if(scenario==="Allocation after combined"&&!request.allocationRule)return {ok:false,code:"enrichment-no-change"};saved=request.allocationRule?group.preview:group.combined;return success(saved);},
   readEnrichmentPreview:async request=>{record("read enrichment preview",request);return saved?success(saved):{ok:false,code:"enrichment-no-change"};},
   applyEnrichment:async request=>{record("explicit apply enrichment",request);if(!saved||request.previewDigest!==saved.previewDigest||!request.acknowledgeFinancialChange||saved.allocationRule&&JSON.stringify(request.allocationAcknowledgment)!==JSON.stringify(saved.allocationAcknowledgment))throw new Error("Fixture authority does not match the actual derived preview");committed=true;return success(group.receipt);},
   enrichmentReceipt:async request=>{record("read immutable receipt",request);return committed&&request.receiptId===group.receipt.receiptId?success(group.receipt):{ok:false,code:"enrichment-proof-invalid"};},
  };
  return new ImportUiController(port,[{id:"account",name:"Test",currency:"USD",firm:null,markets:["stocks"],status:"active"}],{mode:"generic",accountId:"account",sessionId:scenario==="Receipt recovery"?"":current.sessionId,...(scenario==="Receipt recovery"?{enrichmentReceiptId:group.receipt.receiptId}:{})});
 });
 const [state,setState]=useState(controller.getSnapshot());
 const initializationStarted=useRef(false);
 useEffect(()=>{const unsubscribe=controller.subscribe(()=>setState(controller.getSnapshot()));if(!initializationStarted.current){initializationStarted.current=true;void(async()=>{await controller.initialize();if(["Desktop enrichment","Reversal enrichment","Conflict blocked","Component-only enrichment","Allocation after combined"].includes(scenario)){await controller.compareEnrichment();if(scenario!=="Conflict blocked"&&scenario!=="Allocation after combined")await controller.previewEnrichment((scenario==="Component-only enrichment"?models.correction!.component:scenario==="Desktop enrichment"?models.desktop:models.reversal).page.units[0]!.unitId);}})();}return unsubscribe;},[controller,models,scenario]);
 const group=scenario==="Component-only enrichment"?models.correction!.component:scenario==="Allocation after combined"?models.correction!.laterAllocation:scenario==="Desktop enrichment"?models.desktop:models.reversal;
 return <div className="space-y-6">
  {state.error&&<p role="alert" className="text-small">{state.error}</p>}{state.busy&&<p role="status" className="text-small text-muted">{state.busy}</p>}
  {(scenario==="Provider suggestions"||scenario==="Current blank meanings")&&<><ImportProviderPresets controller={controller} state={state} disabled={!!state.busy}/>{state.review&&<><ImportContextEditor controller={controller} draft={state.review.report.state.draft} disabled={!!state.busy}/><ImportConfirmationReview controller={controller} state={state} disabled={!!state.busy}/></>}</>}
  {scenario==="IBKR unknown costs"&&state.preview&&<ImportPreview controller={controller} state={state} disabled/>}
  {["Desktop enrichment","Reversal enrichment","Conflict blocked","Receipt recovery","Component-only enrichment","Allocation after combined"].includes(scenario)&&<><div className="flex flex-wrap gap-3"><Button type="button" disabled={!!state.busy} onClick={()=>void controller.refresh()}>Refresh and reset acknowledgments</Button><Button type="button" disabled={!!state.busy} onClick={()=>void controller.recoverEnrichmentReceipt(group.receipt.receiptId)}>Read committed fixture receipt</Button></div><ImportEnrichment controller={controller} state={state} disabled={!!state.busy}/>{state.enrichmentReceipt&&group.after.financial&&<><TradeFinancialEvidence trade={{...group.after,financial:group.after.financial}} group={group.historicalGroup} groupUnavailable={!group.historicalGroup&&!!group.after.financial.originalGroupRef}/><TradeEnrichmentHistory trade={group.after} history={group.history}/></>}</>}
  {scenario==="Historical unavailable"&&<TradeEnrichmentHistory trade={models.reversal.after} history={models.reversal.unavailable}/>}
  <details><summary className="cursor-pointer text-small text-muted">Isolated local operations ({operations.length})</summary><pre className="mt-3 max-w-full overflow-auto whitespace-pre-wrap break-all text-xs">{operations.join("\n")||"None"}</pre></details>
 </div>;
}
export default function Phase6UiPreview({models}:{models:Phase6BrowserModels}){
 const [scenario,setScenario]=useState<Scenario>("Provider suggestions");
 return <main className="mx-auto min-w-0 max-w-4xl space-y-6 px-5 py-8 sm:px-8"><header><p className="text-small text-muted">Vertsai · isolated synthetic importer fixture</p><h1 className="mt-2 text-display font-medium">Review financial enrichment</h1><p className="mt-3 max-w-prose text-small text-muted">These local scenarios derive from actual retained-source import jobs and enrichment transactions. No live account, credentials or production writes.</p></header><label className="block text-small font-medium">Fixture scenario<select className="mt-2 block w-full rounded-lg border border-line bg-surface px-3 py-3 text-body" value={scenario} onChange={event=>setScenario(event.target.value as Scenario)}>{scenarios.map(value=><option key={value}>{value}</option>)}</select></label><Phase6PreviewSurface key={scenario} scenario={scenario} models={models}/></main>;
}
