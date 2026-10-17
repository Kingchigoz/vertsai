import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {it} from 'node:test';
import {spawnSync} from 'node:child_process';
import {mkdirSync,writeFileSync,symlinkSync} from 'node:fs';
import {IMPORT_INTEGRATION_PINS,validatePending,IMPORT_REPLAY_MAX_MS,IntegrationReplayGuard,executeIsolatedReplayProcess,integrationHash,inverseIntegrationBytes,validateCurrentImportIntegration,validateIntegrationFile,validateReleasedIntegrationReplay,type ReleasedIntegrationReplay} from './helpers/import-integration-successor.ts';

it('authenticates the exact reviewed current closure and immutable released evidence',()=>{
 const base=validateCurrentImportIntegration();assert.equal(IMPORT_INTEGRATION_PINS.continued.length,100);assert.equal(IMPORT_INTEGRATION_PINS.added.length,131);assert.deepEqual(IMPORT_INTEGRATION_PINS.pendingAcceptance,[]);assert.ok(IMPORT_INTEGRATION_PINS.added.some(f=>f.path==='tests/import-tradovate-demo-trade.test.ts'),'v6: TD01 bytes pinned');
 const protectedFile=base.find(f=>f.path==='tests/fixtures/trades-checkpoint-successor-hashes.json')!;assert.equal(protectedFile.sha256,'269c7f3ec8d3d18a13ffc480b9fe104a0f500a1e49147626a45767cfb115950f');
});
it('rejects changed reviewed bytes, missing sources, symlinks and permission changes at the implicated path',()=>{
 for(const file of [...IMPORT_INTEGRATION_PINS.continued.map(r=>r.current),...IMPORT_INTEGRATION_PINS.added]){
  const bytes=readFileSync(file.path),changed=Buffer.from(bytes);changed[0]^=1;assert.throws(()=>validateIntegrationFile(process.cwd(),file,{read:()=>changed}),error=>error instanceof Error&&error.message.includes(file.path+': SHA256'));
  assert.throws(()=>validateIntegrationFile(process.cwd(),file,{stat:()=>({mode:0o600,isFile:()=>true,isSymbolicLink:()=>false})}),/mode/);
  assert.throws(()=>validateIntegrationFile(process.cwd(),file,{stat:()=>({mode:0o644,isFile:()=>false,isSymbolicLink:()=>true})}),/regular file required/);
  const missing=Object.assign(new Error(file.path+': missing'),{code:'ENOENT'});assert.throws(()=>validateIntegrationFile(process.cwd(),file,{stat:()=>{throw missing;}}),error=>error===missing);
 }
});
it('refuses forged base identity, additional authority scope and noncanonical or changed self bytes',()=>{
 for(const path of ['tests/fixtures/import-integration-successor-hashes.json','.agent/import-integration-successor/AUTHORITY.json']){
  for(const mutate of [(pins:typeof IMPORT_INTEGRATION_PINS)=>{pins.base.commit='0'.repeat(40);},(pins:typeof IMPORT_INTEGRATION_PINS)=>{pins.added.push({...pins.added[0],path:'app/undeclared.ts'});},(pins:typeof IMPORT_INTEGRATION_PINS)=>{pins.continued[0].before.sha256='0'.repeat(64);}]){const pins=structuredClone(IMPORT_INTEGRATION_PINS);mutate(pins);const bytes=Buffer.from(JSON.stringify(pins,null,2)+'\n');assert.throws(()=>validateCurrentImportIntegration(process.cwd(),{read:name=>name===path?bytes:undefined}),/exact literal authority/);}
  assert.throws(()=>validateCurrentImportIntegration(process.cwd(),{read:name=>name===path?Buffer.concat([readFileSync(path),Buffer.from('\n')]):undefined}),/canonical authority bytes/);
 }
 const path='tests/helpers/import-integration-successor.ts';assert.throws(()=>validateCurrentImportIntegration(process.cwd(),{read:name=>name===path?Buffer.concat([readFileSync(path),Buffer.from('// tamper\n')]):undefined}),/normalized helper SHA256/);
});
it('v6: no pending acceptance allowance remains; re-adding one is refused',()=>{
 const pins=structuredClone(IMPORT_INTEGRATION_PINS);pins.pendingAcceptance=[{path:'tests/import-tradovate-demo-trade.test.ts',status:'pending-acceptance',reason:'x'}];const path='.agent/import-integration-successor/AUTHORITY.json',bytes=Buffer.from(JSON.stringify(pins,null,2)+'\n');
 assert.throws(()=>validateCurrentImportIntegration(process.cwd(),{read:name=>name===path?bytes:undefined}),/exact literal authority/);
 assert.throws(()=>validateCurrentImportIntegration(process.cwd(),{paths:()=>[]}),/integration closure: extra or missing source\/evidence/);
});
it('requires the exact total path closure and rejects undeclared additions or deletion',()=>{
 const base=IMPORT_INTEGRATION_PINS.base;
 // The production validator performs safe enumeration. Only enumeration is injected here;
 // every actual file/evidence hash still runs before the path-set negative control.
 assert.ok(base.count>0);
 assert.throws(()=>validateCurrentImportIntegration(process.cwd(),{paths:()=>['app/undeclared-current-source.ts']}),/integration closure: extra or missing source\/evidence/);
});
it('reconstructs complete released bytes for all six changed sources and nine original test entrypoints',()=>{
 for(const row of IMPORT_INTEGRATION_PINS.continued){const current=readFileSync(row.current.path),diff=JSON.parse(readFileSync(row.inverse.path).toString()),restored=inverseIntegrationBytes(current,diff,row.before);assert.equal(integrationHash(restored),row.before.sha256);assert.throws(()=>inverseIntegrationBytes(current,{...diff,oldMiddle:Buffer.from('forged old source').toString('base64')},row.before),/released (length|SHA256)/);assert.throws(()=>inverseIntegrationBytes(current,{...diff,newMiddle:Buffer.from('forged current source').toString('base64')},row.before),/exact current middle/);}
 const tests=IMPORT_INTEGRATION_PINS.releasedTests;assert.equal(Object.keys(tests).length,9);assert.equal(tests['tests/release-change-successor.test.ts'].leafNames.length,13);assert.equal(Object.values(tests).reduce((count,test)=>count+test.leafNames.length,0),21);
});
it('keeps old helper, authority, snapshot, captures and protected Trades fixture independently immutable',()=>{
 const paths=['tests/helpers/release-change-successor.ts','tests/fixtures/release-change-successor-hashes.json','.agent/release-change-successor/AUTHORITY.json','tests/fixtures/trades-checkpoint-successor-hashes.json'];
 const old=JSON.parse(readFileSync('tests/fixtures/release-change-successor-hashes.json','utf8')) as {snapshot:{path:string};captures:Record<string,{path:string}>;unchanged:typeof IMPORT_INTEGRATION_PINS.added;continued:{current:typeof IMPORT_INTEGRATION_PINS.added[number]}[];added:typeof IMPORT_INTEGRATION_PINS.added};
 paths.push(old.snapshot.path,...Object.values(old.captures).map(f=>f.path));const files=[...old.unchanged,...old.continued.map(r=>r.current),...old.added,...IMPORT_INTEGRATION_PINS.base.self];
 for(const path of paths){const file=files.find(f=>f.path===path)!;assert.ok(file,path);assert.ok(!IMPORT_INTEGRATION_PINS.continued.some(r=>r.before.path===path));assert.throws(()=>validateIntegrationFile(process.cwd(),file,{read:()=>Buffer.from('tampered evidence')}),error=>error instanceof Error&&error.message.includes(path));}
});


it('rejects forged replay metadata, omitted or duplicate leaves, skipped tests and false summaries',()=>{
 // Synthetic in-memory adversarial vectors test the validator only. They are never
 // saved as captures or treated as proof that a historical process ran. Runtime
 // acceptance receives stdout exclusively from executeIsolatedReplayProcess().
 const file='tests/release-change-successor.test.ts',test=IMPORT_INTEGRATION_PINS.releasedTests[file],root='/tmp/negative-only/.next/import-integration-verification/released-UNIT00';
 const events:ReleasedIntegrationReplay['events']=[...test.leafNames.map(name=>({type:'test:pass',data:{name,file}})),{type:'test:summary',data:{success:true,counts:{tests:13,passed:13,failed:0,cancelled:0,skipped:0,todo:0}}}];
 const vector:ReleasedIntegrationReplay={version:1,file,commit:IMPORT_INTEGRATION_PINS.base.commit,sourceSha256:test.sourceSha256,reporterSha256:integrationHash(readFileSync('.agent/trades-checkpoint-successor/reporter.mjs')),argv:['--experimental-strip-types','--experimental-test-isolation=none','--test-concurrency=1','--test','--test-reporter=./.agent/trades-checkpoint-successor/reporter.mjs',file],environment:{NODE_ENV:'test',NODE_DISABLE_COLORS:'1',NODE_NO_WARNINGS:'1',PATH:'/usr/bin:/bin:/usr/sbin:/sbin'},restoredRoot:root,exitCode:0,stdout:'',rawStdout:'',stderr:'',events,beforeClosureSha256:IMPORT_INTEGRATION_PINS.base.closureSha256,afterClosureSha256:IMPORT_INTEGRATION_PINS.base.closureSha256};
 const sync=(result:ReleasedIntegrationReplay)=>{result.stdout=result.events.map(event=>JSON.stringify(event)).join('\n')+'\n';result.rawStdout=result.events.map(event=>JSON.stringify({...event,data:{...event.data,...(event.data.file?{file:root+'/'+event.data.file}:{})}})).join('\n')+'\n';};sync(vector);
 for(const [mutate,reason] of [
  [(r:ReleasedIntegrationReplay)=>{r.argv.push('--test-name-pattern=filtered');},/unfiltered serial argv/],
  [(r:ReleasedIntegrationReplay)=>{r.sourceSha256='0'.repeat(64);},/exact released source/],
  [(r:ReleasedIntegrationReplay)=>{r.reporterSha256='0'.repeat(64);},/unchanged reporter/],
  [(r:ReleasedIntegrationReplay)=>{r.exitCode=1;},/successful child exit/],
  [(r:ReleasedIntegrationReplay)=>{r.events[0].data.skip=true;},/no skipped/],
  [(r:ReleasedIntegrationReplay)=>{r.events[1].data.name=r.events[0].data.name;},/unique leaves/],
  [(r:ReleasedIntegrationReplay)=>{r.events.splice(0,1);},/complete leaf count/],
  [(r:ReleasedIntegrationReplay)=>{r.events[r.events.length-1].data.counts!.passed=0;},/summary passes/],
  [(r:ReleasedIntegrationReplay)=>{r.events[r.events.length-1].data.success=false;},/successful summary/],
  [(r:ReleasedIntegrationReplay)=>{r.beforeClosureSha256='0'.repeat(64);},/before closure/],
  [(r:ReleasedIntegrationReplay)=>{r.afterClosureSha256='0'.repeat(64);},/after closure/],
 ] as const){const bad=structuredClone(vector);mutate(bad);sync(bad);assert.throws(()=>validateReleasedIntegrationReplay(bad),reason);}
 const eventsOnly=structuredClone(vector);eventsOnly.events[0].data.name='events-only forgery';assert.throws(()=>validateReleasedIntegrationReplay(eventsOnly),/events derived from actual stdout/);
 const foreign=structuredClone(vector);foreign.rawStdout=foreign.rawStdout.replace(root+'/'+file,'/tmp/foreign.test.ts');assert.throws(()=>validateReleasedIntegrationReplay(foreign),/exact raw event root/);
 const extraOutput=structuredClone(vector);extraOutput.rawStdout+='\n';assert.throws(()=>validateReleasedIntegrationReplay(extraOutput),SyntaxError,'no raw output line is silently discarded');
});


it('terminates a real isolated leader and descendant at the bounded timeout and poisons uncertain runners',async()=>{
 assert.equal(IMPORT_REPLAY_MAX_MS,20*60*1000);
 const directory=mkdtempSync(join(tmpdir(),'vertsai-replay-timeout-'));
 const code=`const {spawn}=require('node:child_process'); const c=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'inherit'}); console.log(JSON.stringify({leader:process.pid,descendant:c.pid})); setInterval(()=>{},1000);`;
 try{
  const result=await executeIsolatedReplayProcess(['-e',code],directory,750);
  assert.match(result.failure??'',/bounded operational timeout/);assert.equal(result.stopped,true);assert.notEqual(result.exitCode,0);assert.equal(result.stderr.length,0);
  const ids=JSON.parse(result.stdout.toString().trim()) as {leader:number;descendant:number};
  for(const pid of [ids.leader,ids.descendant]){assert.ok(Number.isSafeInteger(pid)&&pid>0);assert.throws(()=>process.kill(pid,0),error=>(error as NodeJS.ErrnoException).code==='ESRCH');}
 }finally{rmSync(directory,{recursive:true,force:true});}
 const guard=new IntegrationReplayGuard();guard.enter();assert.throws(()=>guard.enter(),/one child/);guard.finish(true);guard.enter();guard.finish(false);assert.throws(()=>guard.enter(),/restart process/);guard.finish(true);assert.throws(()=>guard.enter(),/restart process/);
 await assert.rejects(executeIsolatedReplayProcess(['-e',''],directory,IMPORT_REPLAY_MAX_MS+1),/bounded timeout/);
});

it('v5: seal script refuses a dirty tree (stray untracked file) before inventory or seal',()=>{
 const repo=mkdtempSync(join(tmpdir(),'vertsai-seal-clean-'));
 try{
  const git=(...args:string[])=>{const r=spawnSync('git',args,{cwd:repo,encoding:'utf8'});assert.equal(r.status,0,r.stderr);return r.stdout;};
  git('init','-q');git('-c','user.email=t@t','-c','user.name=t','commit','-q','--allow-empty','-m','base');
  const probe=`import importlib.util,sys\nfrom pathlib import Path\nspec=importlib.util.spec_from_file_location('seal',${JSON.stringify(join(process.cwd(),'scripts/import-integration-successor.py'))})\nm=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)\nprint(m.assert_clean(Path(sys.argv[1])))`;
  const run=()=>spawnSync('python3',['-c',probe,repo],{encoding:'utf8'});
  const clean=run();assert.equal(clean.status,0,clean.stderr);assert.match(clean.stdout.trim(),/^[0-9a-f]{40}$/,'clean tree returns HEAD sha');
  mkdirSync(join(repo,'nested'));writeFileSync(join(repo,'nested','stray.ts'),'x');
  const dirty=run();assert.notEqual(dirty.status,0);assert.match(dirty.stderr,/dirty tree: .*nested\/stray\.ts/);
  const source=readFileSync('scripts/import-integration-successor.py','utf8');const main=source.slice(source.indexOf('def main():'));
  assert.match(main,/^def main\(\):\n parser=[^\n]*\n head=assert_clean\(ROOT\)\n/,'clean check runs first in main, for both inventory and seal');
  assert.match(source,/reviewed=dict\(version=1,baseCommit=BASE,headCommit=head,files=files\)/,'inventory records HEAD');
 }finally{rmSync(repo,{recursive:true,force:true});}
});
it('v6: seal script refuses gitignored files outside the allowlist (.env, coverage/x) and accepts allowlisted ignored output',()=>{
 const repo=mkdtempSync(join(tmpdir(),'vertsai-seal-ignored-'));
 try{
  const git=(...args:string[])=>{const r=spawnSync('git',args,{cwd:repo,encoding:'utf8'});assert.equal(r.status,0,r.stderr);return r.stdout;};
  git('init','-q');writeFileSync(join(repo,'.gitignore'),'/node_modules\n/.next/\nnext-env.d.ts\n*.tsbuildinfo\n/.agent/**/history/*.json.gz\n.env\n/coverage/\n');
  git('add','.gitignore');git('-c','user.email=t@t','-c','user.name=t','commit','-q','-m','base');
  const probe=`import importlib.util,sys\nfrom pathlib import Path\nspec=importlib.util.spec_from_file_location('seal',${JSON.stringify(join(process.cwd(),'scripts/import-integration-successor.py'))})\nm=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)\nprint(m.assert_clean(Path(sys.argv[1])))`;
  const run=()=>spawnSync('python3',['-c',probe,repo],{encoding:'utf8'});
  for(const [dir,file] of [['node_modules','x/index.js'],['.next','types/routes.d.ts'],['.agent/release-change-successor/history','pre-release-head.json.gz'],['.','next-env.d.ts'],['.','tsconfig.tsbuildinfo']] as const){mkdirSync(join(repo,dir,file,'..'),{recursive:true});writeFileSync(join(repo,dir,file),'x');}
  const realDir=run();assert.equal(realDir.status,0,realDir.stderr);assert.match(realDir.stdout.trim(),/^[0-9a-f]{40}$/,'real-directory node_modules/ is allowlisted');
  const deps=mkdtempSync(join(tmpdir(),'vertsai-seal-deps-'));rmSync(join(repo,'node_modules'),{recursive:true,force:true});symlinkSync(deps,join(repo,'node_modules'),'dir');
  const allowed=run();rmSync(deps,{recursive:true,force:true});assert.equal(allowed.status,0,allowed.stderr);assert.match(allowed.stdout.trim(),/^[0-9a-f]{40}$/);
  writeFileSync(join(repo,'.env'),'SECRET=x');
  const env=run();assert.notEqual(env.status,0);assert.match(env.stderr,/ignored file outside allowlist: \.env/);rmSync(join(repo,'.env'));
  mkdirSync(join(repo,'coverage'));writeFileSync(join(repo,'coverage','x'),'x');
  const coverage=run();assert.notEqual(coverage.status,0);assert.match(coverage.stderr,/ignored file outside allowlist: coverage\//);
 }finally{rmSync(repo,{recursive:true,force:true});}
});
it('v6: pending allowance is closed (any entry refused) and a duplicate JSON key fails only on canonical authority bytes',()=>{
 const base=structuredClone(IMPORT_INTEGRATION_PINS),row={path:'tests/import-tradovate-demo-trade.test.ts',status:'pending-acceptance' as const,reason:'x'};
 for(const path of [row.path,'./'+row.path,'tests/../'+row.path,row.path.replace('tradovate','Tradovate')])assert.throws(()=>validatePending(process.cwd(),{...base,pendingAcceptance:[{...row,path}]},{}),/pending: exact acceptance list/);
 assert.throws(()=>validatePending(process.cwd(),{...base,pendingAcceptance:[row,row]},{}),/pending: exact acceptance list/);
 const path='.agent/import-integration-successor/AUTHORITY.json',text=readFileSync(path,'utf8'),dup=text.replace('"version": 1,','"version": 1,\n  "version": 1,');
 assert.notEqual(dup,text);assert.throws(()=>validateCurrentImportIntegration(process.cwd(),{read:name=>name===path?Buffer.from(dup):undefined}),error=>error instanceof Error&&error.message==='.agent/import-integration-successor/AUTHORITY.json: canonical authority bytes');
 assert.doesNotThrow(()=>validatePending(process.cwd(),base,{}),'the empty allowance is accepted');
});
