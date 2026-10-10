import {test} from "node:test";
test('W1.05 frozen Phase3 exact128 baseline and exact allowlist Phase4 supersessions/new candidate hashes',async () => {
 const {runOriginalHistoricalHashGuard}=await import("./helpers/trades-checkpoint-history.ts");
 await runOriginalHistoricalHashGuard({id:"W1.05"});
});
