import assert from "node:assert/strict";
import {runOriginalCheckpointStorageGuard} from "./helpers/checkpoint-storage-successor.ts";
import {mkdtempSync,rmSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {resolve} from "node:path";
import {describe,it} from "node:test";
import {readPreAccountsGridBundle,validatePreAccountsGridBundle,verifyPreAccountsGridTree,runOriginalPreAccountsGridGuard,validatePreAccountsGridResult,readPreAccountsGridCaptureResult,type PreAccountsGridBundle,type PreAccountsGridResult} from "./helpers/accounts-grid-history.ts";
describe("Accounts grid successor preserves every historical pin and authenticates the approved continuation",()=>{
 it("authenticates actual Accounts bytes before exact projection into unchanged F08 and all earlier guards",async()=>{
  await runOriginalCheckpointStorageGuard();
 });
 it("rejects self-authorized scope, source and evidence tampering, stale pins and forged inverses",async()=>{
  await runOriginalCheckpointStorageGuard();
 });
 it("protects every inherited financial and immutable artifact while allowing unrelated source edits",async()=>{
  await runOriginalCheckpointStorageGuard();
 });
 it("rejects modified actual modes, symlinks and missing current and inherited sources",async()=>{
  await runOriginalCheckpointStorageGuard();
 });
 it("seals the authentic complete2564-file closure and refuses content, metadata, private paths or extras",()=>{
  const bundle=readPreAccountsGridBundle();validatePreAccountsGridBundle(bundle);assert.equal(bundle.files.length,925);assert.equal(bundle.externalImmutableFiles.length,1639);
  for(const mutate of [(bundle:PreAccountsGridBundle)=>{bundle.files=bundle.files.slice(1);},(bundle:PreAccountsGridBundle)=>{bundle.files=[{...bundle.files[0],mode:"755"},...bundle.files.slice(1)];},(bundle:PreAccountsGridBundle)=>{bundle.files=[{...bundle.files[0],contentBase64:Buffer.from("wrong").toString("base64")},...bundle.files.slice(1)];},(bundle:PreAccountsGridBundle)=>{bundle.files=[{...bundle.files[0],path:".env.local"},...bundle.files.slice(1)];},(bundle:PreAccountsGridBundle)=>{bundle.externalImmutableFiles=bundle.externalImmutableFiles.slice(1);},(bundle:PreAccountsGridBundle)=>{bundle.canonicalTreeSha256="0".repeat(64);}]){const bad=structuredClone(bundle);mutate(bad);assert.throws(()=>validatePreAccountsGridBundle(bad));}
  const directory=mkdtempSync(resolve(tmpdir(),"vertsai-accounts-grid-closure-control-"));try{writeFileSync(resolve(directory,"extra.txt"),"extra");assert.throws(()=>verifyPreAccountsGridTree(directory,bundle));}finally{rmSync(directory,{recursive:true,force:true});}
 });
 it("replays all twelve authentic original F08 and R3 leaves with exact provenance and rejects filtered or incomplete evidence",async()=>{
  const result=await runOriginalPreAccountsGridGuard(),bundle=readPreAccountsGridBundle(),captured=readPreAccountsGridCaptureResult();validatePreAccountsGridResult(result,bundle);assert.equal(result.leaves.length,12);assert.deepEqual(result.sourceHashes,captured.sourceHashes);assert.deepEqual([...result.leaves].sort(),[...captured.leaves].sort());assert.equal(result.reporterSha256,captured.reporterSha256);
  for(const mutate of [(result:PreAccountsGridResult)=>{result.events=result.events.slice(1);},(result:PreAccountsGridResult)=>{result.events[0].data.name="Forged pass";},(result:PreAccountsGridResult)=>{result.events[0].data.file=resolve(result.restoredRoot,"tests/foreign.test.ts");},(result:PreAccountsGridResult)=>{result.events[0].data.skip=true;},(result:PreAccountsGridResult)=>{result.events[0].type="test:fail";},(result:PreAccountsGridResult)=>{result.argv.push("--test-name-pattern=grid");},(result:PreAccountsGridResult)=>{result.sourceHashes["tests/trades-f08-successor.test.ts"]="0".repeat(64);},(result:PreAccountsGridResult)=>{result.leaves=result.leaves.slice(1);},(result:PreAccountsGridResult)=>{result.events.at(-1)!.data.counts!.passed=11;},(result:PreAccountsGridResult)=>{result.reporterSha256="0".repeat(64);}]){const bad=structuredClone(result);mutate(bad);assert.throws(()=>validatePreAccountsGridResult(bad,bundle));}
 });
});
