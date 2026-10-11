import assert from "node:assert/strict";
import {mkdtempSync,rmSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {resolve} from "node:path";
import {describe,it} from "node:test";
import {readPreF08Bundle,validatePreF08Bundle,verifyPreF08Tree,runOriginalPreF08Guard,validatePreF08Result,readPreF08CaptureResult,type PreF08Bundle,type PreF08Result} from "./helpers/trades-f08-history.ts";
import {runOriginalCheckpointStorageGuard} from "./helpers/checkpoint-storage-successor.ts";
describe("F08 exact identity successor retains all accepted historical evidence",()=>{
 it("authenticates actual sources before exact projection into unchanged F04 and earlier contracts",async()=>{
  await runOriginalCheckpointStorageGuard();
 });
 it("rejects self-authorized scope, actual bytes, archives, diffs and forged inverses",async()=>{
  await runOriginalCheckpointStorageGuard();
 });
 it("preserves complete inherited financial protection and old artifacts without freezing unrelated work",async()=>{
  await runOriginalCheckpointStorageGuard();
 });
 it("rejects actual modes, symlinks and missing files before inherited projection",async()=>{
  await runOriginalCheckpointStorageGuard();
 });
 it("seals authentic complete2526-file source closure and refuses content, metadata, private paths or extras",()=>{const bundle=readPreF08Bundle();validatePreF08Bundle(bundle);assert.equal(bundle.files.length,919);assert.equal(bundle.externalImmutableFiles.length,1607);for(const mutate of [(b:PreF08Bundle)=>{b.files=b.files.slice(1);},(b:PreF08Bundle)=>{b.files=[{...b.files[0],mode:"755"},...b.files.slice(1)];},(b:PreF08Bundle)=>{b.files=[{...b.files[0],contentBase64:Buffer.from("wrong").toString("base64")},...b.files.slice(1)];},(b:PreF08Bundle)=>{b.files=[{...b.files[0],path:".env.local"},...b.files.slice(1)];},(b:PreF08Bundle)=>{b.externalImmutableFiles=b.externalImmutableFiles.slice(1);},(b:PreF08Bundle)=>{b.canonicalTreeSha256="0".repeat(64);}]){const bad=structuredClone(bundle);mutate(bad);assert.throws(()=>validatePreF08Bundle(bad));}const directory=mkdtempSync(resolve(tmpdir(),"vertsai-f08-closure-control-"));try{writeFileSync(resolve(directory,"extra.txt"),"extra");assert.throws(()=>verifyPreF08Tree(directory,bundle));}finally{rmSync(directory,{recursive:true,force:true});}});
 it("replays whole authentic original F04 seven and symbols thirteen with provenance and no filtering",async()=>{const result=await runOriginalPreF08Guard(),bundle=readPreF08Bundle(),captured=readPreF08CaptureResult();validatePreF08Result(result,bundle);assert.equal(result.leaves.length,20);assert.deepEqual(result.sourceHashes,captured.sourceHashes);assert.deepEqual([...result.leaves].sort(),[...captured.leaves].sort());assert.equal(result.reporterSha256,captured.reporterSha256);for(const mutate of [(r:PreF08Result)=>{r.events=r.events.slice(1);},(r:PreF08Result)=>{r.events[0].data.name="Forged pass";},(r:PreF08Result)=>{r.events[0].data.file=resolve(r.restoredRoot,"tests/foreign.test.ts");},(r:PreF08Result)=>{r.events[0].data.skip=true;},(r:PreF08Result)=>{r.events[0].type="test:fail";},(r:PreF08Result)=>{r.argv.push("--test-name-pattern=f08");},(r:PreF08Result)=>{r.sourceHashes["tests/tradingview-symbols.test.ts"]="0".repeat(64);},(r:PreF08Result)=>{r.leaves=r.leaves.slice(1);},(r:PreF08Result)=>{r.events.at(-1)!.data.counts!.passed=19;},(r:PreF08Result)=>{r.reporterSha256="0".repeat(64);}]){const bad=structuredClone(result);mutate(bad);assert.throws(()=>validatePreF08Result(bad,bundle));}});
});
