import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {describe,it} from "node:test";
import {runInNewContext} from "node:vm";
import ts from "typescript";
import * as coach from "../lib/coach.ts";
import * as facts from "../lib/coach-facts.ts";
import * as room from "../lib/coach-room.ts";
import * as money from "../lib/trading/money.ts";
import * as tradingDay from "../lib/trading/trading-day.ts";
import * as intent from "../lib/coach-journal-intent.ts";
import * as memoryIntent from "../lib/coach-memory-intent.ts";
import {runCoachReply} from "../lib/coach-reply.ts";
import {emptyTradeJournal,type TradeJournalView} from "../lib/trading/trade-journal.ts";
import type {TradingAccount} from "../lib/trading/accounts.ts";
import type {Trade} from "../lib/trading/trades.ts";
import type {Conversation} from "../lib/coach-room.ts";

const QUESTION="Review my MSFT trade from Oct 8, 2026 in QA Insights (synthetic). Based on what I wrote in my journal for it, what went wrong and what should I do next time?";
const ID="manual-0c58f29d-56f0-4b6c-9a70-70867f72035b";
const profile:coach.CoachProfile={coachId:"male",preferredName:"QA",experience:"few-years",goal:"funded",focus:["exits"],style:"direct",rhythm:"end-of-day",note:null,completedAt:"2026-10-01T00:00:00Z",updatedAt:null};
const account={id:"qa",name:"QA Insights (synthetic)",capitalKind:"cash",currency:"USD",timezone:"America/New_York",status:"active"} as TradingAccount;
const trade=(over:Partial<Trade>={})=>({id:ID,accountId:"qa",symbol:"MSFT",direction:"long",status:"closed",quantity:"1",avgEntry:"100",avgExit:"101",openedAt:"2026-10-08T13:47:00Z",closedAt:"2026-10-08T14:00:00Z",tradingDay:"2026-10-08",netPnlMinor:100,feesTotalMinor:0,currency:"USD",market:"stocks",instrument:{market:"stocks"},setup:null,journal:{notes:"Forbidden legacy",reflection:"Forbidden reflection"},...over}) as Trade;
const FULL={...emptyTradeJournal(),preTrade:"Wait for confirmation",duringTrade:"I chased after the move",postTrade:"I ignored my planned stop",keyTakeaway:"Pause before clicking"};
function load<T>(path:string,modules:Record<string,unknown>):T {
 const exports={};const compiled=ts.transpileModule(readFileSync(path,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 runInNewContext(compiled,{exports,require:(name:string)=>{assert.ok(Object.hasOwn(modules,name),`closed test dependency ${name}`);return modules[name];},Date,Error,Map,Set,Promise,console:{error:()=>{},info:()=>{}},process:{env:{NODE_ENV:"test"}}});return exports as T;
}
function harness(options:{trades?:Trade[];accounts?:TradingAccount[];journal?:TradeJournalView;uid?:string|null;failure?:Error;memoryClear?:boolean;refuse?:boolean;pending?:(id:string)=>Promise<TradeJournalView>}={}) {
 const trades=options.trades??[trade()],accounts=options.accounts??[account],reads:{uid:string;id:string;parent:Trade}[]=[],queries:Record<string,unknown>[]=[],prompts:string[]=[];
 let journal=options.journal??FULL,conversation:Conversation|null=null,sequence=0,settled:string|null=null;
 const owned=(uid:string)=>uid==="owner";
 const modules:Record<string,unknown>={"server-only":{},"@/lib/coach":coach,"@/lib/coach-facts":facts,"@/lib/coach-room":room,"@/lib/coach-journal-intent":intent,"@/lib/coach-memory-intent":memoryIntent,"@/lib/trading/money":money,"@/lib/trading/trading-day":tradingDay,"@/lib/firestore/admin":{getAdminDb:()=>assert.fail("no direct database port")},"@/lib/firestore/accounts":{listAccounts:async(uid:string)=>owned(uid)?accounts:[]},"@/lib/firestore/trades":{getTrade:async(uid:string,id:string)=>owned(uid)?trades.find(t=>t.id===id)??null:null,listTrades:async(uid:string,q:Record<string,unknown>)=>{queries.push({...q});return owned(uid)?trades.filter(t=>(!q.accountId||t.accountId===q.accountId)&&(!q.fromTradingDay||t.tradingDay>=String(q.fromTradingDay))&&(!q.toTradingDay||t.tradingDay<=String(q.toTradingDay))).slice(0,Number(q.limit)):[];}},"@/lib/firestore/trade-journals":{getTradeJournal:async(uid:string,id:string,parent:Trade)=>{assert.equal(uid,"owner");assert.equal(parent,trades.find(t=>t.id===id));reads.push({uid,id,parent});if(options.failure)throw options.failure;if(options.pending)return options.pending(id);return journal;}},"@/lib/firestore/reviews":{getReview:async()=>null},"@/lib/firestore/setups":{getSetup:async()=>null,listSetups:async()=>[]},"@/lib/firestore/coach-handoff":{resolveHandoff:async()=>null,handoffSheet:()=>assert.fail("no handoff")}};
 const context=load<typeof import("../lib/firestore/coach-context.ts")>("lib/firestore/coach-context.ts",modules);
 class Redirect extends Error {readonly href:string;constructor(href:string){super(href);this.href=href;}}
 const getConversation=async(uid:string)=>owned(uid)?conversation:null;
 const newMessage=(role:"trader"|"coach",origin:room.MessageOrigin,text:string)=>({id:`message${++sequence}`,role,origin,text,at:"2026-10-09T00:00:00Z"});
 const repository={getConversation,newMessage,findConversation:async()=>null,createConversation:async(uid:string,input:Partial<Conversation>)=>{assert.equal(uid,"owner");conversation={id:"conversation1",createdAt:"2026-10-09T00:00:00Z",updatedAt:"2026-10-09T00:00:00Z",factsAt:"2026-10-09T00:00:00Z",...input} as Conversation;return conversation.id;},appendMessages:async(uid:string,_id:string,count:number,messages:room.CoachMessage[])=>{assert.equal(uid,"owner");assert.equal(count,conversation!.messages.length);conversation={...conversation!,messages:[...conversation!.messages,...messages]};return conversation;},listActiveCommitments:async()=>[],repliesToday:async()=>0,countReply:async()=>{},reserveReply:async()=>options.refuse?{kind:"in-progress",conversation}:{kind:"reserved",conversation,attempt:{id:`attempt${++sequence}`}},settleReplyAttempt:async(_uid:string,_id:string,_attempt:string,_status:string,reason:string)=>{settled=reason;},completeReply:async(_uid:string,_id:string,_attempt:string,text:string)=>{conversation={...conversation!,messages:[...conversation!.messages,newMessage("coach","model",text)]};return {kind:"stored",conversation};},ConversationChangedError:class extends Error{},ConversationFullError:class extends Error{},ReplyInProgressError:class extends Error{},CommitmentLimitError:class extends Error{}};
 const actions=load<typeof import("../app/app/ai-coach/conversation-actions.ts")>("app/app/ai-coach/conversation-actions.ts",{"next/cache":{revalidatePath:()=>{}},"next/navigation":{redirect:(href:string)=>{throw new Redirect(href);},unstable_rethrow:(error:unknown)=>{if(error instanceof Redirect)throw error;}},"@/lib/auth/session":{getSessionUser:async()=>options.uid===null?null:{uid:options.uid??"owner"}},"@/lib/billing/access":{paidAccessRefusal:async()=>null},"@/lib/coach":coach,"@/lib/coach-room":room,"@/lib/coach-reply":{runCoachReply},"@/lib/firestore/coach":{getCoachProfile:async()=>profile},"@/lib/firestore/coach-context":context,"@/lib/firestore/coach-finance":{financeForReply:async(_uid:string,c:Conversation)=>c},"@/lib/firestore/coach-memory":{memoryForReply:async(_uid:string,c:Conversation)=>options.memoryClear?{...c,facts:null,factsAt:null}:c},"@/lib/coach-provider":{DAILY_REPLY_LIMIT:100,coachModelConfigured:()=>true,verifyCoachAppCheck:async()=>true,dispatchCoachPrompt:async(prompt:{system:string})=>{prompts.push(prompt.system);return {candidates:[{content:{parts:[{text:"What would help you pause?"}]},finishReason:"STOP"}]};}},"@/lib/firestore/coach-conversations":repository});
 return {actions,context,reads,queries,prompts,get conversation(){return conversation;},get settled(){return settled;},setJournal:(entry:TradeJournalView)=>{journal=entry;},setConversation:(c:Conversation)=>{conversation=c;},start:async(text=QUESTION)=>{const form=new FormData();form.set("kind","open");form.set("message",text);form.set("appCheckToken","token");await assert.rejects(()=>actions.startConversationAction({error:null},form),(error:unknown)=>error instanceof Redirect&&error.href==="/app/ai-coach/conversations/conversation1");}};
}


function subjectConversation(text: string): Conversation {
 return {id:"conversation1",coachId:"male",subject:{kind:"trade",tradeId:ID},facts:null,factsAt:null,accountScope:{kind:"account",basis:"trade",account:{id:"qa",name:account.name}},messages:[{id:"owed",role:"trader",origin:"trader",text,at:"2026-10-09T00:00:00Z"}]} as Conversation;
}
describe("R4 deictic Journal references reuse the validated owned subject",()=>{
 for(const prefix of ["for","my","review"])for(const deictic of ["this","that","same","ThIs","THAT","SAME"])it(`${prefix} ${deictic} trade is a reference, not an explicit identity`,async()=>{
  const text=`Based on my journal ${prefix} ${deictic} trade, what should I change?`;
  assert.equal(intent.hasJournalIdentityClues(text,"2026-10-09",[account]),false);
  assert.equal(intent.mayNameJournalTrade(text,"2026-10-09"),false);
  assert.equal(intent.namedJournalIntent(text,"2026-10-09",[account]),null);
  const h=harness();h.setConversation(subjectConversation(text));await h.actions.requestReplyAction("conversation1",null,"token");
  assert.equal(h.reads.length,1);assert.equal(h.reads[0].parent.id,ID);assert.equal(h.reads[0].uid,"owner");assert.deepEqual(h.queries,[]);assert.match(h.prompts[0],/I chased after the move/);assert.doesNotMatch(h.prompts[0],/identity is incomplete|Journal was not loaded|Forbidden legacy/);
 });
 for(const [label,entry,expected] of [["full",FULL,"I chased after the move"],["partial",{...emptyTradeJournal(),postTrade:"Only my reflection"},"Only my reflection"],["loaded empty",emptyTradeJournal(),"No journal entry for this trade yet"]] as const)it(`deictic subject reply uses ${label} current Journal`,async()=>{
  const h=harness({journal:entry});h.setConversation(subjectConversation("Based on my journal for this trade, what should I change?"));await h.actions.requestReplyAction("conversation1",null,"token");assert.ok(h.prompts[0].includes(expected));assert.equal(h.reads.length,1);assert.deepEqual(h.queries,[]);assert.doesNotMatch(h.prompts[0],/Journal was not loaded/);
 });
 it("send and retry reread subject Journal without mutating opening facts",async()=>{
  const h=harness(),c=subjectConversation("Based on my journal for this trade, what should I change?");c.facts={headline:"Opening snapshot",sections:[],gaps:[]};h.setConversation(c);const before=JSON.stringify(c.facts);
  await h.actions.requestReplyAction(c.id,null,"token");h.setJournal({...FULL,postTrade:"Fresh subject Journal for send"});await h.actions.sendMessageAction(c.id,h.conversation!.messages.length,"Based on my journal for THAT TRADE, what should I change?","token");assert.match(h.prompts[1],/Fresh subject Journal for send/);assert.doesNotMatch(h.prompts[1],/I ignored my planned stop/);
  h.setJournal({...FULL,postTrade:"Fresh subject Journal for retry"});h.setConversation({...h.conversation!,messages:[...h.conversation!.messages,{id:"owed-again",role:"trader",origin:"trader",text:"Based on my journal for same trade, what should I change?",at:"2026-10-09T00:00:00Z"}]});await h.actions.requestReplyAction(c.id,"attempt-old","token");assert.match(h.prompts[2],/Fresh subject Journal for retry/);assert.doesNotMatch(h.prompts[2],/Fresh subject Journal for send/);assert.equal(JSON.stringify(h.conversation!.facts),before);assert.equal(h.reads.length,3);assert.deepEqual(h.queries,[]);
 });
 it("deictic references without a subject or complete prior identity remain unresolved",async()=>{
  const h=harness();const c=subjectConversation("Based on my journal for this trade, what should I change?");c.subject={kind:"open"};h.setConversation(c);await h.actions.requestReplyAction(c.id,null,"token");assert.equal(h.reads.length,0);assert.deepEqual(h.queries,[]);assert.match(h.prompts[0],/Journal was not loaded/);assert.doesNotMatch(h.prompts[0],/No journal entry|I chased/);
 });
 for(const text of ["Based on my journal for MSFT trade", "Based on my journal for NVDA! trade", "Based on my journal for this trade on Oct 8, 2026", "Based on my journal for this trade in Other Account", "Based on my journal for this trade for the ghost account", "Based on my journal for $THIS trade", "Based on my journal for NASDAQ:THIS trade"])it(`explicit clue prevents silent subject fallback: ${text}`,async()=>{
  const other={...account,id:"other",name:"Other Account"},h=harness({accounts:[account,other]});assert.equal(intent.hasJournalIdentityClues(text,"2026-10-09",[account,other]),true);h.setConversation(subjectConversation(text));await h.actions.requestReplyAction("conversation1",null,"token");assert.equal(h.reads.length,0);assert.match(h.prompts[0],/Journal was not loaded/);assert.doesNotMatch(h.prompts[0],/No journal entry|I chased/);
 });
 it("complete explicit other trade still resolves by account, symbol and bounded day",async()=>{
  const h=harness({trades:[trade(),trade({id:"other-owned",symbol:"NVDA"})]});h.setConversation(subjectConversation(QUESTION.replace("MSFT","NVDA")));await h.actions.requestReplyAction("conversation1",null,"token");assert.equal(h.reads.length,1);assert.equal(h.reads[0].id,"other-owned");assert.deepEqual(h.queries,[{accountId:"qa",fromTradingDay:"2026-10-08",toTradingDay:"2026-10-08",limit:21}]);
 });
 it("subject ownership, account membership and scope still gate Journal reads",async()=>{
  for(const options of [{trades:[]},{accounts:[]},{trades:[trade({accountId:"other"})]},{uid:"intruder"}]){const h=harness(options),evidence=await h.context.journalForReply(options.uid??"owner",subjectConversation("Based on my journal for this trade"));assert.equal(h.reads.length,0);assert.ok(evidence!.sheet.gaps.some(gap=>gap.includes("Journal was not loaded")));assert.ok(!evidence!.sheet.gaps.some(gap=>gap.includes("No journal entry")));}
 });
 it("refused reply reservations and failed Journal storage never dispatch a Journal claim",async()=>{
  for(const options of [{refuse:true},{failure:new Error("storage unavailable")}]){const h=harness(options);h.setConversation(subjectConversation("Based on my journal for this trade"));const result=await h.actions.requestReplyAction("conversation1",null,"token");assert.equal(h.prompts.length,0);assert.equal(h.reads.length,options.refuse?0:1);if(!options.refuse){assert.equal(result.ok&&result.problem,"failed");assert.equal(h.settled,"unavailable");}}
 });

 it("owned subject on a listed account cannot cross the conversation's different listed account scope",async()=>{
  const other={...account,id:"other",name:"Other Account"},h=harness({accounts:[account,other]}),c=subjectConversation("Based on my journal for this trade");c.accountScope={kind:"account",basis:"trade",account:{id:other.id,name:other.name}};h.setConversation(c);await h.actions.requestReplyAction(c.id,null,"token");assert.equal(h.reads.length,0);assert.deepEqual(h.queries,[]);assert.match(h.prompts[0],/Journal was not loaded/);assert.doesNotMatch(h.prompts[0],/I chased|No journal entry/);
 });
 for(const symbol of ["$THIS","$ThIs","NASDAQ:THIS","NASDAQ:ThIs"])it(`complete explicit ${symbol} resolves the other matching owned trade rather than the deictic subject`,async()=>{
  const actualSymbol=symbol.replace(/^\$/u,""),h=harness({trades:[trade(),trade({id:"explicit-owned",symbol:actualSymbol})]}),text=QUESTION.replace("MSFT",symbol);assert.equal(intent.hasJournalIdentityClues(text,"2026-10-09",[account]),true);assert.deepEqual(intent.namedJournalIntent(text,"2026-10-09",[account]),{symbol:actualSymbol.toUpperCase(),tradingDay:"2026-10-08"});h.setConversation(subjectConversation(text));await h.actions.requestReplyAction("conversation1",null,"token");assert.equal(h.reads.length,1);assert.equal(h.reads[0].id,"explicit-owned");assert.equal(h.reads[0].parent.symbol,actualSymbol);assert.deepEqual(h.queries,[{accountId:"qa",fromTradingDay:"2026-10-08",toTradingDay:"2026-10-08",limit:21}]);assert.match(h.prompts[0],/I chased after the move/);
 });
 it("a deictic follow-up without a subject can resolve a complete earlier trader identity within the existing bound",async()=>{
  const h=harness(),c=subjectConversation("Based on my journal for this trade");c.subject={kind:"open"};c.messages=[{id:"earlier",role:"trader",origin:"trader",text:QUESTION,at:"2026-10-09T00:00:00Z"},{id:"coach",role:"coach",origin:"model",text:"Earlier answer",at:"2026-10-09T00:00:00Z"},...c.messages];h.setConversation(c);await h.actions.requestReplyAction(c.id,null,"token");assert.equal(h.reads.length,1);assert.equal(h.reads[0].id,ID);assert.deepEqual(h.queries,[{accountId:"qa",fromTradingDay:"2026-10-08",toTradingDay:"2026-10-08",limit:21}]);assert.match(h.prompts[0],/I chased/);
 });

 for(const date of ["2026-02-30","Oct 32, 2026","2026-13-08","oCt 32, 2026","32 OCTober 2026","30 february","Feb 29, 2026","31st of April 2026"])it(`rejected explicit date ${date} blocks subject Journal fallback`,async()=>{
  const text=`Based on my journal for this trade on ${date}`,h=harness();assert.equal(intent.hasJournalIdentityClues(text,"2026-10-09",[]),true);assert.equal(intent.namedJournalIntent(text,"2026-10-09",[account]),null);h.setConversation(subjectConversation(text));await h.actions.requestReplyAction("conversation1",null,"token");assert.equal(h.reads.length,0);assert.deepEqual(h.queries,[]);assert.match(h.prompts[0],/identity is incomplete.*Journal was not loaded/);assert.doesNotMatch(h.prompts[0],/I chased|No journal entry/);
 });
 for(const date of ["2026-02-30","Oct 32, 2026","2026-13-08"])it(`valid day plus rejected ${date} remains ambiguous and never reads`,async()=>{
  const text=`${QUESTION} Also on ${date}.`,h=harness();assert.equal(intent.hasJournalIdentityClues(text,"2026-10-09",[account]),true);assert.equal(intent.namedJournalIntent(text,"2026-10-09",[account]),null);h.setConversation(subjectConversation(text));await h.actions.requestReplyAction("conversation1",null,"token");assert.equal(h.reads.length,0);assert.deepEqual(h.queries,[]);assert.match(h.prompts[0],/Journal was not loaded/);assert.doesNotMatch(h.prompts[0],/I chased|No journal entry/);
 });
 for(const symbol of ["NASDAQ:THIS","nasdaq:THIS","foo.THIS","nasdaq:this","NaSdAq:ThIs","foo.this","foo/THIS","foo_THIS","foo-THIS","$NASDAQ:THIS","$nasdaq:this","$NaSdAq:ThIs","foo.ThAt","nasdaq:same"])it(`prefixless qualified ${symbol} never becomes a prefix, suffix or subject trade`,async()=>{
  for(const lead of ["about","for","my","review"])for(const reference of lead==="about"?[...(symbol.includes(":")||symbol.startsWith("$")?[symbol]:[]),`${symbol} trade`]:symbol.includes(":")||symbol.startsWith("$")?[symbol]:[])for(const suffix of ["",` on Oct 8, 2026 in ${account.name}`]){const text=`Based on my journal ${lead} ${reference}${suffix}`,h=harness({trades:[trade(),trade({id:"prefix-owned",symbol:"NASDAQ"}),trade({id:"suffix-owned",symbol:"THIS"})]});assert.equal(intent.hasJournalIdentityClues(text,"2026-10-09",[]),true);assert.equal(intent.namedJournalIntent(text,"2026-10-09",[account]),null);h.setConversation(subjectConversation(text));await h.actions.requestReplyAction("conversation1",null,"token");assert.equal(h.reads.length,0);assert.deepEqual(h.queries,[]);assert.match(h.prompts[0],/Journal was not loaded/);assert.doesNotMatch(h.prompts[0],/I chased|No journal entry/);}

 });
 for(const symbol of ["$THIS","$this","$ThIs"])it(`prefixless explicit ${symbol} preserves its complete dollar symbol identity`,async()=>{
  const text=`Based on my journal about ${symbol} trade on Oct 8, 2026 in ${account.name}`,h=harness({trades:[trade(),trade({id:"dollar-owned",symbol:"THIS"})]});assert.equal(intent.hasJournalIdentityClues(text,"2026-10-09",[account]),true);assert.deepEqual(intent.namedJournalIntent(text,"2026-10-09",[account]),{symbol:"THIS",tradingDay:"2026-10-08"});h.setConversation(subjectConversation(text));await h.actions.requestReplyAction("conversation1",null,"token");assert.equal(h.reads.length,1);assert.equal(h.reads[0].id,"dollar-owned");assert.deepEqual(h.queries,[{accountId:"qa",fromTradingDay:"2026-10-08",toTradingDay:"2026-10-08",limit:21}]);assert.match(h.prompts[0],/I chased/);
 });
 for(const date of ["oct 8, 2026","8 oCtober 2026","2026-10-08"])it(`valid explicit date ${date} keeps existing bounded named resolution`,async()=>{
  const text=`Based on my journal for MSFT trade on ${date} in ${account.name}`,h=harness();assert.equal(intent.hasJournalIdentityClues(text,"2026-10-09",[account]),true);assert.deepEqual(intent.namedJournalIntent(text,"2026-10-09",[account]),{symbol:"MSFT",tradingDay:"2026-10-08"});h.setConversation(subjectConversation(text));await h.actions.requestReplyAction("conversation1",null,"token");assert.equal(h.reads.length,1);assert.equal(h.reads[0].id,ID);assert.deepEqual(h.queries,[{accountId:"qa",fromTradingDay:"2026-10-08",toTradingDay:"2026-10-08",limit:21}]);
 });
 it("a rejected latest date without a subject blocks an older complete trader identity",async()=>{
  const h=harness(),c=subjectConversation("Based on my journal for this trade on 2026-02-30");c.subject={kind:"open"};c.messages=[{id:"earlier",role:"trader",origin:"trader",text:QUESTION,at:"2026-10-09T00:00:00Z"},...c.messages];h.setConversation(c);await h.actions.requestReplyAction(c.id,null,"token");assert.equal(h.reads.length,0);assert.deepEqual(h.queries,[]);assert.match(h.prompts[0],/Journal was not loaded/);assert.doesNotMatch(h.prompts[0],/I chased|No journal entry/);
 });

 it("about a clock time retains a bare deictic subject reference rather than inventing a qualified symbol",async()=>{
  const text="Based on my journal for this trade, what about 14:30?",h=harness();assert.equal(intent.hasJournalIdentityClues(text,"2026-10-09",[]),false);h.setConversation(subjectConversation(text));await h.actions.requestReplyAction("conversation1",null,"token");assert.equal(h.reads.length,1);assert.equal(h.reads[0].id,ID);assert.deepEqual(h.queries,[]);assert.match(h.prompts[0],/I chased/);
 });

 for(const clause of ["on 2026-2-30","on 10/08/2026","on 32/10/2026","on 2026-10","on10/08/2026","from 10/08/2026","since 10/08/2026","between 10/08/2026 and 11/08/2026"])it(`unsupported numeric date clause ${clause} refuses identity without interpreting a date`,async()=>{
  const text=`Based on my journal for this trade ${clause}`,h=harness();assert.equal(intent.hasJournalIdentityClues(text,"2026-10-09",[]),true);assert.equal(intent.namedJournalIntent(text,"2026-10-09",[account]),null);h.setConversation(subjectConversation(text));await h.actions.requestReplyAction("conversation1",null,"token");assert.equal(h.reads.length,0);assert.deepEqual(h.queries,[]);assert.match(h.prompts[0],/Journal was not loaded/);assert.doesNotMatch(h.prompts[0],/I chased|No journal entry/);
 });
 for(const clause of ["on 2026-2-30","from 10/08/2026","to 2026-10","until 32/10/2026"])it(`valid named day with unsupported numeric clause ${clause} remains unresolved`,async()=>{
  const text=`${QUESTION} Also ${clause}.`,h=harness();assert.equal(intent.hasJournalIdentityClues(text,"2026-10-09",[account]),true);assert.equal(intent.namedJournalIntent(text,"2026-10-09",[account]),null);h.setConversation(subjectConversation(text));await h.actions.requestReplyAction("conversation1",null,"token");assert.equal(h.reads.length,0);assert.deepEqual(h.queries,[]);assert.match(h.prompts[0],/Journal was not loaded/);assert.doesNotMatch(h.prompts[0],/I chased|No journal entry/);
 });
 it("ordinary stop-price prose without date separators still uses the owned deictic subject",async()=>{
  const text="Based on my journal for this trade, I moved my stop from 10 to 11. What should I change?",h=harness();assert.equal(intent.hasJournalIdentityClues(text,"2026-10-09",[]),false);h.setConversation(subjectConversation(text));await h.actions.requestReplyAction("conversation1",null,"token");assert.equal(h.reads.length,1);assert.equal(h.reads[0].id,ID);assert.deepEqual(h.queries,[]);assert.match(h.prompts[0],/I chased/);
 });

 for(const phrase of ["what should I change about risk-reward?","what should I change about pre-trade planning?","what should I change about stop-loss?","I scaled from 1/2 size to 3/4 size.","the price moved from 10-11.","the price moved from 1000-2000."])it(`ordinary Journal prose keeps the owned subject: ${phrase}`,async()=>{
  const text=`Based on my journal for this trade, ${phrase}`,h=harness();assert.equal(intent.hasJournalIdentityClues(text,"2026-10-09",[]),false);h.setConversation(subjectConversation(text));await h.actions.requestReplyAction("conversation1",null,"token");assert.equal(h.reads.length,1);assert.equal(h.reads[0].id,ID);assert.deepEqual(h.queries,[]);assert.match(h.prompts[0],/I chased after the move/);assert.doesNotMatch(h.prompts[0],/Journal was not loaded/);
 });
 it("a pre-trade Journal field reference remains ordinary prose",async()=>{
  const text="Based on my pre-trade journal for this trade, what should I change?",h=harness();assert.equal(intent.hasJournalIdentityClues(text,"2026-10-09",[]),false);h.setConversation(subjectConversation(text));await h.actions.requestReplyAction("conversation1",null,"token");assert.equal(h.reads.length,1);assert.equal(h.reads[0].id,ID);assert.deepEqual(h.queries,[]);assert.match(h.prompts[0],/I chased/);
 });
 for(const lead of ["about my","for my"])it(`overlapping ${lead} lead-ins retain an explicit qualified identity without trade suffix`,async()=>{
  for(const suffix of ["",` on Oct 8, 2026 in ${account.name}`]){const text=`Based on my journal ${lead} nasdaq:this${suffix}`,h=harness({trades:[trade(),trade({id:"prefix-owned",symbol:"NASDAQ"}),trade({id:"suffix-owned",symbol:"THIS"})]});assert.equal(intent.hasJournalIdentityClues(text,"2026-10-09",[]),true);assert.equal(intent.namedJournalIntent(text,"2026-10-09",[account]),null);h.setConversation(subjectConversation(text));await h.actions.requestReplyAction("conversation1",null,"token");assert.equal(h.reads.length,0);assert.deepEqual(h.queries,[]);assert.match(h.prompts[0],/Journal was not loaded/);assert.doesNotMatch(h.prompts[0],/I chased|No journal entry/);}
 });
});
