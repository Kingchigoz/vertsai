export interface ImportPollingEnvironment {now():number;setTimer(callback:()=>void,milliseconds:number):unknown;clearTimer(handle:unknown):void;visible():boolean;online():boolean}
/** Read-only scheduler. Its only injected operation is a bounded progress read. */
export class ImportJobPolling {
 private timer:unknown=null;private generation=0;private active=false;private pending=false;private failures=0;private failureSince:number|null=null;
 private readonly read:()=>Promise<boolean>;private readonly eligible:()=>boolean;private readonly env:ImportPollingEnvironment;
 constructor(read:()=>Promise<boolean>,eligible:()=>boolean,env:ImportPollingEnvironment){this.read=read;this.eligible=eligible;this.env=env;}
 start(){this.stop();this.active=true;this.schedule(5000);}
 stop(){this.generation++;this.active=false;if(this.timer!==null)this.env.clearTimer(this.timer);this.timer=null;}
 private allowed(){return this.active&&this.eligible()&&this.env.visible()&&this.env.online();}
 private schedule(ms:number){if(!this.allowed())return;const generation=this.generation;this.timer=this.env.setTimer(()=>{this.timer=null;void this.tick(generation);},ms);}
 private async tick(generation:number){if(generation!==this.generation||!this.allowed()||this.failureSince!==null&&this.env.now()-this.failureSince>=300_000)return;if(this.pending){this.schedule(5000);return;}this.pending=true;
  try{const success=await this.read();if(generation!==this.generation)return;if(success){this.failures=0;this.failureSince=null;}else this.failed();}catch{if(generation===this.generation)this.failed();}finally{this.pending=false;}
  if(generation!==this.generation||!this.allowed()||this.failureSince!==null&&this.env.now()-this.failureSince>=300_000)return;
  this.schedule(this.failures?[10000,20000,40000,60000][Math.min(3,this.failures-1)]!:5000);
 }
 private failed(){this.failures++;this.failureSince??=this.env.now();}
 environmentChanged(){if(this.timer!==null)this.env.clearTimer(this.timer);this.timer=null;if(this.allowed()&&!this.pending)void this.tick(this.generation);}
 manualRefresh(){this.failures=0;this.failureSince=null;this.environmentChanged();}
}
