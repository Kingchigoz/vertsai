// Run the exact historical guards and independent current successor in their named trees.
import { runOriginalHistoricalHashGuard } from "../tests/helpers/trades-checkpoint-history.ts";
import { validateCurrentTradesSuccessor } from "../tests/helpers/trades-checkpoint-successor.ts";
const guards = ["U1.05", "W1.05", "F5-11.02", "F6-10.01", "DB-285", "DB-PREREQUISITES", "DB-NEGATIVE"];
for (const id of guards) {
  const result = await runOriginalHistoricalHashGuard({ id });
  console.log(JSON.stringify({ kind: "original-historical-integrity", id, ...result }));
}
console.log(JSON.stringify({ kind: "current-source-successor-integrity", ...validateCurrentTradesSuccessor() }));
