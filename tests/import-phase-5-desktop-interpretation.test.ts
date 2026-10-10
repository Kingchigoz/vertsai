import assert from "node:assert/strict";
import {test} from "node:test";
import {applyMappingTransforms,readMappedMoneyTag,isMappingEntryRuntimeValid,resolveMappedTimestamp,mappingSpecificationDigest,type SafeTransform} from "../lib/trading/import/mapping-spec.ts";
import {slice10Fixture} from "./helpers/import-phase-3-slice-10.ts";
import {buildGenericImportEvidence,validateGenericImportEvidence} from "../lib/trading/import/generic-provenance.ts";
import {validateProvenance} from "../lib/trading/import/provenance.ts";
const money:SafeTransform={kind:"canonical-money",currency:"USD",decimalSeparator:".",groupingSeparator:","};
test("P5-A2.01 declared12h widths preserve exact24h and real-calendar boundaries",()=>{
 const s=structuredClone(slice10Fixture().authority.specification);s.time={format:"yyyy-MM-dd hh:mm:ss a",formatConfirmationRef:"format",timezone:{kind:"confirmed",value:"UTC",confirmationRef:"timezone"},dstFold:"require-per-value"};
 for(const [value,hour] of [["9",9],["09",9],["12",0]] as const)assert.equal(resolveMappedTimestamp(`2026-09-18 ${value}:31:00 AM`,s)?.instant,`2026-09-18T${String(hour).padStart(2,"0")}:31:00Z`);
 assert.equal(resolveMappedTimestamp("2026-09-18 12:31:00 PM",s)?.instant,"2026-09-18T12:31:00Z");
 for(const value of ["0:31:00 AM","00:31:00 AM","13:31:00 AM","009:31:00 AM","9:1:00 AM","9:31:0 AM","9:61:00 AM","9:31:61 AM","9:31:00","9:31 AM","9:31:00 AM extra"])assert.equal(resolveMappedTimestamp(`2026-09-18 ${value}`,s),null,value);
 assert.equal(resolveMappedTimestamp("2026-02-30 9:31:00 AM",s),null);s.time.format="yyyy-MM-dd HH:mm:ss";assert.equal(resolveMappedTimestamp("2026-09-18 9:31:00",s),null);
});
test("P5-A2.02 closed money grammar preserves sign and explicit operation order",()=>{
 assert.equal(applyMappingTransforms("120.00 USD",[money]),"120");assert.equal(applyMappingTransforms("-5.50 USD",[money]),"-5.5");assert.equal(applyMappingTransforms("0 USD",[money]),"0");assert.equal(applyMappingTransforms("1,100.00 USD",[money]),"1100");
 assert.equal(applyMappingTransforms("1.100,50 USD",[{...money,decimalSeparator:",",groupingSeparator:"."}]),"1100.5");
 for(const raw of ["120 CAD","120 XXX","120","USD 120","120 USD CAD","$120 USD","(120) USD","1e3 USD","12,00 USD","120USD","120 USD extra"," 120 USD "])assert.equal(applyMappingTransforms(raw,[money]),null,raw);
 assert.equal(applyMappingTransforms(" 120 usd ",[{kind:"trim"},{kind:"uppercase"},money]),"120");assert.equal(applyMappingTransforms("-5.50 USD",[money,{kind:"negate-decimal"}]),"5.5");assert.equal(applyMappingTransforms("-5.50 USD",[money,{kind:"absolute-decimal"}]),"5.5");assert.equal(applyMappingTransforms("120 USD",[money,money]),null);assert.equal(applyMappingTransforms("120 USD",[{kind:"canonical-decimal",decimalSeparator:".",groupingSeparator:null},money]),null);
 assert.equal(applyMappingTransforms("12.00",[{kind:"canonical-decimal",decimalSeparator:".",groupingSeparator:null}]),"12.00");
});
test("P5-A2.03 raw tag evidence precedes numeric interpretation and rejects hidden tags",()=>{
 for(const raw of ["", "0","-1,100.50"])assert.deepEqual(readMappedMoneyTag(raw),{kind:"absent"});
 assert.deepEqual(readMappedMoneyTag("bad CAD"),{kind:"explicit",currency:"CAD"});assert.deepEqual(readMappedMoneyTag("120 usd"),{kind:"explicit",currency:"USD"});
 for(const raw of ["120 FOO","120 USD CAD","$120","USD 120","120 USD extra","x".repeat(513)])assert.deepEqual(readMappedMoneyTag(raw),{kind:"malformed"},raw);
});
test("P5-A2.04 transform validates exact shape, scalar/decimal budgets and monetary target restrictions",()=>{
 for(const target of ["price","instrument.strike","instrument.tickValue","financial.reportedNetPnl"] as const)assert.ok(isMappingEntryRuntimeValid({target,input:{kind:"constant",value:"0 USD",confirmationRef:"c"},transforms:[money],optional:false}));
 for(const target of ["quantity","timestamp","instrument.symbol","currency","instrument.multiplier"] as const)assert.equal(isMappingEntryRuntimeValid({target,input:{kind:"column",ordinal:0,header:"x"},transforms:[money],optional:false}),false);
 assert.equal(applyMappingTransforms("1 USD",[{...money,extra:true} as SafeTransform]),null);assert.equal(applyMappingTransforms("1 USD",[{...money,currency:"usd"}]),null);assert.equal(applyMappingTransforms("1 USD",[{...money,groupingSeparator:"."}]),null);
 assert.equal(applyMappingTransforms(`${"1".repeat(128)} USD`,[money]),"1".repeat(128));assert.equal(applyMappingTransforms(`${"1".repeat(129)} USD`,[money]),null);assert.equal(applyMappingTransforms("x".repeat(513),[money]),null);
 let calls=0;const getter=Object.defineProperty({...money},"currency",{enumerable:true,get(){calls++;return "USD";}});assert.equal(applyMappingTransforms("1 USD",[getter]),null);assert.equal(calls,0);
});
function taggedFixture(raw="3 USD") {return slice10Fixture(undefined,d=>{d.financialSemantics=d.financialSemantics.map(f=>f.target === "financial.totalExecutionCost" ? {...f,basis:"user-confirmed"} : f);d.entries=d.entries.map(e=>e.target==="financial.totalExecutionCost"?{...e,input:{kind:"constant",value:raw,confirmationRef:"money:constant"},transforms:[money]}:e);});}
test("P5-A2.05 valid tagged evidence independently replays and raw sign/value tampering refuses",()=>{
 const f=taggedFixture(),built=buildGenericImportEvidence(f.authority);assert.ok(built.ok,JSON.stringify(built));if(!built.ok)return;assert.ok(validateGenericImportEvidence({...f.authority,evidence:built.value}).ok);
 const replay=(provenance:typeof built.value.provenance)=>validateProvenance({provenance,confirmations:f.confirmations,artifactDigests:new Set([f.source.artifactDigest]),schemaFingerprint:built.value.structuralSchemaFingerprint,mappingDigest:built.value.mappingDigest,mappingRevision:1,sourceColumnCount:f.source.headers.length,mappingSpecification:f.authority.specification,expectedPreset:null,confirmationRefsByTarget:new Map(provenance.map(p=>[p.target,new Set(p.confirmationRefs)]))});
 assert.equal(replay(built.value.provenance).length,0);
 for(const normalizedValue of [null,"0","3.0"]){const nodes=structuredClone(built.value.provenance);nodes.find(p=>p.target==="financial.totalExecutionCost")!.normalizedValue=normalizedValue;assert.ok(replay(nodes).some(i=>i.code==="provenance-invalid"));}
 const forged=structuredClone(built.value);forged.provenance.find(p=>p.target==="financial.totalExecutionCost")!.normalizedValue="0";assert.equal(validateGenericImportEvidence({...f.authority,evidence:forged}).ok,false);
});
test("P5-A2.06 denomination contradiction blocks even malformed/advisory/partial money",()=>{
 for(const raw of ["3 CAD","bad CAD","0 CAD"]){const f=taggedFixture(raw);const built=buildGenericImportEvidence(f.authority);assert.equal(built.ok,false);if(!built.ok)assert.ok(built.diagnostics.some(i=>i.code==="denomination-conflict"),JSON.stringify(built));}
 const f=taggedFixture();const changed=structuredClone(f.authority.specification);changed.entries=changed.entries.map(e=>e.target==="financial.totalExecutionCost"?{...e,transforms:[{...money,currency:"CAD"}]}:e);assert.notEqual(mappingSpecificationDigest(changed),mappingSpecificationDigest(f.authority.specification));assert.equal(buildGenericImportEvidence({...f.authority,specification:changed}).ok,false);
});
import {phase5Fixture} from "./helpers/import-phase-5.ts";
import {evaluateGenericImport} from "../lib/trading/import/generic-evaluation.ts";
import {mappedTimestampConnector} from "../lib/trading/import/mapping-spec.ts";
test("P5-A2.07 every monetary lexical target refuses contradictory tags before advisory/partial/null interpretation",()=>{
 for(const target of ["financial.commission","financial.executionFee","financial.otherFee","financial.reportedGrossPnl","financial.reportedNetPnl","financial.totalExecutionCost","price","instrument.strike","instrument.tickValue"] as const){
  const base=slice10Fixture(undefined,d=>{d.entries=d.entries.filter(e=>e.target!==target);d.entries=[...d.entries,{target,input:{kind:"constant",value:"bad CAD",confirmationRef:"bad-money"},transforms:[money],optional:true}];if(target.startsWith("financial."))d.financialSemantics=[...d.financialSemantics.filter(s=>s.target!==target),{target:target as "financial.commission",scope:"execution",basis:"source-reported",authority:"advisory",completeness:"partial",...(target==="financial.totalExecutionCost"?{executionCostTotal:{version:1 as const,includesComponentTargets:[]}}:{})}];});const built=buildGenericImportEvidence(base.authority);assert.equal(built.ok,false,target);if(!built.ok)assert.ok(built.diagnostics.some(d=>d.code==="denomination-conflict"),target+JSON.stringify(built));
 }
 const f=phase5Fixture(),later=f.bytes.toString("utf8").replace("-5.50 USD","bad CAD"),result=evaluateGenericImport(phase5Fixture("desktop",undefined,later).input,2);assert.equal(result.importEligibility,"blocked");assert.equal(result.normalizedPlan,null);assert.ok(result.diagnostics.some(d=>d.code==="denomination-conflict"));
});
test("P5-A3.01 declared T/one/two-space connectors remain exact across formats and timestamp widths",()=>{
 const s=structuredClone(slice10Fixture().authority.specification);s.time={...s.time,timezone:{kind:"confirmed",value:"UTC",confirmationRef:"timezone"}};
 for(const connector of ["T"," ","  "]as const){s.time.format="yyyy-MM-dd"+connector+"HH:mm:ss";assert.equal(mappedTimestampConnector(s.time.format),connector);assert.equal(resolveMappedTimestamp("2026-09-18"+connector+"09:31:00",s)?.instant,"2026-09-18T09:31:00Z");for(const wrong of ["\t","\u00a0","   ","\n","T "]){assert.equal(resolveMappedTimestamp("2026-09-18"+wrong+"09:31:00",s),null);}}
 for(const wrong of ["\t","\u00a0","   ","\n","T "])assert.equal(mappedTimestampConnector("yyyy-MM-dd"+wrong+"HH:mm:ss"),null);
 s.time={...s.time,format:"yyyy-MM-dd hh:mm:ss a",timezone:{kind:"confirmed",value:"America/New_York",confirmationRef:"timezone"},dstFold:"require-per-value"};assert.equal(resolveMappedTimestamp("2026-03-08 2:30:00 AM",s),null);assert.equal(resolveMappedTimestamp("2026-11-01 1:30:00 AM",s),null);
});
