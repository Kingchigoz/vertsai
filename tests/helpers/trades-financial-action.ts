import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve, dirname, relative } from "node:path";
import { runInThisContext } from "node:vm";
import ts from "typescript";

/** Closed current Trades financial action loader; the frozen Phase 5 loader remains unchanged. */
export function loadCurrentFinancialEditAction(h:ReturnType<typeof import("./import-firestore.ts").importHarness>) {
  const root=process.cwd(),cache=new Map<string,unknown>(),native=createRequire(import.meta.url),revalidated:string[]=[];
  let signedIn=true;
  const forbidden=()=>{throw Error("Unrelated action boundary invoked");};
  // This storage port is used only for the origin anchor. Account/proof reads and
  // financial writes execute through the unchanged real repository harness.
  const db={collection:(name:string)=>{assert.equal(name,"users");return {doc:(uid:string)=>({collection:(child:string)=>{assert.equal(child,"trades");return {doc:(id:string)=>({get:async()=>{const path=`users/${uid}/trades/${id}`;h.reads.push(path);const data=h.store.get(path);return {id,exists:!!data,data:()=>structuredClone(data)};}})};}})};}};
  const mocks:Record<string,unknown>={"server-only":{},"firebase-admin/firestore":{FieldPath:{documentId:()=>"__name__"}},
    "next/cache":{revalidatePath:(path:string)=>revalidated.push(path)},"next/navigation":{redirect:(path:string)=>{throw Error("redirect:"+path);}},
    "@/lib/auth/session":{getSessionUser:async()=>signedIn?{uid:"owner"}:null},"@/lib/billing/access":{paidAccessRefusal:async()=>null},"@/lib/firestore/admin":{getAdminDb:()=>db},
    "@/lib/firestore/trades":h.trades,"@/lib/firestore/accounts":h.accounts,
    "@/lib/firestore/reviews":{MalformedReviewError:class extends Error{},ReviewConflictError:class extends Error{},ReviewTradeMissingError:class extends Error{},saveReview:forbidden},
    "@/lib/firestore/screenshots":{ScreenshotStorageError:class extends Error{},abandonScreenshotUpload:forbidden,deleteScreenshot:forbidden,finalizeScreenshotUpload:forbidden,purgeTradeScreenshots:forbidden,reserveScreenshotUpload:forbidden,signScreenshot:forbidden}};
  function load(name:string,parent=root):unknown {
    if(Object.hasOwn(mocks,name))return mocks[name];if(name.startsWith("node:"))return native(name);
    const base=name.startsWith("@/")?resolve(root,name.slice(2)):resolve(parent,name),path=[base,base+".ts"].find(p=>existsSync(p));assert.ok(path);
    const local=relative(root,path);assert.ok(["app/app/trades/actions.ts","lib/trades-navigation.ts","lib/firestore/trades-view.ts"].includes(local)||local.startsWith("lib/trading/"),`Unexpected successor dependency ${local}`);
    if(cache.has(path))return cache.get(path);const exports={};cache.set(path,exports);
    const code=ts.transpileModule(readFileSync(path,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
    runInThisContext(`(function(exports,require){${code}\n})`,{filename:path})(exports,(next:string)=>load(next,dirname(path)));return exports;
  }
  return {actions:load("@/app/app/trades/actions") as typeof import("../../app/app/trades/actions.ts"),origin:load("@/lib/firestore/trades-view") as typeof import("../../lib/firestore/trades-view.ts"),revalidated,signOut(){signedIn=false;}};
}
