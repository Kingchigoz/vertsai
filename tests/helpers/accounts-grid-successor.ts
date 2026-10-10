import assert from "node:assert/strict";
import {lstatSync,readFileSync} from "node:fs";
import {resolve} from "node:path";
import {sha256} from "./trades-checkpoint-history.ts";
import {inverseSuccessorProjection} from "./trades-checkpoint-successor.ts";
import {validateCurrentF08Successor,protectedF08Metadata,F08_ROW_PINS,F08_ADDED_PINS} from "./trades-f08-successor.ts";
import {readPreAccountsGridBundle,combinedPreAccountsGridMetadata,PRE_ACCOUNTS_GRID_PIN,type SourceMetadata} from "./accounts-grid-history.ts";
export interface AccountsGridRow {path:string;old:string;current:string;oldArchive:string;newArchive:string;diff:string;diffSha256:string;reconstruction:{prefixBytes:number;suffixBytes:number;oldMiddle:string;newMiddle:string}}
export interface AccountsGridManifest {version:number;profile:string;priorProfile:string;priorHistory:{path:string;sha256:string;treeSha256:string};rows:Record<string,AccountsGridRow>;addedSources:Record<string,string>;selfHashExcluded:boolean;acceptanceStatus:string}
export const ACCOUNTS_GRID_ROW_PINS:Record<string,{old:string;current:string;diffSha256:string}>={
  "components/app/AccountsWorkspace.tsx": {
    "old": "f19a19dc659bd8215404b5e809dd7ec18912f71f4dce6b46914647032c637305",
    "current": "6283582267a8c04978465f91fe9b5a95b1d0e6f7c78222603fbbeedcfe1dc895",
    "diffSha256": "29033251573a06577b49ba4f24af702114de1f15242443970cc34ddf19525f65"
  },
  "tests/trades-f08-successor.test.ts": {
    "old": "b216bf34c99e675bb873b9cf0fa1681e87e8e779733a384270cb5d609241348e",
    "current": "09cf40d6164af3126d1de9d9c6d10eeb8c5133b871360c3734164f3de338e0a5",
    "diffSha256": "7ab9e0ab7a18d8ba53ac51baa4ecad2428c1dfcb9de8b82db588783219c1751c"
  },
  "tests/trade-overview-presentation-successor.test.ts": {
    "old": "33bed3a01571f2a16a6cfce117d5db3e363f46a7a0133d95c4c5edf664102bb5",
    "current": "d720f21fcac13e6127f5b3a349c91c65876c51ceb37b50466df3cd753b911add",
    "diffSha256": "ea3d96c18276a201063624226423ae65ab57dbad34683fc0606fa34eaae1603e"
  }
};
export const ACCOUNTS_GRID_ADDED_PINS:Record<string,string>={
  "tests/accounts-grid-successor.test.ts": "66c44f4ab2640e1f9d85d5dac9d9c5552785de4f88f767e0ac7f195a1a77f2e6",
  "docs/accounts-grid-checkpoint.md": "a67c1b5ed48e90ccb78d7dd6199c3788713578dcb600b4800544e49488408375"
};
const PARENT_PINS:Record<string,string>={
  "tests/helpers/trades-f08-successor.ts": "80f616732a3805098faf8150bf77236312c5b350d6e418f9e22f78722f66a169",
  "tests/helpers/trades-f08-history.ts": "99ec64a982842c3714252ee0fa490f3d246f0d1347c7412d4a0e6b6274a2dac1",
  "tests/fixtures/trades-f08-successor-hashes.json": "24ddb8d4fdb77c61e8bc692ddeac9d09844fc70567c6fdf2d2e876149a350e94",
  ".agent/trades-f08-successor/AUTHORITY.json": "24ddb8d4fdb77c61e8bc692ddeac9d09844fc70567c6fdf2d2e876149a350e94"
};
const ROOT=".agent/accounts-grid-successor/",FIXTURE="tests/fixtures/accounts-grid-successor-hashes.json";
export function validateAccountsGridDocuments(manifest:AccountsGridManifest,authority:AccountsGridManifest):void {
 assert.deepEqual(manifest,authority);
 assert.deepEqual(Object.keys(manifest).sort(),["version","profile","priorProfile","priorHistory","rows","addedSources","selfHashExcluded","acceptanceStatus"].sort());
 assert.equal(manifest.version,1);assert.equal(manifest.profile,"CURRENT_ACCOUNTS_GRID_SUCCESSOR");assert.equal(manifest.priorProfile,"PRE_ACCOUNTS_GRID_SUCCESSOR_HISTORY");
 assert.deepEqual(manifest.priorHistory,{path:PRE_ACCOUNTS_GRID_PIN.package,sha256:PRE_ACCOUNTS_GRID_PIN.packageSha256,treeSha256:PRE_ACCOUNTS_GRID_PIN.treeSha256});assert.equal(manifest.selfHashExcluded,true);assert.equal(manifest.acceptanceStatus,"king-approved-grid-code-candidate");
 assert.deepEqual(Object.keys(manifest.rows).sort(),Object.keys(ACCOUNTS_GRID_ROW_PINS).sort(),"closed Accounts grid continuation scope");assert.deepEqual(manifest.addedSources,ACCOUNTS_GRID_ADDED_PINS,"closed Accounts grid additions");
 for(const [path,pin]of Object.entries(ACCOUNTS_GRID_ROW_PINS)){const row=manifest.rows[path];assert.equal(row.path,path);for(const key of ["old","current","diffSha256"] as const)assert.equal(row[key],pin[key]);assert.equal(row.oldArchive,ROOT+"history/"+pin.old+".txt");assert.equal(row.newArchive,ROOT+"history/"+pin.current+".txt");assert.equal(row.diff,ROOT+"diffs/"+pin.diffSha256+".diff");}
}
export function validateAccountsGridRow(path:string,row:AccountsGridRow,read:(path:string)=>Buffer):Buffer {
 const pin=ACCOUNTS_GRID_ROW_PINS[path];assert.ok(pin,"closed Accounts grid row");assert.equal(row.path,path);for(const key of ["old","current","diffSha256"] as const)assert.equal(row[key],pin[key]);
 const actual=read(path),old=read(row.oldArchive);assert.equal(sha256(actual),pin.current,"actual current Accounts grid source bytes before projection");assert.equal(sha256(old),pin.old,"authentic pre-grid predecessor bytes");assert.deepEqual(actual,read(row.newArchive));assert.equal(sha256(read(row.diff)),pin.diffSha256,"exact registered Accounts grid diff");assert.deepEqual(inverseSuccessorProjection(actual,row.reconstruction),old,"exact Accounts grid predecessor inverse");return old;
}
export function protectedAccountsGridMetadata(read:(path:string)=>Buffer):SourceMetadata[] {
 const bundle=readPreAccountsGridBundle(),byPath=new Map(combinedPreAccountsGridMetadata(bundle).map(file=>[file.path,file]));
 const paths=new Set([...protectedF08Metadata(read).map(file=>file.path),...bundle.externalImmutableFiles.map(file=>file.path),...Object.keys(F08_ROW_PINS),...Object.keys(F08_ADDED_PINS),...Object.keys(PARENT_PINS),...Object.keys(ACCOUNTS_GRID_ROW_PINS)]);
 return [...paths].sort().map(path=>{const file=byPath.get(path);assert.ok(file,path+": authentic inherited protection");return file;});
}
export function validateProtectedAccountsGridFile(root:string,file:SourceMetadata,read:(path:string)=>Buffer):void {
 assert.equal(sha256(read(file.path)),file.sha256,file.path+": protected predecessor bytes");const stat=lstatSync(resolve(root,file.path));assert.ok(stat.isFile()&&!stat.isSymbolicLink());assert.equal((stat.mode&0o777).toString(8),file.mode,file.path+": exact protected mode");
}
export function validateCurrentAccountsGridSuccessor(root=process.cwd(),supplied?:AccountsGridManifest,read=(path:string)=>readFileSync(resolve(root,path))) {
 const manifest=supplied??JSON.parse(read(FIXTURE).toString()) as AccountsGridManifest,authority=supplied??JSON.parse(read(ROOT+"AUTHORITY.json").toString()) as AccountsGridManifest;validateAccountsGridDocuments(manifest,authority);
 const bundle=readPreAccountsGridBundle(),metadata=new Map(combinedPreAccountsGridMetadata(bundle).map(file=>[file.path,file])),predecessors=new Map<string,Buffer>();
 // Authenticate every actual source byte and mode before projecting any predecessor.
 for(const [path,row]of Object.entries(manifest.rows)){assert.equal(row.old,metadata.get(path)?.sha256);predecessors.set(path,validateAccountsGridRow(path,row,read));const stat=lstatSync(resolve(root,path));assert.ok(stat.isFile()&&!stat.isSymbolicLink());assert.equal((stat.mode&0o777).toString(8),metadata.get(path)!.mode,path+": exact current mode");}
 for(const [path,pin]of Object.entries(ACCOUNTS_GRID_ADDED_PINS)){assert.equal(metadata.has(path),false);assert.equal(sha256(read(path)),pin,"actual Accounts grid added source bytes");const stat=lstatSync(resolve(root,path));assert.ok(stat.isFile()&&!stat.isSymbolicLink());assert.equal((stat.mode&0o777).toString(8),"644",path+": exact added mode");}
 const prior=(path:string)=>Buffer.from(predecessors.get(path)??read(path));for(const [path,pin]of Object.entries(PARENT_PINS))assert.equal(sha256(prior(path)),pin,"unchanged F08 helper/authority/fixture");const files=protectedAccountsGridMetadata(prior);for(const file of files)validateProtectedAccountsGridFile(root,file,prior);const inherited=validateCurrentF08Successor(root,undefined,prior);
 return {inherited,continuedPaths:3,addedSources:2,protectedPredecessorPaths:files.length,historicalFiles:2564,frozenExternalArtifacts:1639};
}
