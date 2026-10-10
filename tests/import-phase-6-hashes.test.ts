import {test} from "node:test";
test("F6-10.01 immutable256 accepted union, exact53/29 authority and individual supersessions preserve every protected byte and ten retired guards",async () => {
 const {runOriginalHistoricalHashGuard}=await import("./helpers/trades-checkpoint-history.ts");
 await runOriginalHistoricalHashGuard({id:"F6-10.01"});
});
