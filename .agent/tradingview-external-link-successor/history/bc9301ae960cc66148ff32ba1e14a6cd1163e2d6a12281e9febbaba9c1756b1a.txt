import assert from "node:assert/strict";
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {resolve} from "node:path";
import {describe,it} from "node:test";
import {sha256} from "./helpers/trades-checkpoint-history.ts";
import {runOriginalPreF1Guard} from "./helpers/tradingview-external-link-history.ts";
import {readPreResetBundle,validatePreResetBundle,verifyPreResetTree,runOriginalPreResetGuard,validatePreResetResult,PRE_RESET_PIN,PRE_RESET_LEAF_EVIDENCE_SHA256,type PreResetBundle,type PreResetResult} from "./helpers/trade-form-reset-history.ts";
const read=(name:string)=>readFileSync(name);

describe("R2 cancels TradeForm resets without rewriting inherited evidence",()=>{
 it("validates actual current bytes before precisely projecting two continuations into the unchanged N1a guard",async()=>{
  await runOriginalPreF1Guard();
 });
 it("rejects self-authorized paths, stale pins, altered actual sources, old/new archives, exact diffs and inverse reconstruction",async()=>{
  await runOriginalPreF1Guard();
 });
 it("checks every file in the exact inherited protected union, including all1343 prior immutable artifacts and all N1a additions",async()=>{
  await runOriginalPreF1Guard();
 });
 it("rejects modified live modes, symlinks and missing paths using the actual shared protected-file check",async()=>{
  await runOriginalPreF1Guard();
 });
 it("seals authentic2221 closure,878 literal files and1343 external artifacts with exact modes, metadata, content and tree",()=>{
  const bundle=readPreResetBundle();validatePreResetBundle(bundle);assert.equal(bundle.fileCount,2221);assert.equal(bundle.files.length,878);assert.equal(bundle.externalImmutableFiles.length,1343);
  for(const mutate of [(b:PreResetBundle)=>{b.files=b.files.slice(1);},(b:PreResetBundle)=>{b.files=[{...b.files[0],mode:"755"},...b.files.slice(1)];},(b:PreResetBundle)=>{b.files=[{...b.files[0],contentBase64:Buffer.from("wrong").toString("base64")},...b.files.slice(1)];},(b:PreResetBundle)=>{b.externalImmutableFiles=[{...b.externalImmutableFiles[0],path:"lib/trading/trades.ts"},...b.externalImmutableFiles.slice(1)];},(b:PreResetBundle)=>{b.canonicalTreeSha256="0".repeat(64);}]){const bad={...bundle};mutate(bad);assert.throws(()=>validatePreResetBundle(bad));}
  const directory=mkdtempSync(resolve(tmpdir(),"vertsai-reset-closure-control-"));try{writeFileSync(resolve(directory,"unauthorized.txt"),"extra");assert.throws(()=>verifyPreResetTree(directory,bundle));}finally{rmSync(directory,{recursive:true,force:true});}
 });
 it("replays the whole authentic original five tests and rejects leaf loss, wrong provenance, skips, failures and filtered argv",async()=>{
  const result=await runOriginalPreResetGuard(),bundle=readPreResetBundle(),group="TRADE_FORM_RESET_PREDECESSOR_FULL";
  validatePreResetResult(result,group,bundle);assert.equal(result.leaves.length,5);assert.equal(result.treeSha256,PRE_RESET_PIN.treeSha256);assert.equal(result.sourceHashes["tests/coach-named-journal-successor.test.ts"],"65743e1d69235cfa729c622f8f9189f75373c8e13e9f922c57ddabc95457270a");
  const bytes=read(`.agent/trade-form-reset-successor/history/${PRE_RESET_LEAF_EVIDENCE_SHA256}.json`);assert.equal(sha256(bytes),PRE_RESET_LEAF_EVIDENCE_SHA256);assert.deepEqual([...result.leaves].sort(),(JSON.parse(bytes.toString()) as Record<string,string[]>)["tests/coach-named-journal-successor.test.ts"].sort());
  for(const mutate of [(r:PreResetResult)=>{r.events=r.events.slice(1);},(r:PreResetResult)=>{r.events[0].data.name="Forged pass";},(r:PreResetResult)=>{r.events[0].data.file=resolve(r.restoredRoot,"tests/foreign.test.ts");},(r:PreResetResult)=>{r.events[0].data.skip=true;},(r:PreResetResult)=>{r.events[0].type="test:fail";},(r:PreResetResult)=>{r.argv.push("--test-name-pattern=reset");},(r:PreResetResult)=>{r.sourceHashes["tests/coach-named-journal-successor.test.ts"]="0".repeat(64);},(r:PreResetResult)=>{r.events.at(-1)!.data.counts!.passed=4;},(r:PreResetResult)=>{r.reporterSha256="0".repeat(64);},(r:PreResetResult)=>{r.leaves=r.leaves.slice(1);}]){const bad=structuredClone(result);mutate(bad);assert.throws(()=>validatePreResetResult(bad,group,bundle));}
 });
});
