import assert from "node:assert/strict";
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {resolve} from "node:path";
import {describe,it} from "node:test";
import {sha256} from "./helpers/trades-checkpoint-history.ts";
import {readPreF04Bundle,validatePreF04Bundle,verifyPreF04Tree,runOriginalPreF04Guard,validatePreF04Result,readPreF04CaptureResult,PRE_F04_PIN,PRE_F04_LEAF_EVIDENCE_SHA256,PRE_F04_CHECKPOINT_LEAF_EVIDENCE_SHA256,type PreF04Bundle,type PreF04Result} from "./helpers/trades-f04-history.ts";
import {runOriginalPreF08Guard} from "./helpers/trades-f08-history.ts";
const read=(path:string)=>readFileSync(path);
describe("F04 accepts only approved manual display symbols and preserves financial/import evidence",()=>{
 it("authenticates all six actual sources before inversion into unchanged R4 and earlier boundaries",async()=>{
  await runOriginalPreF08Guard();
 });
 it("rejects self-authorized extra paths, altered actual sources, archives, diffs and forged inverses",async()=>{
  await runOriginalPreF08Guard();
 });
 it("retains every inherited financial and evidence path while allowing unrelated work",async()=>{
  await runOriginalPreF08Guard();
 });
 it("rejects actual changed modes, symlinks and missing files for every continuation, added source and inherited Accounts",async()=>{
  await runOriginalPreF08Guard();
 });
 it("seals authentic2422 predecessors,912 literals and1510 immutable artifacts without private environment",()=>{
  const bundle=readPreF04Bundle();validatePreF04Bundle(bundle);assert.equal(bundle.fileCount,2422);assert.equal(bundle.files.length,912);assert.equal(bundle.externalImmutableFiles.length,1510);
  for(const mutate of [(b:PreF04Bundle)=>{b.files=b.files.slice(1);},(b:PreF04Bundle)=>{b.files=[{...b.files[0],mode:"755"},...b.files.slice(1)];},(b:PreF04Bundle)=>{b.files=[{...b.files[0],contentBase64:Buffer.from("wrong").toString("base64")},...b.files.slice(1)];},(b:PreF04Bundle)=>{b.externalImmutableFiles=[{...b.externalImmutableFiles[0],path:"lib/trading/trades.ts"},...b.externalImmutableFiles.slice(1)];},(b:PreF04Bundle)=>{b.files=[{...b.files[0],path:".env.local"},...b.files.slice(1)];},(b:PreF04Bundle)=>{b.canonicalTreeSha256="0".repeat(64);}]){const bad={...bundle};mutate(bad);assert.throws(()=>validatePreF04Bundle(bad));}
  const directory=mkdtempSync(resolve(tmpdir(),"vertsai-f04-closure-control-"));try{writeFileSync(resolve(directory,"unauthorized.txt"),"extra");assert.throws(()=>verifyPreF04Tree(directory,bundle));}finally{rmSync(directory,{recursive:true,force:true});}
 });
 it("replays the whole authentic ORIGINAL R4 six with exact names, provenance and unfiltered argv",async()=>{
  const result=await runOriginalPreF04Guard(),bundle=readPreF04Bundle(),group="TRADES_F04_PREDECESSOR_FULL";validatePreF04Result(result,group,bundle);assert.equal(result.leaves.length,6);assert.equal(result.treeSha256,PRE_F04_PIN.treeSha256);assert.equal(result.sourceHashes["tests/trades-r4-successor.test.ts"],"e60186b03bee637c4d5cbf369ad69359f0db4bef05ae964e5991ebcf456438db");const captured=readPreF04CaptureResult();validatePreF04Result(captured,group,bundle);assert.deepEqual([...captured.leaves].sort(),[...result.leaves].sort());assert.equal(captured.treeSha256,result.treeSha256);assert.deepEqual(captured.sourceHashes,result.sourceHashes);assert.equal(captured.reporterSha256,result.reporterSha256);
  const bytes=read(`.agent/trades-f04-successor/history/${PRE_F04_LEAF_EVIDENCE_SHA256}.json`);assert.equal(sha256(bytes),PRE_F04_LEAF_EVIDENCE_SHA256);assert.deepEqual([...result.leaves].sort(),(JSON.parse(bytes.toString()) as Record<string,string[]>)["tests/trades-r4-successor.test.ts"].sort());
  for(const mutate of [(r:PreF04Result)=>{r.events=r.events.slice(1);},(r:PreF04Result)=>{r.events[0].data.name="Forged pass";},(r:PreF04Result)=>{r.events[0].data.file=resolve(r.restoredRoot,"tests/foreign.test.ts");},(r:PreF04Result)=>{r.events[0].data.skip=true;},(r:PreF04Result)=>{r.events[0].type="test:fail";},(r:PreF04Result)=>{r.argv.push("--test-name-pattern=f04");},(r:PreF04Result)=>{r.sourceHashes["tests/trades-r4-successor.test.ts"]="0".repeat(64);},(r:PreF04Result)=>{r.events.at(-1)!.data.counts!.passed=5;},(r:PreF04Result)=>{r.reporterSha256="0".repeat(64);},(r:PreF04Result)=>{r.leaves=r.leaves.slice(1);}]){const bad=structuredClone(result);mutate(bad);assert.throws(()=>validatePreF04Result(bad,group,bundle));}
 });
 it("replays the whole authentic ORIGINAL checkpoint six with exact names, provenance and unfiltered argv",async()=>{
  const result=await runOriginalPreF04Guard("TRADES_F04_CHECKPOINT_PREDECESSOR_FULL"),bundle=readPreF04Bundle(),group="TRADES_F04_CHECKPOINT_PREDECESSOR_FULL";validatePreF04Result(result,group,bundle);assert.equal(result.leaves.length,6);assert.equal(result.treeSha256,PRE_F04_PIN.treeSha256);assert.equal(result.sourceHashes["tests/trades-checkpoint-successor.test.ts"],"70505001609060dc22bd38153fdc2eddd4b470d3b4e48bf94ffe8f1c30fdf326");const captured=readPreF04CaptureResult(group);validatePreF04Result(captured,group,bundle);assert.deepEqual([...captured.leaves].sort(),[...result.leaves].sort());assert.equal(captured.treeSha256,result.treeSha256);assert.deepEqual(captured.sourceHashes,result.sourceHashes);assert.equal(captured.reporterSha256,result.reporterSha256);
  const bytes=read(`.agent/trades-f04-successor/history/${PRE_F04_CHECKPOINT_LEAF_EVIDENCE_SHA256}.json`);assert.equal(sha256(bytes),PRE_F04_CHECKPOINT_LEAF_EVIDENCE_SHA256);assert.deepEqual([...result.leaves].sort(),(JSON.parse(bytes.toString()) as Record<string,string[]>)["tests/trades-checkpoint-successor.test.ts"].sort());
  assert.throws(()=>validatePreF04Result(result,"TRADES_F04_PREDECESSOR_FULL",bundle));assert.throws(()=>validatePreF04Result(readPreF04CaptureResult(),group,bundle));const wrongGroup=structuredClone(result);wrongGroup.group="TRADES_F04_PREDECESSOR_FULL";assert.throws(()=>validatePreF04Result(wrongGroup,wrongGroup.group,bundle));const foreignFile=structuredClone(result);foreignFile.sourceHashes={...readPreF04CaptureResult().sourceHashes};assert.throws(()=>validatePreF04Result(foreignFile,group,bundle));
  for(const mutate of [(r:PreF04Result)=>{r.events=r.events.slice(1);},(r:PreF04Result)=>{r.events[0].data.name="Forged pass";},(r:PreF04Result)=>{r.events[0].data.file=resolve(r.restoredRoot,"tests/foreign.test.ts");},(r:PreF04Result)=>{r.events[0].data.skip=true;},(r:PreF04Result)=>{r.events[0].type="test:fail";},(r:PreF04Result)=>{r.argv.push("--test-name-pattern=f04");},(r:PreF04Result)=>{r.sourceHashes["tests/trades-checkpoint-successor.test.ts"]="0".repeat(64);},(r:PreF04Result)=>{r.events.at(-1)!.data.counts!.passed=5;},(r:PreF04Result)=>{r.reporterSha256="0".repeat(64);},(r:PreF04Result)=>{r.leaves=r.leaves.slice(1);}]){const bad=structuredClone(result);mutate(bad);assert.throws(()=>validatePreF04Result(bad,group,bundle));}
 });
});
