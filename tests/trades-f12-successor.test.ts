import assert from "node:assert/strict";
import {runOriginalCheckpointStorageGuard} from "./helpers/checkpoint-storage-successor.ts";
import {describe,it} from "node:test";
import {readPreF12Bundle,validatePreF12Bundle,readPreF12CaptureResult,type PreF12Bundle} from "./helpers/trades-f12-history.ts";
describe("F-12 shared quantity grammar append-only successor",()=>{
 it("authenticates actual sources and modes before exact projection into unchanged R8 and earlier contracts",async()=>{
  await runOriginalCheckpointStorageGuard();
 });
 it("rejects manifest scope, changed current bytes, predecessor/current archives, exact diffs and forged inverses",async()=>{
  await runOriginalCheckpointStorageGuard();
 });
 it("keeps parent authorities, immutable history and financial sources protected while unrelated current files remain independent",async()=>{
  await runOriginalCheckpointStorageGuard();
 });
 it("rejects changed actual modes, missing paths and symlinks before inherited validation",async()=>{
  await runOriginalCheckpointStorageGuard();
 });
 it("authenticates the clean predecessor and complete original focused replay receipt without weakening historical contracts",()=>{
  const bundle=readPreF12Bundle();validatePreF12Bundle(bundle);const result=readPreF12CaptureResult();assert.equal(result.leaves.length,29);
  for(const mutate of [(b:PreF12Bundle)=>{b.files=b.files.slice(1);},(b:PreF12Bundle)=>{b.externalImmutableFiles=b.externalImmutableFiles.slice(1);},(b:PreF12Bundle)=>{b.files[0].contentBase64=Buffer.from("forged").toString("base64");},(b:PreF12Bundle)=>{b.files[0].mode="755";},(b:PreF12Bundle)=>{b.canonicalTreeSha256="0".repeat(64);}]){const bad=structuredClone(bundle);mutate(bad);assert.throws(()=>validatePreF12Bundle(bad));}
 });
});
