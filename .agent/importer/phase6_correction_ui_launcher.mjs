import { readFile, writeFile, mkdir, mkdtemp, symlink, copyFile, realpath } from "node:fs/promises";
import { resolve, dirname, relative } from "node:path";
import { spawn } from "node:child_process";
import {createHash} from "node:crypto";
import { fileURLToPath } from "node:url";
import ts from "typescript";
const root=resolve(dirname(fileURLToPath(import.meta.url)),"../.."), port=Number(process.argv[2]??process.env.IMPORT_PHASE_6_UI_FIXTURE_PORT??"4319");
if(!Number.isInteger(port)||port<1024||port>65535)throw new Error("Invalid fixture port");
const privateUi=new Set(["GenericTradeImport","ImportMappingEditor","ImportContextEditor","ImportConfirmationReview","ImportSourceInspection","ImportPreview","ImportSessionRecovery","ImportSavedMappings","ImportFields","ImportJobHistory","ImportSourceRetention","ImportEnrichment","ImportProviderPresets"].map(n=>`components/app/import/${n}.tsx`));
const browserFakes={};
const allowed=new Set(["tests/fixtures/import-phase-6-ui-preview.tsx",...privateUi,"components/app/import/import-job-polling.ts","components/ui/Button.tsx","components/ui/Checkbox.tsx","components/ui/Field.tsx","components/ui/SectionLabel.tsx","lib/cn.ts",...[
 "TradeEnrichmentHistory","TradeForm","TradeFinancialEvidence","FinancialCoverage","CalendarStats","CalendarMonthStats","AccountProPanels","AccountMicroCharts","coach/room/StartForm","insights/InsightsScreen","insights/InsightCharts"
].map(name=>`components/app/${name}.tsx`),...[
 "money","decimal","accounts","markets","instruments","local-time","timezone","timezones","trading-day","financial-knowledge","financial-coverage","trade-entry","trades","executions","trade-derivation","pnl-reconciliation","formatting","playbook","execution-language","onboarding","trade-request","evaluation-rules","finance-period","calendar","calendar-stats","account-analytics","account-days","external-ids","screenshots","performance"
].map(name=>`lib/trading/${name}.ts`),"lib/trade-draft.ts",...[
 "import-ui-state","import-ui-labels","contract-runtime","financial-observations","canonical","enrichment-contract"
].map(name=>`lib/trading/import/${name}.ts`),...[
 "view","types","directive","stats","handoff-ref","detectors/shared"
].map(name=>`lib/insights/${name}.ts`),"app/app/accounts/[accountId]/top-setups.ts",...Object.keys(browserFakes)]);
const visited=new Set();
async function graph(path){
  const name=relative(root,path);if(!allowed.has(name)||await realpath(path)!==path)throw new Error(`Unsafe fixture module: ${name}`);if(visited.has(name))return;visited.add(name);
  if(Object.hasOwn(browserFakes,name))return;
  const source=await readFile(path,"utf8"), ast=ts.createSourceFile(path,source,ts.ScriptTarget.Latest,true);
  function check(node){if(ts.isCallExpression(node)&&(node.expression.kind===ts.SyntaxKind.ImportKeyword||ts.isIdentifier(node.expression)&&node.expression.text==="require"))throw new Error(`Dynamic import denied: ${name}`);ts.forEachChild(node,check);}check(ast);
  for(const node of ast.statements){if(!ts.isImportDeclaration(node)&&!ts.isExportDeclaration(node)||!node.moduleSpecifier)continue;
    if(ts.isImportDeclaration(node)&&(node.importClause?.isTypeOnly||node.importClause&&!node.importClause.name&&node.importClause.namedBindings&&ts.isNamedImports(node.importClause.namedBindings)&&node.importClause.namedBindings.elements.every(e=>e.isTypeOnly))||ts.isExportDeclaration(node)&&node.isTypeOnly)continue;
    const spec=node.moduleSpecifier.text;if(["react","react/jsx-runtime","next/link","next/navigation","lucide-react"].includes(spec))continue;
    if(!spec.startsWith(".")&&!spec.startsWith("@/"))throw new Error(`External fixture dependency denied: ${spec}`);
    const base=spec.startsWith("@/")?resolve(root,spec.slice(2)):resolve(dirname(path),spec);let next;
    for(const candidate of [base,base+".tsx",base+".ts"]){try{await readFile(candidate);next=candidate;break;}catch{}}
    if(!next)throw new Error(`Unresolved fixture module: ${spec}`);await graph(next);
  }
}
await graph(resolve(root,"tests/fixtures/import-phase-6-ui-preview.tsx"));
const modelPath=process.argv[3];if(!modelPath||!modelPath.startsWith("/private/tmp/"))throw new Error("Private actual model required");const modelBytes=await readFile(modelPath);
const workspace=await mkdtemp("/private/tmp/vertsai-import-phase6-ui-");
for(const name of visited){await mkdir(dirname(resolve(workspace,name)),{recursive:true});if(Object.hasOwn(browserFakes,name))await writeFile(resolve(workspace,name),browserFakes[name]);else await copyFile(resolve(root,name),resolve(workspace,name));}
await symlink(resolve(root,"node_modules"),resolve(workspace,"node_modules"));await mkdir(resolve(workspace,"app"),{recursive:true});
await copyFile(resolve(root,"app/globals.css"),resolve(workspace,"app/globals.css"));
await writeFile(resolve(workspace,"app/layout.tsx"),'import "./globals.css";export default function Layout({children}:{children:React.ReactNode}){return <html lang="en"><body>{children}</body></html>}');
await copyFile(modelPath,resolve(workspace,"models.json"));
await writeFile(resolve(workspace,"app/page.tsx"),'import Preview from "../tests/fixtures/import-phase-6-ui-preview";import models from "../models.json";export default function Page(){return <Preview models={models as unknown as import("../tests/fixtures/import-phase-6-ui-preview").Phase6PreviewModels}/>;}');
await writeFile(resolve(workspace,"package.json"),JSON.stringify({private:true,dependencies:{next:"16.3.4",react:"19.2.8","react-dom":"19.2.8"},devDependencies:{typescript:"^5","@types/react":"^19","@types/node":"^20"}}));
await writeFile(resolve(workspace,"tsconfig.json"),JSON.stringify({compilerOptions:{target:"ES2022",lib:["dom","esnext"],module:"esnext",moduleResolution:"bundler",jsx:"react-jsx",esModuleInterop:true,allowImportingTsExtensions:true,skipLibCheck:true,baseUrl:".",paths:{"@/*":["./*"]},noEmit:true},include:["**/*.ts","**/*.tsx"]}));
await writeFile(resolve(workspace,"postcss.config.mjs"),'export default {plugins:{"@tailwindcss/postcss":{}}};');
await writeFile(resolve(workspace,"next.config.mjs"),`export default {devIndicators:false,outputFileTracingRoot:${JSON.stringify(workspace)}};`);
const runtimeHashes=Object.fromEntries(await Promise.all([...visited].filter(name=>!Object.hasOwn(browserFakes,name)).sort().map(async name=>[name,createHash("sha256").update(await readFile(resolve(root,name))).digest("hex")])));
const isolation={version:1,launcherPid:process.pid,workspace,url:`http://127.0.0.1:${port}`,modules:[...visited].filter(name=>!Object.hasOwn(browserFakes,name)).sort(),runtimeHashes,fixtureFakes:browserFakes,modelPath,modelSha256:createHash("sha256").update(modelBytes).digest("hex"),styleSha256:createHash("sha256").update(await readFile(resolve(root,"app/globals.css"))).digest("hex"),environment:"explicit safe allowlist, no production environment or credentials",serverGraph:"fixture-only generated app; no real actions/auth/Firebase/layout/data routes"};
await writeFile(resolve(root,".agent/importer/PHASE_6_CORRECTION_BROWSER_ISOLATION.json"),JSON.stringify(isolation,null,2)+"\n");
console.log(JSON.stringify({workspace,url:isolation.url,moduleCount:isolation.modules.length,isolation:".agent/importer/PHASE_6_CORRECTION_BROWSER_ISOLATION.json"}));
const child=spawn(process.execPath,[resolve(root,"node_modules/next/dist/bin/next"),"dev","--webpack","--hostname","127.0.0.1","--port",String(port)],{cwd:workspace,stdio:"inherit",env:{PATH:process.env.PATH,TMPDIR:"/private/tmp",NODE_ENV:"development",NEXT_TELEMETRY_DISABLED:"1",CI:"1"}});
for(const signal of ["SIGINT","SIGTERM"])process.on(signal,()=>child.kill(signal));child.on("exit",code=>{process.exitCode=code??1;});
