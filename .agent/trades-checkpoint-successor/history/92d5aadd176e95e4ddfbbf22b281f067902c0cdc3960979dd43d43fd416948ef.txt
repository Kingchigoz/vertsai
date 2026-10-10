import {test} from "node:test";
test("F5-11.02 exact159 accepted union and closed base/addendum supersession chain preserve historical values and retired guards",async () => {
 const {runOriginalHistoricalHashGuard}=await import("./helpers/trades-checkpoint-history.ts");
 await runOriginalHistoricalHashGuard({id:"F5-11.02"});
});
