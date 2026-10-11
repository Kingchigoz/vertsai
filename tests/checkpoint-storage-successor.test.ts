import assert from "node:assert/strict";
import {mkdtempSync,readFileSync,rmSync,writeFileSync,chmodSync,symlinkSync} from "node:fs";
import {tmpdir} from "node:os";
import {resolve} from "node:path";
import {it} from "node:test";
import {readCheckpointArtifact} from "./helpers/checkpoint-archive.ts";
import {readStoragePredecessor,runOriginalCheckpointStorageGuard,STORAGE_PINS,validateCheckpointStorageSuccessor,validateStorageReplayResult,validateStorageRegular} from "./helpers/checkpoint-storage-successor.ts";
const read=(path:string)=>readCheckpointArtifact(process.cwd(),path);
it("authenticates every combined continuation, addition and exact09946a4 predecessor before projection",()=>{
 const files=validateCheckpointStorageSuccessor();assert.equal(files.length,2564);assert.equal(new Set(files.map(file=>file.path)).size,2564);
 for(const [path,row] of Object.entries(STORAGE_PINS.rows)){assert.ok(files.some(file=>file.path===path&&file.sha256===row.old));assert.notEqual(row.old,row.current);}
});
it("rejects changed live source, helper, dispatch, ignore rule, addition, diff and authority bytes",()=>{
 for(const path of [...Object.keys(STORAGE_PINS.rows),...Object.keys(STORAGE_PINS.addedSources),"tests/fixtures/checkpoint-storage-successor-hashes.json",".agent/checkpoint-storage-successor/AUTHORITY.json"]){assert.throws(()=>validateCheckpointStorageSuccessor(process.cwd(),name=>name===path?Buffer.concat([read(name),Buffer.from("tamper")]):read(name)));}
 const prior=readStoragePredecessor();for(const path of ["lib/trading/trade-entry.ts","lib/trading/import/canonical-validation.ts","lib/trading/trades.ts"]){assert.ok(prior.some(f=>f.path===path));assert.throws(()=>validateCheckpointStorageSuccessor(process.cwd(),name=>name===path?Buffer.concat([read(name),Buffer.from("tamper")]):read(name)));}
});
it("rejects modified modes, symlinks and missing combined or inherited files",()=>{
 const directory=mkdtempSync(resolve(tmpdir(),"vertsai-combined-mode-control-")),target=resolve(directory,"source");try{
  for(const path of [...Object.keys(STORAGE_PINS.rows),...Object.keys(STORAGE_PINS.addedSources),"lib/trading/trade-entry.ts"]){writeFileSync(target,read(path));chmodSync(target,0o644);validateStorageRegular(target,"644");chmodSync(target,0o755);assert.throws(()=>validateStorageRegular(target,"644"));rmSync(target);assert.throws(()=>validateStorageRegular(target,"644"));symlinkSync(resolve(path),target);assert.throws(()=>validateStorageRegular(target,"644"));rmSync(target);}
 }finally{rmSync(directory,{recursive:true,force:true});}
});
it("preserves each branch historical closure and replay callback byte for byte",()=>{
 for(const [path,tail] of Object.entries(STORAGE_PINS.historicalTails)){
  const current=read(path).toString(),original=readFileSync(resolve(tail.archive)).toString();assert.ok(original.includes(tail.marker));assert.ok(current.includes(tail.marker));assert.equal(current.slice(current.indexOf(tail.marker),tail.stopMarker?current.indexOf(tail.stopMarker):undefined),original.slice(original.indexOf(tail.marker),tail.stopMarker?original.indexOf(tail.stopMarker):undefined),path);
 }
});
it("executes all twelve original09946a4 F08 and R3 leaves and rejects skipped, filtered or forged evidence",async()=>{
 const result=await runOriginalCheckpointStorageGuard();validateStorageReplayResult(result);
 for(const mutate of [(r:typeof result)=>{r.argv.push("--test-name-pattern=storage");},(r:typeof result)=>{r.sourceSha256="0".repeat(64);},(r:typeof result)=>{r.treeSha256="0".repeat(64);},(r:typeof result)=>{r.reporterSha256="0".repeat(64);},(r:typeof result)=>{r.exitCode=1;},(r:typeof result)=>{r.events[0].data.skip=true;},(r:typeof result)=>{r.events[0].type="test:fail";},(r:typeof result)=>{r.events=r.events.filter(e=>e.type!=="test:pass");},(r:typeof result)=>{r.events.at(-1)!.data.counts!.passed=11;}]){const bad=structuredClone(result);mutate(bad);assert.throws(()=>validateStorageReplayResult(bad));}
});
