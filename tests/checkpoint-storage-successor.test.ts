import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {resolve} from "node:path";
import {it} from "node:test";
import {readCheckpointArtifact} from "./helpers/checkpoint-archive.ts";
import {readStoragePredecessor,runOriginalCheckpointStorageGuard,STORAGE_PINS,validateCheckpointStorageSuccessor,validateStorageReplayResult} from "./helpers/checkpoint-storage-successor.ts";
const read=(path:string)=>readCheckpointArtifact(process.cwd(),path);
it("authenticates the storage continuation and exact predecessor before any projection",()=>{
 const files=validateCheckpointStorageSuccessor();assert.equal(files.length,readStoragePredecessor().length);assert.equal(new Set(files.map(file=>file.path)).size,files.length);
 for(const [path,row] of Object.entries(STORAGE_PINS.rows)){assert.ok(files.some(file=>file.path===path&&file.sha256===row.old));assert.notEqual(row.old,row.current);}
});
it("rejects changed live helper, dispatch, ignore rule, addition and authority bytes",()=>{
 for(const path of [...Object.keys(STORAGE_PINS.rows),...Object.keys(STORAGE_PINS.addedSources),"tests/fixtures/checkpoint-storage-successor-hashes.json",".agent/checkpoint-storage-successor/AUTHORITY.json"]){assert.throws(()=>validateCheckpointStorageSuccessor(process.cwd(),name=>name===path?Buffer.concat([read(name),Buffer.from("tamper")]):read(name)));}
});
it("rejects changed exact diffs, historical evidence, protected sources and archive bytes",()=>{
 const paths=[...Object.values(STORAGE_PINS.rows).map(row=>".agent/checkpoint-storage-successor/diffs/"+row.diffSha256+".diff"),"tests/helpers/trades-f12-successor.ts",".agent/trades-f12-successor/AUTHORITY.json","lib/firestore/trades.ts",...Object.keys(STORAGE_PINS.archiveDependencies)];
 for(const path of paths)assert.throws(()=>validateCheckpointStorageSuccessor(process.cwd(),name=>name===path?Buffer.concat([read(name),Buffer.from("tamper")]):read(name)),path);
});
it("preserves the original historical receipt callback byte for byte",()=>{
 const prior=readStoragePredecessor().find(file=>file.path===STORAGE_PINS.test)!;const original=Buffer.from(prior.contentBase64!,"base64").toString(),actual=readFileSync(resolve(STORAGE_PINS.test)).toString();const tail=' it("'+STORAGE_PINS.leafNames[4];assert.ok(original.includes(tail));assert.equal(actual.slice(actual.indexOf(tail)),original.slice(original.indexOf(tail)));assert.equal((actual.match(/await runOriginalCheckpointStorageGuard\(\)/g)??[]).length,4);
});
it("executes every original predecessor assertion and rejects skipped, filtered or forged evidence",async()=>{
 const result=await runOriginalCheckpointStorageGuard();validateStorageReplayResult(result);
 for(const mutate of [(r:typeof result)=>{r.argv.push("--test-name-pattern=storage");},(r:typeof result)=>{r.sourceSha256="0".repeat(64);},(r:typeof result)=>{r.treeSha256="0".repeat(64);},(r:typeof result)=>{r.reporterSha256="0".repeat(64);},(r:typeof result)=>{r.exitCode=1;},(r:typeof result)=>{r.events[0].data.skip=true;},(r:typeof result)=>{r.events[0].type="test:fail";},(r:typeof result)=>{r.events=r.events.filter(e=>e.type!=="test:pass");},(r:typeof result)=>{r.events.at(-1)!.data.counts!.passed=STORAGE_PINS.leafNames.length-1;}]){const bad=structuredClone(result);mutate(bad);assert.throws(()=>validateStorageReplayResult(bad));}
});
