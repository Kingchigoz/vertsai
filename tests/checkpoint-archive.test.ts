import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {mkdirSync,mkdtempSync,rmSync,symlinkSync,writeFileSync} from "node:fs";
import {homedir} from "node:os";
import {dirname,resolve} from "node:path";
import {it} from "node:test";
import {checkpointArtifactPath,EXTERNAL_CHECKPOINT_ARCHIVES,readCheckpointArchive,readCheckpointArtifact} from "./helpers/checkpoint-archive.ts";
const scratch=resolve(".next/checkpoint-storage-verification");mkdirSync(scratch,{recursive:true});
const archive=Object.keys(EXTERNAL_CHECKPOINT_ARCHIVES)[0],pin=EXTERNAL_CHECKPOINT_ARCHIVES[archive];
function fixture(run:(repo:string,env:string,home:string)=>void):void {
 const directory=mkdtempSync(resolve(scratch,"archive-locations-"));try{run(resolve(directory,"repo"),resolve(directory,"env"),resolve(directory,"home"));}finally{rmSync(directory,{recursive:true,force:true});}
}
function write(path:string):void {mkdirSync(dirname(path),{recursive:true});writeFileSync(path,"corrupt archive");}
it("uses repo, environment, then default presence in that exact order",()=>fixture((repo,env,home)=>{
 const fallback=resolve(home,"Developer/vertsai-checkpoints",archive),configured=resolve(env,archive),local=resolve(repo,archive);write(fallback);
 assert.equal(checkpointArtifactPath(repo,archive,{checkpointDir:env,homeDir:home}),fallback);
 write(configured);assert.equal(checkpointArtifactPath(repo,archive,{checkpointDir:env,homeDir:home}),configured);
 write(local);assert.equal(checkpointArtifactPath(repo,archive,{checkpointDir:env,homeDir:home}),local);
}));
it("fails loudly with the relative path and all searched locations when every archive is missing",()=>fixture((repo,env,home)=>{
 assert.throws(()=>checkpointArtifactPath(repo,archive,{checkpointDir:env,homeDir:home}),error=>{assert.ok(error instanceof Error);assert.ok(error.message.includes(archive));assert.ok(error.message.includes(resolve(repo,archive)));assert.ok(error.message.includes(resolve(env,archive)));assert.ok(error.message.includes(resolve(home,"Developer/vertsai-checkpoints",archive)));return true;});
}));
it("never masks a corrupt selected repo or environment archive with the valid default",()=>fixture((repo,env)=>{
 write(resolve(repo,archive));assert.throws(()=>readCheckpointArchive(repo,archive,pin,{checkpointDir:env,homeDir:homedir()}),/checkpoint archive SHA256 mismatch/);
 rmSync(resolve(repo,archive));write(resolve(env,archive));assert.throws(()=>readCheckpointArchive(repo,archive,pin,{checkpointDir:env,homeDir:homedir()}),/checkpoint archive SHA256 mismatch/);
}));
it("rejects selected directories and symlinks without falling through",()=>fixture((repo,env)=>{
 const path=resolve(repo,archive);mkdirSync(path,{recursive:true});assert.throws(()=>readCheckpointArchive(repo,archive,pin,{checkpointDir:env}),/regular file/);rmSync(path,{recursive:true});symlinkSync(resolve(homedir(),"Developer/vertsai-checkpoints",archive),path);assert.throws(()=>readCheckpointArchive(repo,archive,pin,{checkpointDir:env}),/regular file/);
}));
it("authenticates all four original pins from the external store and refuses a replacement pin",()=>fixture((repo)=>{
 for(const [path,sha256] of Object.entries(EXTERNAL_CHECKPOINT_ARCHIVES))assert.equal(createHash("sha256").update(readCheckpointArchive(repo,path,sha256,{checkpointDir:"",homeDir:homedir()})).digest("hex"),sha256);
 assert.throws(()=>readCheckpointArchive(repo,archive,"0".repeat(64)),/original archive SHA256 pin/);
}));
it("keeps older and foreign artifacts local without external fallback",()=>fixture((repo,env,home)=>{
 const older=".agent/trades-r4-successor/history/pre-r4-sources.json.gz";write(resolve(env,older));write(resolve(home,"Developer/vertsai-checkpoints",older));assert.equal(checkpointArtifactPath(repo,older,{checkpointDir:env,homeDir:home}),resolve(repo,older));assert.throws(()=>readCheckpointArtifact(repo,older),/ENOENT/);assert.throws(()=>readCheckpointArchive(repo,older,"0".repeat(64)),/original archive SHA256 pin/);
}));

it("reads VERTSAI_CHECKPOINT_DIR from the process environment with no local or default archive",()=>fixture((repo,_env,home)=>{
 const previous=process.env.VERTSAI_CHECKPOINT_DIR;try{process.env.VERTSAI_CHECKPOINT_DIR=resolve(homedir(),"Developer/vertsai-checkpoints");const bytes=readCheckpointArchive(repo,archive,pin,{homeDir:home});assert.equal(createHash("sha256").update(bytes).digest("hex"),pin);}finally{if(previous===undefined)delete process.env.VERTSAI_CHECKPOINT_DIR;else process.env.VERTSAI_CHECKPOINT_DIR=previous;}
}));
