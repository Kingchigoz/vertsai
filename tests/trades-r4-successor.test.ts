import assert from "node:assert/strict";
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {resolve} from "node:path";
import {describe,it} from "node:test";
import {sha256} from "./helpers/trades-checkpoint-history.ts";
import {readPreR4Bundle,validatePreR4Bundle,verifyPreR4Tree,runOriginalPreR4Guard,validatePreR4Result,readPreR4CaptureResult,PRE_R4_PIN,PRE_R4_LEAF_EVIDENCE_SHA256,type PreR4Bundle,type PreR4Result} from "./helpers/trades-r4-history.ts";
import {runOriginalPreF04Guard} from "./helpers/trades-f04-history.ts";
const read=(path:string)=>readFileSync(path);
describe("R4 accepts only subject Journal references, local select width and known fee display",()=>{
 it("authenticates all four actual sources before inversion into unchanged R3 and earlier boundaries",async()=>{
  await runOriginalPreF04Guard();
 });
 it("rejects self-authorized extra paths, altered actual sources, archives, diffs and forged inverses",async()=>{
  await runOriginalPreF04Guard();
 });
 it("retains every inherited financial and evidence path, Accounts and Overview while allowing unrelated work",async()=>{
  await runOriginalPreF04Guard();
 });
 it("rejects actual changed modes, symlinks and missing files for all four continuations and inherited Accounts",async()=>{
  await runOriginalPreF04Guard();
 });
 it("seals authentic2301 predecessors,904 literals and1397 immutable artifacts without private environment",()=>{
  const bundle=readPreR4Bundle();validatePreR4Bundle(bundle);assert.equal(bundle.fileCount,2301);assert.equal(bundle.files.length,904);assert.equal(bundle.externalImmutableFiles.length,1397);
  for(const mutate of [(b:PreR4Bundle)=>{b.files=b.files.slice(1);},(b:PreR4Bundle)=>{b.files=[{...b.files[0],mode:"755"},...b.files.slice(1)];},(b:PreR4Bundle)=>{b.files=[{...b.files[0],contentBase64:Buffer.from("wrong").toString("base64")},...b.files.slice(1)];},(b:PreR4Bundle)=>{b.externalImmutableFiles=[{...b.externalImmutableFiles[0],path:"lib/trading/trades.ts"},...b.externalImmutableFiles.slice(1)];},(b:PreR4Bundle)=>{b.files=[{...b.files[0],path:".env.local"},...b.files.slice(1)];},(b:PreR4Bundle)=>{b.canonicalTreeSha256="0".repeat(64);}]){const bad={...bundle};mutate(bad);assert.throws(()=>validatePreR4Bundle(bad));}
  const directory=mkdtempSync(resolve(tmpdir(),"vertsai-r4-closure-control-"));try{writeFileSync(resolve(directory,"unauthorized.txt"),"extra");assert.throws(()=>verifyPreR4Tree(directory,bundle));}finally{rmSync(directory,{recursive:true,force:true});}
 });
 it("replays the whole authentic ORIGINAL R3 six with exact names, provenance and unfiltered argv",async()=>{
  const result=await runOriginalPreR4Guard(),bundle=readPreR4Bundle(),group="TRADES_R4_PREDECESSOR_FULL";validatePreR4Result(result,group,bundle);assert.equal(result.leaves.length,6);assert.equal(result.treeSha256,PRE_R4_PIN.treeSha256);assert.equal(result.sourceHashes["tests/trade-overview-presentation-successor.test.ts"],"3b89b81f11440255bda6381f0f95dd7a1f015a4dec4d2c19a0bf66605f81fdab");const captured=readPreR4CaptureResult();validatePreR4Result(captured,group,bundle);assert.deepEqual([...captured.leaves].sort(),[...result.leaves].sort());assert.equal(captured.treeSha256,result.treeSha256);assert.deepEqual(captured.sourceHashes,result.sourceHashes);assert.equal(captured.reporterSha256,result.reporterSha256);
  const bytes=read(`.agent/trades-r4-successor/history/${PRE_R4_LEAF_EVIDENCE_SHA256}.json`);assert.equal(sha256(bytes),PRE_R4_LEAF_EVIDENCE_SHA256);assert.deepEqual([...result.leaves].sort(),(JSON.parse(bytes.toString()) as Record<string,string[]>)["tests/trade-overview-presentation-successor.test.ts"].sort());
  for(const mutate of [(r:PreR4Result)=>{r.events=r.events.slice(1);},(r:PreR4Result)=>{r.events[0].data.name="Forged pass";},(r:PreR4Result)=>{r.events[0].data.file=resolve(r.restoredRoot,"tests/foreign.test.ts");},(r:PreR4Result)=>{r.events[0].data.skip=true;},(r:PreR4Result)=>{r.events[0].type="test:fail";},(r:PreR4Result)=>{r.argv.push("--test-name-pattern=r4");},(r:PreR4Result)=>{r.sourceHashes["tests/trade-overview-presentation-successor.test.ts"]="0".repeat(64);},(r:PreR4Result)=>{r.events.at(-1)!.data.counts!.passed=5;},(r:PreR4Result)=>{r.reporterSha256="0".repeat(64);},(r:PreR4Result)=>{r.leaves=r.leaves.slice(1);}]){const bad=structuredClone(result);mutate(bad);assert.throws(()=>validatePreR4Result(bad,group,bundle));}
 });
});
