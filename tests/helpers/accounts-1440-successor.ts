import assert from "node:assert/strict";
import {lstatSync,readFileSync} from "node:fs";
import {resolve} from "node:path";
import {sha256} from "./trades-checkpoint-history.ts";
import {inverseSuccessorProjection} from "./trades-checkpoint-successor.ts";
import {validateCurrentAccountsNameSuccessor as validatePrevious,protectedAccountsNameMetadata as protectedPrevious,ACCOUNTS_NAME_ROW_PINS as PREVIOUS_ROWS,ACCOUNTS_NAME_ADDED_PINS as PREVIOUS_ADDED} from "./accounts-name-successor.ts";
import {readPreAccounts1440Bundle,combinedPreAccounts1440Metadata,PRE_ACCOUNTS_1440_PIN,type SourceMetadata} from "./accounts-1440-history.ts";
export interface Accounts1440Row {path:string;old:string;current:string;oldArchive:string;newArchive:string;diff:string;diffSha256:string;reconstruction:{prefixBytes:number;suffixBytes:number;oldMiddle:string;newMiddle:string}}
export interface Accounts1440Manifest {version:number;profile:string;priorProfile:string;priorHistory:{path:string;sha256:string;treeSha256:string};rows:Record<string,Accounts1440Row>;addedSources:Record<string,string>;selfHashExcluded:boolean;acceptanceStatus:string}
export const ACCOUNTS_1440_ROW_PINS:Record<string,{old:string;current:string;diffSha256:string}>={
  "components/app/AccountsWorkspace.tsx": {
    "old": "a914ec3befe3be837f58e98cc5e46e8fb734876e0a29552cea96eceb1cba1e66",
    "current": "4d4107ea6dc738731524293f12c073a0214b165f892e6938852ec10e08f3bb3d",
    "diffSha256": "27216282e11dd9c4fa65651a5d6befae5272e76ff0fb893b0647075786edd1f6"
  },
  "tests/accounts-name-successor.test.ts": {
    "old": "7d4d6c93e25304ef46bfd1f7df4778551b2a9c156a3bbe3e4ca54c527083cab2",
    "current": "1fa085bad1986b86a5f3b08923b177e6934a8a3777df0182b0650742ea2d0200",
    "diffSha256": "50ccaab90e39949e89ffae602fba7376af6bbdd02ce372c2f1d1f6770fcc0bc4"
  }
};
export const ACCOUNTS_1440_ADDED_PINS:Record<string,string>={
  "tests/accounts-1440-successor.test.ts": "8a60202ee08e3caaa814d494da6528d5b6c0fb46a65710aea6a83c10d5a9121b",
  "tests/helpers/accounts-1440-history.ts": "49de8f8d905e2681e46786f5b2694a555f61f1e0272b157fa3ddda4b64c83457",
  "docs/accounts-1440-checkpoint.md": "b3f93dedc43a574eecd91c747634cf28924de820f2936eaa0a0bc5b12e40d1bd"
};
const PARENT_PINS:Record<string,string>={
  "tests/helpers/accounts-name-successor.ts": "b76decb50592398105c2f374dc2ba4e417657ddcb1e5d2c168c6f375695d8def",
  "tests/helpers/accounts-name-history.ts": "3a77d04278e6d6a89329adf58989943b879654e3ae02d79f180ead4ee42c993e",
  "tests/fixtures/accounts-name-successor-hashes.json": "1749f38c1f951fdb0d0fe1c094335740c3f442a4fd5a2827bec519d93c3d5657",
  ".agent/accounts-name-successor/AUTHORITY.json": "1749f38c1f951fdb0d0fe1c094335740c3f442a4fd5a2827bec519d93c3d5657"
};
const ROOT=".agent/accounts-1440-successor/",FIXTURE="tests/fixtures/accounts-1440-successor-hashes.json";
export function validateAccounts1440Documents(manifest:Accounts1440Manifest,authority:Accounts1440Manifest):void {
 assert.deepEqual(manifest,authority);
 assert.deepEqual(Object.keys(manifest).sort(),["version","profile","priorProfile","priorHistory","rows","addedSources","selfHashExcluded","acceptanceStatus"].sort());
 assert.equal(manifest.version,1);assert.equal(manifest.profile,"CURRENT_ACCOUNTS_1440_SUCCESSOR");assert.equal(manifest.priorProfile,"PRE_ACCOUNTS_1440_SUCCESSOR_HISTORY");
 assert.deepEqual(manifest.priorHistory,{path:PRE_ACCOUNTS_1440_PIN.package,sha256:PRE_ACCOUNTS_1440_PIN.packageSha256,treeSha256:PRE_ACCOUNTS_1440_PIN.treeSha256});assert.equal(manifest.selfHashExcluded,true);assert.equal(manifest.acceptanceStatus,"king-approved-accounts-1440-name-minimum-code-candidate");
 assert.deepEqual(Object.keys(manifest.rows).sort(),Object.keys(ACCOUNTS_1440_ROW_PINS).sort(),"closed Accounts name continuation scope");assert.deepEqual(manifest.addedSources,ACCOUNTS_1440_ADDED_PINS,"closed Accounts name additions");
 for(const [path,pin]of Object.entries(ACCOUNTS_1440_ROW_PINS)){const row=manifest.rows[path];assert.equal(row.path,path);for(const key of ["old","current","diffSha256"] as const)assert.equal(row[key],pin[key]);assert.equal(row.oldArchive,ROOT+"history/"+pin.old+".txt");assert.equal(row.newArchive,ROOT+"history/"+pin.current+".txt");assert.equal(row.diff,ROOT+"diffs/"+pin.diffSha256+".diff");}
}
export function validateAccounts1440Row(path:string,row:Accounts1440Row,read:(path:string)=>Buffer):Buffer {
 const pin=ACCOUNTS_1440_ROW_PINS[path];assert.ok(pin,"closed Accounts name row");assert.equal(row.path,path);for(const key of ["old","current","diffSha256"] as const)assert.equal(row[key],pin[key]);
 const actual=read(path),old=read(row.oldArchive);assert.equal(sha256(actual),pin.current,"actual current Accounts name source bytes before projection");assert.equal(sha256(old),pin.old,"authentic pre-name predecessor bytes");assert.deepEqual(actual,read(row.newArchive));assert.equal(sha256(read(row.diff)),pin.diffSha256,"exact registered Accounts name diff");assert.deepEqual(inverseSuccessorProjection(actual,row.reconstruction),old,"exact Accounts name predecessor inverse");return old;
}
export function protectedAccounts1440Metadata(read:(path:string)=>Buffer):SourceMetadata[] {
 const bundle=readPreAccounts1440Bundle(),byPath=new Map(combinedPreAccounts1440Metadata(bundle).map(file=>[file.path,file]));
 const paths=new Set([...protectedPrevious(read).map(file=>file.path),...bundle.externalImmutableFiles.map(file=>file.path),...Object.keys(PREVIOUS_ROWS),...Object.keys(PREVIOUS_ADDED),...Object.keys(PARENT_PINS),...Object.keys(ACCOUNTS_1440_ROW_PINS)]);
 return [...paths].sort().map(path=>{const file=byPath.get(path);assert.ok(file,path+": authentic inherited protection");return file;});
}
export function validateProtectedAccounts1440File(root:string,file:SourceMetadata,read:(path:string)=>Buffer):void {
 assert.equal(sha256(read(file.path)),file.sha256,file.path+": protected predecessor bytes");const stat=lstatSync(resolve(root,file.path));assert.ok(stat.isFile()&&!stat.isSymbolicLink());assert.equal((stat.mode&0o777).toString(8),file.mode,file.path+": exact protected mode");
}
export function validateCurrentAccounts1440Successor(root=process.cwd(),supplied?:Accounts1440Manifest,read=(path:string)=>readFileSync(resolve(root,path))) {
 const manifest=supplied??JSON.parse(read(FIXTURE).toString()) as Accounts1440Manifest,authority=supplied??JSON.parse(read(ROOT+"AUTHORITY.json").toString()) as Accounts1440Manifest;validateAccounts1440Documents(manifest,authority);
 const bundle=readPreAccounts1440Bundle(),metadata=new Map(combinedPreAccounts1440Metadata(bundle).map(file=>[file.path,file])),predecessors=new Map<string,Buffer>();
 // Authenticate every actual source byte and mode before projecting any predecessor.
 for(const [path,row]of Object.entries(manifest.rows)){assert.equal(row.old,metadata.get(path)?.sha256);predecessors.set(path,validateAccounts1440Row(path,row,read));const stat=lstatSync(resolve(root,path));assert.ok(stat.isFile()&&!stat.isSymbolicLink());assert.equal((stat.mode&0o777).toString(8),metadata.get(path)!.mode,path+": exact current mode");}
 for(const [path,pin]of Object.entries(ACCOUNTS_1440_ADDED_PINS)){assert.equal(metadata.has(path),false);assert.equal(sha256(read(path)),pin,"actual Accounts name added source bytes");const stat=lstatSync(resolve(root,path));assert.ok(stat.isFile()&&!stat.isSymbolicLink());assert.equal((stat.mode&0o777).toString(8),"644",path+": exact added mode");}
 const prior=(path:string)=>Buffer.from(predecessors.get(path)??read(path));for(const [path,pin]of Object.entries(PARENT_PINS))assert.equal(sha256(prior(path)),pin,"unchanged Accounts grid helper/authority/fixture");const files=protectedAccounts1440Metadata(prior);for(const file of files)validateProtectedAccounts1440File(root,file,prior);const inherited=validatePrevious(root,undefined,prior);
 return {inherited,continuedPaths:2,addedSources:3,protectedPredecessorPaths:files.length,historicalFiles:2600,frozenExternalArtifacts:1665};
}
