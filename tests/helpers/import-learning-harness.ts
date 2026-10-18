import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {runInThisContext} from 'node:vm';
import * as crypto from 'node:crypto';
import ts from 'typescript';
import {phase6Harness} from './import-phase-6.ts';

/** Reuses the established optimistic transaction engine; no production SDK or network. */
export function importLearningHarness() {
  const h=phase6Harness(),root=process.cwd(),cache=new Map<string,unknown>();
  type Data=Record<string,unknown>;
  function ref(path:string,filters:readonly [string,string,unknown][]=[],take=Infinity,after:string|null=null) {
    const snapshot=(key:string)=>({id:key.split('/').at(-1)!,exists:h.store.has(key),data:()=>structuredClone(h.store.get(key)),ref:ref(key)});
    return {path,id:path.split('/').at(-1)!,collection:(name:string)=>ref(`${path}/${name}`),doc:(id:string)=>ref(`${path}/${id}`),
      where:(key:string,operator:string,value:unknown)=>ref(path,[...filters,[key,operator,value]],take,after),limit:(count:number)=>ref(path,filters,count,after),
      orderBy:(field:string)=>{assert.equal(field,'__name__');return ref(path,filters,take,after);},
      startAfter:(id:string)=>ref(path,filters,take,id),
      async get(){
        h.reads.push(path);
        if(path.split('/').length%2===0)return snapshot(path);
        const docs=[...h.store].filter(([key,value])=>dirname(key)===path&&(after===null||key.split('/').at(-1)!>after)&&filters.every(([field,operator,expected])=>{assert.equal(operator,'==');return value[field]===expected;})).sort(([left],[right])=>left<right?-1:left>right?1:0).slice(0,take).map(([key])=>snapshot(key));
        return {docs,size:docs.length,empty:docs.length===0};
      }};
  }
  const db={collection:(name:string)=>ref(name),runTransaction:<T>(work:(tx:FirebaseFirestore.Transaction)=>Promise<T>)=>h.readTransaction(work)};
  function load(name:string,parent=root):unknown {
    if(name==='server-only')return {};
    if(name==='node:crypto')return crypto;
    if(name==='firebase-admin/firestore')return {FieldPath:{documentId:()=> '__name__'},AggregateField:{count:()=>({kind:'count'}),sum:(field:string)=>({kind:'sum',field})}};
    const path=name.startsWith('@/')?resolve(root,name.slice(2)+'.ts'):resolve(parent,name.endsWith('.ts')?name:name+'.ts');
    assert.ok(path.startsWith(resolve(root,'lib')+'/'),`Unexpected learning dependency ${name}`);
    if(path===resolve(root,'lib/firestore/admin.ts'))return {getAdminDb:()=>db};
    if(path===resolve(root,'lib/firestore/coach-handoff.ts'))return {resolveHandoff(){assert.fail('Outside importer learning');},handoffSheet(){assert.fail('Outside importer learning');}};
    if(cache.has(path))return cache.get(path);
    const exports:Data={};cache.set(path,exports);
    const code=ts.transpileModule(readFileSync(path,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
    runInThisContext(`(function(exports,require){${code}\n})`,{filename:path})(exports,(next:string)=>load(next,dirname(path)));
    return exports;
  }
  return {...h,load,
    get platform(){return load('@/lib/firestore/import-platform') as typeof import('../../lib/firestore/import-platform.ts');},
  };
}

/** Unlike historical loaders, this does not replace the billing boundary with a no-op. */
export function loadLearningAction(path: string,dependencies: Record<string,unknown>) {
  const exports: Record<string,(...args:unknown[])=>Promise<unknown>>={};
  const code=ts.transpileModule(readFileSync(path,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
  runInThisContext(`(function(exports,require){${code}\n})`,{filename:path})(exports,(name:string)=>{assert.ok(Object.hasOwn(dependencies,name),`Unexpected action dependency ${name}`);return dependencies[name];});
  return exports;
}
