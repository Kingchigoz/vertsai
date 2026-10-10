import assert from "node:assert/strict";
import {lstatSync,readFileSync} from "node:fs";
import {resolve} from "node:path";
import {sha256} from "./trades-checkpoint-history.ts";
import {inverseSuccessorProjection} from "./trades-checkpoint-successor.ts";
import {validateCurrentAccountsGridSuccessor,protectedAccountsGridMetadata,ACCOUNTS_GRID_ROW_PINS,ACCOUNTS_GRID_ADDED_PINS} from "./accounts-grid-successor.ts";
import {readPreAccountsNameBundle,combinedPreAccountsNameMetadata,PRE_ACCOUNTS_NAME_PIN,type SourceMetadata} from "./accounts-name-history.ts";
export interface AccountsNameRow {path:string;old:string;current:string;oldArchive:string;newArchive:string;diff:string;diffSha256:string;reconstruction:{prefixBytes:number;suffixBytes:number;oldMiddle:string;newMiddle:string}}
export interface AccountsNameManifest {version:number;profile:string;priorProfile:string;priorHistory:{path:string;sha256:string;treeSha256:string};rows:Record<string,AccountsNameRow>;addedSources:Record<string,string>;selfHashExcluded:boolean;acceptanceStatus:string}
export const ACCOUNTS_NAME_ROW_PINS:Record<string,{old:string;current:string;diffSha256:string}>={
  "components/app/AccountsWorkspace.tsx": {
    "old": "6283582267a8c04978465f91fe9b5a95b1d0e6f7c78222603fbbeedcfe1dc895",
    "current": "a914ec3befe3be837f58e98cc5e46e8fb734876e0a29552cea96eceb1cba1e66",
    "diffSha256": "ff6c0b81fa7214934ff9c6e9b0fa81700c35d65d5f3c94f82c8e44ee2c4c119c"
  },
  "tests/accounts-grid-successor.test.ts": {
    "old": "66c44f4ab2640e1f9d85d5dac9d9c5552785de4f88f767e0ac7f195a1a77f2e6",
    "current": "04e6d5db856488f180cfb86f0301718e5c3c6e7705567f85184a8e43b33d8a1f",
    "diffSha256": "d6b99f44795d715d38ae8f0eadea8f49a0627235939def991581d3a193ab2637"
  }
};
export const ACCOUNTS_NAME_ADDED_PINS:Record<string,string>={
  "tests/accounts-name-successor.test.ts": "7d4d6c93e25304ef46bfd1f7df4778551b2a9c156a3bbe3e4ca54c527083cab2",
  "docs/accounts-name-column-checkpoint.md": "bcd1bb6d421f531d6320d7fac745f0d074c5656022fc58bcb00feb605b4970d1"
};
const PARENT_PINS:Record<string,string>={
  "tests/helpers/accounts-grid-successor.ts": "77e5b3fbc6a78a5b2ba6327ad8993f4fc80193178735aa6adbddc3cc71986ef0",
  "tests/helpers/accounts-grid-history.ts": "b4513f04723f4ec7aa9023ef3143f106ca9bb10854e2e51a955d13d527081da9",
  "tests/fixtures/accounts-grid-successor-hashes.json": "63346ab5227d9c373864c95ab2651b4e9cde3dcccbfe1569607173e0e148b2a1",
  ".agent/accounts-grid-successor/AUTHORITY.json": "63346ab5227d9c373864c95ab2651b4e9cde3dcccbfe1569607173e0e148b2a1"
};
const ROOT=".agent/accounts-name-successor/",FIXTURE="tests/fixtures/accounts-name-successor-hashes.json";
export function validateAccountsNameDocuments(manifest:AccountsNameManifest,authority:AccountsNameManifest):void {
 assert.deepEqual(manifest,authority);
 assert.deepEqual(Object.keys(manifest).sort(),["version","profile","priorProfile","priorHistory","rows","addedSources","selfHashExcluded","acceptanceStatus"].sort());
 assert.equal(manifest.version,1);assert.equal(manifest.profile,"CURRENT_ACCOUNTS_NAME_SUCCESSOR");assert.equal(manifest.priorProfile,"PRE_ACCOUNTS_NAME_SUCCESSOR_HISTORY");
 assert.deepEqual(manifest.priorHistory,{path:PRE_ACCOUNTS_NAME_PIN.package,sha256:PRE_ACCOUNTS_NAME_PIN.packageSha256,treeSha256:PRE_ACCOUNTS_NAME_PIN.treeSha256});assert.equal(manifest.selfHashExcluded,true);assert.equal(manifest.acceptanceStatus,"king-approved-accounts-name-column-code-candidate");
 assert.deepEqual(Object.keys(manifest.rows).sort(),Object.keys(ACCOUNTS_NAME_ROW_PINS).sort(),"closed Accounts name continuation scope");assert.deepEqual(manifest.addedSources,ACCOUNTS_NAME_ADDED_PINS,"closed Accounts name additions");
 for(const [path,pin]of Object.entries(ACCOUNTS_NAME_ROW_PINS)){const row=manifest.rows[path];assert.equal(row.path,path);for(const key of ["old","current","diffSha256"] as const)assert.equal(row[key],pin[key]);assert.equal(row.oldArchive,ROOT+"history/"+pin.old+".txt");assert.equal(row.newArchive,ROOT+"history/"+pin.current+".txt");assert.equal(row.diff,ROOT+"diffs/"+pin.diffSha256+".diff");}
}
export function validateAccountsNameRow(path:string,row:AccountsNameRow,read:(path:string)=>Buffer):Buffer {
 const pin=ACCOUNTS_NAME_ROW_PINS[path];assert.ok(pin,"closed Accounts name row");assert.equal(row.path,path);for(const key of ["old","current","diffSha256"] as const)assert.equal(row[key],pin[key]);
 const actual=read(path),old=read(row.oldArchive);assert.equal(sha256(actual),pin.current,"actual current Accounts name source bytes before projection");assert.equal(sha256(old),pin.old,"authentic pre-name predecessor bytes");assert.deepEqual(actual,read(row.newArchive));assert.equal(sha256(read(row.diff)),pin.diffSha256,"exact registered Accounts name diff");assert.deepEqual(inverseSuccessorProjection(actual,row.reconstruction),old,"exact Accounts name predecessor inverse");return old;
}
export function protectedAccountsNameMetadata(read:(path:string)=>Buffer):SourceMetadata[] {
 const bundle=readPreAccountsNameBundle(),byPath=new Map(combinedPreAccountsNameMetadata(bundle).map(file=>[file.path,file]));
 const paths=new Set([...protectedAccountsGridMetadata(read).map(file=>file.path),...bundle.externalImmutableFiles.map(file=>file.path),...Object.keys(ACCOUNTS_GRID_ROW_PINS),...Object.keys(ACCOUNTS_GRID_ADDED_PINS),...Object.keys(PARENT_PINS),...Object.keys(ACCOUNTS_NAME_ROW_PINS)]);
 return [...paths].sort().map(path=>{const file=byPath.get(path);assert.ok(file,path+": authentic inherited protection");return file;});
}
export function validateProtectedAccountsNameFile(root:string,file:SourceMetadata,read:(path:string)=>Buffer):void {
 assert.equal(sha256(read(file.path)),file.sha256,file.path+": protected predecessor bytes");const stat=lstatSync(resolve(root,file.path));assert.ok(stat.isFile()&&!stat.isSymbolicLink());assert.equal((stat.mode&0o777).toString(8),file.mode,file.path+": exact protected mode");
}
export function validateCurrentAccountsNameSuccessor(root=process.cwd(),supplied?:AccountsNameManifest,read=(path:string)=>readFileSync(resolve(root,path))) {
 const manifest=supplied??JSON.parse(read(FIXTURE).toString()) as AccountsNameManifest,authority=supplied??JSON.parse(read(ROOT+"AUTHORITY.json").toString()) as AccountsNameManifest;validateAccountsNameDocuments(manifest,authority);
 const bundle=readPreAccountsNameBundle(),metadata=new Map(combinedPreAccountsNameMetadata(bundle).map(file=>[file.path,file])),predecessors=new Map<string,Buffer>();
 // Authenticate every actual source byte and mode before projecting any predecessor.
 for(const [path,row]of Object.entries(manifest.rows)){assert.equal(row.old,metadata.get(path)?.sha256);predecessors.set(path,validateAccountsNameRow(path,row,read));const stat=lstatSync(resolve(root,path));assert.ok(stat.isFile()&&!stat.isSymbolicLink());assert.equal((stat.mode&0o777).toString(8),metadata.get(path)!.mode,path+": exact current mode");}
 for(const [path,pin]of Object.entries(ACCOUNTS_NAME_ADDED_PINS)){assert.equal(metadata.has(path),false);assert.equal(sha256(read(path)),pin,"actual Accounts name added source bytes");const stat=lstatSync(resolve(root,path));assert.ok(stat.isFile()&&!stat.isSymbolicLink());assert.equal((stat.mode&0o777).toString(8),"644",path+": exact added mode");}
 const prior=(path:string)=>Buffer.from(predecessors.get(path)??read(path));for(const [path,pin]of Object.entries(PARENT_PINS))assert.equal(sha256(prior(path)),pin,"unchanged Accounts grid helper/authority/fixture");const files=protectedAccountsNameMetadata(prior);for(const file of files)validateProtectedAccountsNameFile(root,file,prior);const inherited=validateCurrentAccountsGridSuccessor(root,undefined,prior);
 return {inherited,continuedPaths:2,addedSources:2,protectedPredecessorPaths:files.length,historicalFiles:2585,frozenExternalArtifacts:1655};
}
