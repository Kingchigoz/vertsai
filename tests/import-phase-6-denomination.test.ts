import assert from "node:assert/strict";
import {test} from "node:test";
import {phase6Fixture} from "./helpers/import-phase-6.ts";
import {buildGenericImportEvidence, validateGenericImportEvidence} from "../lib/trading/import/generic-provenance.ts";
import {mappingSpecificationDigest, isMappingSpecificationRuntimeValid} from "../lib/trading/import/mapping-spec.ts";
import {evaluateGenericImport} from "../lib/trading/import/generic-evaluation.ts";
import {evaluateImportMappingDraft} from "../lib/trading/import/mapping-workflow.ts";
import {ok,phase5Fixture} from "./helpers/import-phase-5.ts";
test("F6-02.01 commission denomination is a current confirmed exact raw relation, while component never invents total",()=>{
 const f=phase6Fixture("ibkr-commission");const built=buildGenericImportEvidence(f.authority);assert.ok(built.ok,JSON.stringify(built));if(!built.ok)return;
 const nodes=built.value.provenance.filter(p=>p.target==="financial.commission.denomination");assert.equal(nodes.length,2);assert.deepEqual(nodes.map(p=>p.sourceLexemes),[["USD"],["USD"]]);assert.deepEqual(nodes.map(p=>p.location.columns),[[7],[7]]);assert.ok(nodes.every(p=>p.confirmationRefs.includes("draft:commission-denomination")));
 assert.ok(validateGenericImportEvidence({...f.authority,evidence:built.value}).ok);
 const evaluated=evaluateGenericImport(f.input,2);assert.equal(evaluated.importEligibility,"confirmable",JSON.stringify(evaluated));const input=evaluated.candidateWork[0]!.input;assert.ok("financial" in input);const financial=input.financial;assert.ok(financial);assert.equal(financial.totalCost.state,"unavailable");assert.equal(financial.effectiveNet.state,"unavailable");
 const forged=structuredClone(built.value);forged.provenance.find(p=>p.target==="financial.commission.denomination")!.sourceLexemes=["CAD"];assert.equal(validateGenericImportEvidence({...f.authority,evidence:forged}).ok,false);
});
test("F6-02.02 denomination refuses invalid/empty/conflicting currency before advisory partial malformed or unavailable commission",()=>{
 for(const currency of ["CAD","","XXX","US","USD CAD"]){for(const raw of ["-0.5","bad",""]){const f=phase6Fixture("ibkr-commission",d=>{d.financialSemantics=d.financialSemantics.map(s=>({...s,authority:"advisory",completeness:"partial"}));},`Symbol,Buy/Sell,Quantity,Price,Date/Time,CurrencyPrimary,Commission,CommissionCurrency\nSYNZ,BUY,10,20,2026-09-18 09:30:00,USD,${raw},${currency}\n`);const built=buildGenericImportEvidence(f.authority);assert.equal(built.ok,false,currency+raw);if(!built.ok)assert.ok(built.diagnostics.some(d=>d.code==="denomination-conflict"));}}
});
test("F6-02.03 binding changes semantic digest and invalidates old confirmations; old specification omission remains literal",()=>{
 const f=phase6Fixture("ibkr-commission"),changed=structuredClone(f.draft);changed.moneyDenominations=[];const result=ok(evaluateImportMappingDraft({version:1,source:f.source,draft:changed,confirmations:f.confirmations}));assert.notEqual(result.mappingDigest,f.mapping.mappingDigest);assert.notEqual(result.readiness,"executable-mapping");
 const old=phase5Fixture();assert.equal(Object.hasOwn(old.mapping.specification!,"moneyDenominations"),false);assert.equal(isMappingSpecificationRuntimeValid({...old.mapping.specification,moneyDenominations:[{target:"financial.commission",column:{ordinal:0,header:"Date/Time"}}]}),false);assert.equal(mappingSpecificationDigest(old.mapping.specification!),old.mapping.mappingDigest);
});

test("F6-02.04 positive, negative and exact zero commission preserve raw sign and independently checked normalized ISO denomination",()=>{
 for(const [raw,sign,transform]of [["-0.50","cost-negative",true],["0.50","cost-positive",false],["0.00","cost-positive",false]]as const){const f=phase6Fixture("ibkr-commission",draft=>{draft.feeSemantics={...draft.feeSemantics!,sign};draft.entries=draft.entries.map(entry=>entry.target==="financial.commission"?{...entry,transforms:entry.transforms.filter(value=>transform||value.kind!=="negate-decimal")}:entry);},`Symbol,Buy/Sell,Quantity,Price,Date/Time,CurrencyPrimary,Commission,CommissionCurrency\nSYNZ,BUY,10,20,2026-09-18 09:30:00,USD,${raw}, usd \nSYNZ,SELL,-10,20.5,2026-09-18 09:31:00,USD,${raw},USD\n`);const evidence=ok(buildGenericImportEvidence(f.authority));const values=evidence.provenance.filter(node=>node.target==="financial.commission");assert.ok(values.every(node=>node.sourceLexemes[0]===raw));assert.equal(evaluateGenericImport(f.input,2).importEligibility,"confirmable");assert.ok(validateGenericImportEvidence({...f.authority,evidence}).ok);}
});
