import assert from "node:assert/strict";
import {lstatSync,readFileSync} from "node:fs";
import {resolve} from "node:path";
import {sha256} from "./trades-checkpoint-history.ts";
import {inverseSuccessorProjection} from "./trades-checkpoint-successor.ts";
import {JOURNAL_ROW_PINS} from "./coach-journal-successor.ts";
import {validateCurrentNamedJournalSuccessor,NAMED_JOURNAL_ROW_PINS,NAMED_JOURNAL_ADDED_PINS} from "./coach-named-journal-successor.ts";
import {readPreResetBundle,combinedPreResetMetadata,PRE_RESET_PIN,type PreResetBundle,type SourceMetadata} from "./trade-form-reset-history.ts";
interface Row {path:string;old:string;current:string;oldArchive:string;newArchive:string;diff:string;diffSha256:string;reconstruction:{prefixBytes:number;suffixBytes:number;oldMiddle:string;newMiddle:string}}
export interface ResetManifest {version:number;profile:string;priorProfile:string;priorHistory:{path:string;sha256:string;treeSha256:string};priorAuthority:{path:string;sha256:string};rows:Record<string,Row>;addedSources:Record<string,string>;selfHashExcluded:boolean;acceptanceStatus:string}
export const RESET_ROW_PINS:Record<string,{old:string;current:string;diffSha256:string}>={
  "components/app/TradeForm.tsx": {
    "old": "7e5c4e8b4697ebb91d87279ec3920c3eeb6ccb4dc812318040129a14bf4ed140",
    "current": "3603a7b61cd39638b2b9511a89c9d4e94f19d29ef5509757890c4999885746e9",
    "diffSha256": "280ce95af955cf4096d317618dd56e46271f71668795dd1dd740e141c9670a31"
  },
  "tests/coach-named-journal-successor.test.ts": {
    "old": "65743e1d69235cfa729c622f8f9189f75373c8e13e9f922c57ddabc95457270a",
    "current": "2fafa8bf8941400ddc9cfc6b79496395bb234f9118e351e228b2a2e70bfc1562",
    "diffSha256": "e84f467b4b45a345466559f17365705f31f7e23f912be48bc693c547957902d3"
  }
};
export const RESET_ADDED_PINS:Record<string,string>={
  "tests/trade-form-reset.test.ts": "3ea707cb238cbf6336caebd7a83be656c799577fd22a167478a88f025a63549c"
};
const PRIOR_BINDINGS:Record<string,string>={
  ".agent/coach-named-journal-successor/AUTHORITY.json": "5be5c675a4692f9e21ce90d6095340aadb2cfc31f8bafa549bfba6e6ce4c4ab7",
  "tests/fixtures/coach-named-journal-successor-hashes.json": "5be5c675a4692f9e21ce90d6095340aadb2cfc31f8bafa549bfba6e6ce4c4ab7",
  "tests/helpers/coach-named-journal-successor.ts": "a8ea7b2cde7507e7e9bc5fb981f40e61ba6c95edcb7708dccfe64e6a14b54506",
  "tests/helpers/coach-named-journal-history.ts": "01bde1dbd06581cc14dab02747e47e06df3954365d21fc96154f71b856f4b3e6"
};
const ROOT=".agent/trade-form-reset-successor/",FIXTURE="tests/fixtures/trade-form-reset-successor-hashes.json";
export function validateResetDocuments(manifest:ResetManifest,authority:ResetManifest):void {
 assert.deepEqual(manifest,authority);assert.equal(manifest.version,1);assert.equal(manifest.profile,"CURRENT_TRADE_FORM_RESET_SUCCESSOR");assert.equal(manifest.priorProfile,"PRE_TRADE_FORM_RESET_SUCCESSOR_HISTORY");
 assert.deepEqual(manifest.priorHistory,{path:PRE_RESET_PIN.package,sha256:PRE_RESET_PIN.packageSha256,treeSha256:PRE_RESET_PIN.treeSha256});assert.deepEqual(manifest.priorAuthority,{path:".agent/coach-named-journal-successor/AUTHORITY.json",sha256:PRIOR_BINDINGS[".agent/coach-named-journal-successor/AUTHORITY.json"]});
 assert.equal(manifest.selfHashExcluded,true);assert.equal(manifest.acceptanceStatus,"code-candidate-browser-pending");assert.deepEqual(Object.keys(manifest.rows).sort(),Object.keys(RESET_ROW_PINS).sort(),"closed R2 continuation paths");assert.deepEqual(manifest.addedSources,RESET_ADDED_PINS,"closed added component test path");
 for(const [path,pin]of Object.entries(RESET_ROW_PINS)){const row=manifest.rows[path];assert.equal(row.path,path);for(const key of ["old","current","diffSha256"] as const)assert.equal(row[key],pin[key]);assert.equal(row.oldArchive,ROOT+"history/"+pin.old+".txt");assert.equal(row.newArchive,ROOT+"history/"+pin.current+".txt");assert.equal(row.diff,ROOT+"diffs/"+pin.diffSha256+".diff");}
}
export function validateResetRow(path:string,row:Row,read:(path:string)=>Buffer):Buffer {
 const pin=RESET_ROW_PINS[path];assert.ok(pin,"closed R2 row");for(const key of ["old","current","diffSha256"] as const)assert.equal(row[key],pin[key]);
 const current=read(path),old=read(row.oldArchive);assert.equal(sha256(current),pin.current,"actual current source bytes before projection");assert.equal(sha256(old),pin.old,"authentic pre-R2 source bytes");assert.deepEqual(current,read(row.newArchive));assert.equal(sha256(read(row.diff)),pin.diffSha256,"exact approved diff");assert.deepEqual(inverseSuccessorProjection(current,row.reconstruction),old,"exact inverse successor");return old;
}
export function validateCurrentResetSuccessor(root=process.cwd(),supplied?:ResetManifest,read=(path:string)=>readFileSync(resolve(root,path))) {
 const manifest=supplied??JSON.parse(read(FIXTURE).toString()) as ResetManifest,authority=supplied??JSON.parse(read(ROOT+"AUTHORITY.json").toString()) as ResetManifest;validateResetDocuments(manifest,authority);
 const bundle=readPreResetBundle(),metadata=combinedPreResetMetadata(bundle),byPath=new Map(metadata.map(file=>[file.path,file])),predecessors=new Map<string,Buffer>();
 // Actual current bytes and both exact continuations must pass before any inherited read is projected.
 for(const [path,row]of Object.entries(manifest.rows)){assert.equal(row.old,byPath.get(path)?.sha256);predecessors.set(path,validateResetRow(path,row,read));}
 for(const [path,hash]of Object.entries(RESET_ADDED_PINS)){assert.ok(!byPath.has(path));assert.equal(sha256(read(path)),hash);const stat=lstatSync(resolve(root,path));assert.ok(stat.isFile()&&!stat.isSymbolicLink());assert.equal((stat.mode&0o111)?"755":"644","644");}
 const priorRead=(path:string)=>Buffer.from(predecessors.get(path)??read(path));
 const protectedFiles=protectedResetMetadata(bundle,priorRead);
 for(const file of protectedFiles)validateProtectedResetFile(root,file,priorRead);
 const inherited=validateCurrentNamedJournalSuccessor(root,undefined,priorRead);
 return {inherited,originalInventory:285,frozenExternalArtifacts:1343,continuedPaths:2,addedSources:1,protectedPredecessorPaths:protectedFiles.length,historicalFiles:2221};
}

// These functions are the same closed inherited union and file checks used by the
// actual current guard, exposed to test every protected file without replaying history.
export function protectedResetMetadata(bundle:PreResetBundle,read:(path:string)=>Buffer):SourceMetadata[] {
 const byPath=new Map(combinedPreResetMetadata(bundle).map(file=>[file.path,file]));
 const inventory=JSON.parse(read(".agent/importer/PHASE_6_ACCEPTED_INVENTORY.json").toString()) as {files:Record<string,string>};
 const protectedPaths=new Set([...Object.keys(inventory.files),...Object.keys(JOURNAL_ROW_PINS),...Object.keys(NAMED_JOURNAL_ROW_PINS),...Object.keys(NAMED_JOURNAL_ADDED_PINS),...bundle.externalImmutableFiles.map(file=>file.path),...Object.keys(PRIOR_BINDINGS),...Object.keys(RESET_ROW_PINS)]);
 return [...protectedPaths].sort().map(path=>{const file=byPath.get(path);assert.ok(file);return file;});
}
export function validateProtectedResetFile(root:string,file:SourceMetadata,read:(path:string)=>Buffer):void {
 assert.equal(sha256(read(file.path)),file.sha256,`${file.path}: inherited original bytes or exact predecessor`);
 const stat=lstatSync(resolve(root,file.path));assert.ok(stat.isFile()&&!stat.isSymbolicLink());assert.equal((stat.mode&0o777).toString(8),file.mode,`${file.path}: exact inherited mode`);
}
