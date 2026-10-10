import assert from "node:assert/strict";
import {runOriginalCheckpointStorageGuard} from "./helpers/checkpoint-storage-successor.ts";
import {mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from "node:fs";
import {resolve} from "node:path";
import {describe,it} from "node:test";
import {readPreAccounts1440Bundle,validatePreAccounts1440Bundle,verifyPreAccounts1440Tree,runOriginalPreAccounts1440Guard,validatePreAccounts1440Result,readPreAccounts1440CaptureResult,type PreAccounts1440Bundle,type PreAccounts1440Result} from "./helpers/accounts-1440-history.ts";
const read=(path:string)=>readFileSync(path);
const scratch=resolve(".next/accounts-1440-verification");mkdirSync(scratch,{recursive:true});
const oldTemplate="grid-cols-[minmax(11rem,1.6fr)_minmax(7.5rem,0.8fr)_minmax(6.5rem,1fr)_minmax(7rem,1fr)_minmax(6.5rem,1fr)_minmax(6.5rem,1fr)_minmax(5.5rem,0.8fr)]";
const newTemplate="grid-cols-[minmax(16rem,1.6fr)_minmax(7.5rem,0.8fr)_minmax(6.5rem,1fr)_minmax(7rem,1fr)_minmax(6.5rem,1fr)_minmax(6.5rem,1fr)_minmax(5.5rem,0.8fr)]";
describe("Accounts 1440 successor preserves accepted history and authenticates the Name fit",()=>{
 it("authenticates live bytes and the one-token minimum change before unchanged Accounts name and earlier guards",async()=>{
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
 it("seals the authentic complete2600-file predecessor closure and rejects content, metadata, private paths or extras",()=>{
  const bundle=readPreAccounts1440Bundle();validatePreAccounts1440Bundle(bundle);assert.equal(bundle.files.length,935);assert.equal(bundle.externalImmutableFiles.length,1665);
  for(const mutate of [(bundle:PreAccounts1440Bundle)=>{bundle.files=bundle.files.slice(1);},(bundle:PreAccounts1440Bundle)=>{bundle.files=[{...bundle.files[0],mode:"755"},...bundle.files.slice(1)];},(bundle:PreAccounts1440Bundle)=>{bundle.files=[{...bundle.files[0],contentBase64:Buffer.from("wrong").toString("base64")},...bundle.files.slice(1)];},(bundle:PreAccounts1440Bundle)=>{bundle.files=[{...bundle.files[0],path:".env.local"},...bundle.files.slice(1)];},(bundle:PreAccounts1440Bundle)=>{bundle.externalImmutableFiles=bundle.externalImmutableFiles.slice(1);},(bundle:PreAccounts1440Bundle)=>{bundle.canonicalTreeSha256="0".repeat(64);}]){const bad=structuredClone(bundle);mutate(bad);assert.throws(()=>validatePreAccounts1440Bundle(bad));}
  const directory=mkdtempSync(resolve(scratch,"name-closure-control-"));try{writeFileSync(resolve(directory,"extra.txt"),"extra");assert.throws(()=>verifyPreAccounts1440Tree(directory,bundle));}finally{rmSync(directory,{recursive:true,force:true});}
 });
 it("replays all seven authentic original Accounts name leaves with exact provenance and rejects filtered or incomplete evidence",async()=>{
  const result=await runOriginalPreAccounts1440Guard(),bundle=readPreAccounts1440Bundle(),captured=readPreAccounts1440CaptureResult();validatePreAccounts1440Result(result,bundle);assert.equal(result.leaves.length,7);assert.deepEqual(result.sourceHashes,captured.sourceHashes);assert.deepEqual([...result.leaves].sort(),[...captured.leaves].sort());assert.equal(result.reporterSha256,captured.reporterSha256);
  for(const mutate of [(result:PreAccounts1440Result)=>{result.events=result.events.slice(1);},(result:PreAccounts1440Result)=>{result.events[0].data.name="Forged pass";},(result:PreAccounts1440Result)=>{result.events[0].data.file=resolve(result.restoredRoot,"tests/foreign.test.ts");},(result:PreAccounts1440Result)=>{result.events[0].data.skip=true;},(result:PreAccounts1440Result)=>{result.events[0].type="test:fail";},(result:PreAccounts1440Result)=>{result.argv.push("--test-name-pattern=grid");},(result:PreAccounts1440Result)=>{result.sourceHashes["tests/accounts-name-successor.test.ts"]="0".repeat(64);},(result:PreAccounts1440Result)=>{result.leaves=result.leaves.slice(1);},(result:PreAccounts1440Result)=>{result.events.at(-1)!.data.counts!.passed=6;},(result:PreAccounts1440Result)=>{result.reporterSha256="0".repeat(64);}]){const bad=structuredClone(result);mutate(bad);assert.throws(()=>validatePreAccounts1440Result(bad,bundle));}
 }); it("fits the QA name with icon and a clear Type gap at 1440 while preserving wide fractions",()=>{
  const parse=(template:string)=>[...template.matchAll(/minmax\(([\d.]+)rem,([\d.]+)fr\)/g)].map(match=>({min:Number(match[1])*16,fr:Number(match[2])}));
  const before=parse(oldTemplate),current=parse(newTemplate);assert.deepEqual(current.map(t=>t.min),[256,120,104,112,104,104,88]);assert.deepEqual(current.map(t=>t.fr),before.map(t=>t.fr));
  const tracks=(width:number,template:ReturnType<typeof parse>)=>{const frozen=new Set<number>();let factor=0;for(;;){const remaining=width-template.reduce((sum,t,i)=>sum+(frozen.has(i)?t.min:0),0),weights=template.reduce((sum,t,i)=>sum+(frozen.has(i)?0:t.fr),0);factor=weights?Math.max(0,remaining/weights):0;const below=template.flatMap((t,i)=>!frozen.has(i)&&factor*t.fr<t.min?[i]:[]);if(!below.length)break;below.forEach(i=>frozen.add(i));}return template.map((t,i)=>frozen.has(i)?t.min:factor*t.fr);};
  const near=(actual:number,expected:number)=>assert.ok(Math.abs(actual-expected)<1e-8,`${actual} != ${expected}`);
  const workspace=read("components/app/AccountsWorkspace.tsx").toString();assert.match(workspace,/flex size-10 shrink-0/);assert.match(workspace,/flex min-w-0 items-center gap-3/);assert.match(workspace,/truncate text-\[0\.9375rem\]/);assert.match(workspace,/gap-x-4 gap-y-3 rounded-2xl border px-4/);
  // 16px rem: avatar40 + gap12 + conservative Geist15px text195 =247px.
  // The bound includes direct15px font hinting; unhinted advance is ~192.34px.
  const required=40+12+195;assert.ok(13*16<required);assert.ok(16*16>=required);
  for(const [frame,name,gap]of [[1136,256,25],[1125,256,25],[2197,459.3333333333333,228.3333333333333],[2560,540,309]]){
   const budget=frame-32-2-6*16,after=tracks(budget,current),prior=tracks(budget,before);near(after.reduce((a,b)=>a+b,0),budget);near(after[0],name);near(after[0]+16-required,gap);assert.ok(after[0]>=required);assert.ok(gap>=25);if(frame>1136)assert.deepEqual(after,prior);else near(after[1],120);
  }
  // Minima sum888px; narrow-list content necessarily overflows its800px wrapper.
  near(current.reduce((sum,t)=>sum+t.min,0),888);for(const frame of [339,350,677,688])assert.deepEqual(tracks(Math.max(frame,800)-32-2-96,current),current.map(t=>t.min));
 });
});
