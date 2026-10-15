/*
 * Example trial data for previews only (the `/app/zz-trial` preview and the dev-only `?lock=`
 * switch in PaidAccessGate). Never shown to a trader as theirs.
 */
export const EXAMPLE_START = Date.UTC(2026, 9, 15);
export const EXAMPLE_NOTE = [
  "In seven days you logged 128 trades across 3 accounts, and your mornings carried the week: before 11:00 you were up $1,410.",
  "After a loss, though, you were back in within four minutes six times, and those trades gave a good part of it back.",
  "That's where I'd start with you next week.",
];
export const EXAMPLE_WEEK = { startMs: EXAMPLE_START, results: [420, -185.5, null, null, 1240, -310, 95], symbol: "$" };
export const EXAMPLE_FINDINGS = ["The trade after a loss is where results slip", "Your 9:30 hour carries the week", "Your size grows on your second trade of the day"];
export const EXAMPLE_KEPT = { trades: 128, accounts: 3 };
