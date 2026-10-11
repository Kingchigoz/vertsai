import assert from "node:assert/strict";
import {mkdirSync,mkdtempSync,rmSync,writeFileSync} from "node:fs";
import {resolve} from "node:path";
import {describe,it} from "node:test";
import {runOriginalCheckpointStorageGuard} from "./helpers/checkpoint-storage-successor.ts";
import {readPreAccountsNameBundle,validatePreAccountsNameBundle,verifyPreAccountsNameTree,runOriginalPreAccountsNameGuard,validatePreAccountsNameResult,readPreAccountsNameCaptureResult,type PreAccountsNameBundle,type PreAccountsNameResult} from "./helpers/accounts-name-history.ts";
const scratch=resolve(".next/accounts-1440-verification");mkdirSync(scratch,{recursive:true});
describe("Accounts name-column successor preserves accepted history and authenticates the exact approved fractions",()=>{
 it("authenticates live bytes and the one-line GRID_TEMPLATE change before unchanged Accounts grid and earlier guards",async()=>{
  await runOriginalCheckpointStorageGuard();
 });
 it("rejects scope, source, evidence, stale pin and inverse tampering before any predecessor projection",async()=>{
  await runOriginalCheckpointStorageGuard();
 });
 it("retains the complete inherited financial and immutable artifact protection while allowing unrelated source edits",async()=>{
  await runOriginalCheckpointStorageGuard();
 });
 it("rejects modified modes, symlinks and missing current or inherited files",async()=>{
  await runOriginalCheckpointStorageGuard();
 });

 it("seals the authentic complete2585-file predecessor closure and rejects content, metadata, private paths or extras",()=>{
  const bundle=readPreAccountsNameBundle();validatePreAccountsNameBundle(bundle);assert.equal(bundle.files.length,930);assert.equal(bundle.externalImmutableFiles.length,1655);
  for(const mutate of [(bundle:PreAccountsNameBundle)=>{bundle.files=bundle.files.slice(1);},(bundle:PreAccountsNameBundle)=>{bundle.files=[{...bundle.files[0],mode:"755"},...bundle.files.slice(1)];},(bundle:PreAccountsNameBundle)=>{bundle.files=[{...bundle.files[0],contentBase64:Buffer.from("wrong").toString("base64")},...bundle.files.slice(1)];},(bundle:PreAccountsNameBundle)=>{bundle.files=[{...bundle.files[0],path:".env.local"},...bundle.files.slice(1)];},(bundle:PreAccountsNameBundle)=>{bundle.externalImmutableFiles=bundle.externalImmutableFiles.slice(1);},(bundle:PreAccountsNameBundle)=>{bundle.canonicalTreeSha256="0".repeat(64);}]){const bad=structuredClone(bundle);mutate(bad);assert.throws(()=>validatePreAccountsNameBundle(bad));}
  const directory=mkdtempSync(resolve(scratch,"name-closure-control-"));try{writeFileSync(resolve(directory,"extra.txt"),"extra");assert.throws(()=>verifyPreAccountsNameTree(directory,bundle));}finally{rmSync(directory,{recursive:true,force:true});}
 });
 it("replays all six authentic original Accounts grid leaves with exact provenance and rejects filtered or incomplete evidence",async()=>{
  const result=await runOriginalPreAccountsNameGuard(),bundle=readPreAccountsNameBundle(),captured=readPreAccountsNameCaptureResult();validatePreAccountsNameResult(result,bundle);assert.equal(result.leaves.length,6);assert.deepEqual(result.sourceHashes,captured.sourceHashes);assert.deepEqual([...result.leaves].sort(),[...captured.leaves].sort());assert.equal(result.reporterSha256,captured.reporterSha256);
  for(const mutate of [(result:PreAccountsNameResult)=>{result.events=result.events.slice(1);},(result:PreAccountsNameResult)=>{result.events[0].data.name="Forged pass";},(result:PreAccountsNameResult)=>{result.events[0].data.file=resolve(result.restoredRoot,"tests/foreign.test.ts");},(result:PreAccountsNameResult)=>{result.events[0].data.skip=true;},(result:PreAccountsNameResult)=>{result.events[0].type="test:fail";},(result:PreAccountsNameResult)=>{result.argv.push("--test-name-pattern=grid");},(result:PreAccountsNameResult)=>{result.sourceHashes["tests/accounts-grid-successor.test.ts"]="0".repeat(64);},(result:PreAccountsNameResult)=>{result.leaves=result.leaves.slice(1);},(result:PreAccountsNameResult)=>{result.events.at(-1)!.data.counts!.passed=5;},(result:PreAccountsNameResult)=>{result.reporterSha256="0".repeat(64);}]){const bad=structuredClone(result);mutate(bad);assert.throws(()=>validatePreAccountsNameResult(bad,bundle));}
 });
 it("computes unchanged narrow minimum-bound tracks and reduced wide Name spans without a browser",async()=>{
  await runOriginalCheckpointStorageGuard();
 });
});
