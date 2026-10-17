import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import {phase6AcceptedUnionHash,phase6SupersededFileHash,phase6FoundationsExpectedHash} from "./helpers/import-phase-5.ts";

const supersessions=JSON.parse(readFileSync(new URL("./fixtures/imp-v6-fix-supersessions.json",import.meta.url),"utf8"));
const input={
 path:"tests/import-phase-3-session-repository.test.ts",
 source:".agent/importer/PHASE_6_MECHANICAL_FOUNDATIONS_HASH_AUTHORIZATION.json",
 authorized:"bbed41ec07847e45cd5a17f4b41383c0a967c8f797ed4b37c4b2207af8636530",
 actual:"692adce6208b7fbb23140f5423be6d2b9405c7c08e864e93d5980d1d681d8e70",
 supersessions
};

test("the exact approved supersession accepts the new file hash",()=>{
 assert.equal(phase6FoundationsExpectedHash(input),input.actual);
});

test("the original authorization hash remains accepted",()=>{
 assert.equal(phase6FoundationsExpectedHash({...input,actual:input.authorized}),input.authorized);
});

for(const [field,value] of Object.entries({
 old:"0".repeat(64),new:"1".repeat(64),path:"tests/unrelated.test.ts",
 field:"accepted_sha256",source:".agent/importer/OTHER_AUTHORIZATION.json",reason:"unapproved"
}))test(`a record with the wrong ${field} fails`,()=>{
 assert.throws(()=>phase6FoundationsExpectedHash({...input,supersessions:[{...supersessions[0],[field]:value}]}),assert.AssertionError);
});

test("an extra record fails",()=>{
 assert.throws(()=>phase6FoundationsExpectedHash({...input,supersessions:[...supersessions,...supersessions]}),assert.AssertionError);
});

test("a missing record fails",()=>{
 assert.throws(()=>phase6FoundationsExpectedHash({...input,supersessions:[]}),assert.AssertionError);
});

test("an unrelated mismatch with no record fails",()=>{
 assert.throws(()=>phase6FoundationsExpectedHash({...input,path:"tests/unrelated.test.ts",actual:"2".repeat(64),supersessions:[]}),assert.AssertionError);
});

for(const [field,value] of Object.entries({
 path:"tests/unrelated.test.ts",source:".agent/importer/OTHER_AUTHORIZATION.json",
 authorized:"3".repeat(64),actual:"4".repeat(64)
}))test(`the exact record cannot waive an unrelated ${field}`,()=>{
 assert.throws(()=>phase6FoundationsExpectedHash({...input,[field]:value}),assert.AssertionError);
});

const union={
 path:"lib/trading/import/workflow-contract.ts",
 source:"tests/fixtures/import-phase-6-hashes.json",
 accepted:"e29775fbdd24b8a707508e988d70a182e858609a2b4682ad96aa26b397965bbb",
 prior:"a5ac5d4f718e9c3cd5e00c030c9209d352557068978f9c5d046d73c906c8cd7a",
 supersessions
};

test("the exact union record accepts the line-381 pin over the sealed phase-6 entry",()=>{
 assert.equal(phase6AcceptedUnionHash(union),union.prior);
});

test("an unchanged union entry needs no record",()=>{
 assert.equal(phase6AcceptedUnionHash({...union,path:"lib/trading/performance.ts",accepted:"5".repeat(64),prior:"5".repeat(64)}),"5".repeat(64));
});

for(const [field,value] of Object.entries({
 old:"0".repeat(64),new:"1".repeat(64),path:"lib/trading/import/source.ts",
 field:"candidate_files",source:"tests/fixtures/import-phase-5-hashes.json",reason:"unapproved"
}))test(`a union record with the wrong ${field} fails`,()=>{
 assert.throws(()=>phase6AcceptedUnionHash({...union,supersessions:[supersessions[0],{...supersessions[1],[field]:value},supersessions[2]]}),assert.AssertionError);
});

test("a missing union record fails",()=>{
 assert.throws(()=>phase6AcceptedUnionHash({...union,supersessions:[supersessions[0],supersessions[2]]}),assert.AssertionError);
});

for(const [field,value] of Object.entries({
 path:"lib/trading/import/source.ts",source:"tests/fixtures/import-phase-5-hashes.json",
 accepted:"6".repeat(64),prior:"7".repeat(64)
}))test(`the union record cannot waive an unrelated ${field}`,()=>{
 assert.throws(()=>phase6AcceptedUnionHash({...union,[field]:value}),assert.AssertionError);
});

const superseded={
 path:"lib/trading/import/mapping-draft.ts",
 source:"tests/fixtures/import-phase-6-hashes.json",
 sealed:"535a61550a1b42b4edaf47cdf24bfa2ed501e2fac16360cee3061462ee903cd5",
 actual:"f5c7fd1177c2f60f5e54481f46937a06f663a801b0e8c74cfe4bca9f456aa399",
 supersessions
};

test("the exact mapping-draft record accepts the d2fd032 hash over the sealed phase-6 supersession",()=>{
 assert.equal(phase6SupersededFileHash(superseded),superseded.actual);
});

test("a file matching its sealed supersession needs no record",()=>{
 assert.equal(phase6SupersededFileHash({...superseded,path:"lib/trading/import/mapping-spec.ts",sealed:"8".repeat(64),actual:"8".repeat(64)}),"8".repeat(64));
});

for(const [field,value] of Object.entries({
 old:"0".repeat(64),new:"1".repeat(64),path:"lib/trading/import/mapping-spec.ts",
 field:"candidate_files",source:"tests/fixtures/import-phase-5-hashes.json",reason:"unapproved"
}))test(`a mapping-draft record with the wrong ${field} fails`,()=>{
 assert.throws(()=>phase6SupersededFileHash({...superseded,supersessions:[supersessions[0],supersessions[1],{...supersessions[2],[field]:value}]}),assert.AssertionError);
});

test("a missing mapping-draft record fails",()=>{
 assert.throws(()=>phase6SupersededFileHash({...superseded,supersessions:[supersessions[0],supersessions[1]]}),assert.AssertionError);
});

for(const [field,value] of Object.entries({
 path:"lib/trading/import/mapping-spec.ts",source:"tests/fixtures/import-phase-5-hashes.json",
 sealed:"6".repeat(64),actual:"7".repeat(64)
}))test(`the mapping-draft record cannot waive an unrelated ${field}`,()=>{
 assert.throws(()=>phase6SupersededFileHash({...superseded,[field]:value}),assert.AssertionError);
});
