import type { IssueCounts } from "./store.ts";

export type CountFilter = readonly [field: string, op: "==" | "<" | "<=" | "in", value: unknown];
/** Each count below is one AND clause; no OR of range queries. */
export type CountQuery = readonly (readonly CountFilter[])[];

/**
 * Open means stored resolvedAt == null, including waiting-on-trader issues past day 14 until
 * settled. Otherwise overdue matches isOverdue for model-shaped records: acceptance or privacy due.
 * talkToPerson always writes a boolean privacyRequest, with privacyDueAt set iff it is true.
 * It also makes category privacy_request imply privacyRequest; deadlineFor then gives that category
 * deadlineAt == privacyDueAt. Urgent privacy requests instead have deadlineAt < privacyDueAt.
 * Thus Q1 = privacy due, Q2 = unowned acceptance due, and Q3 = Q1 ∩ Q2 because privacy requests
 * have deadlineAt <= privacyDueAt. All three are needed: owned late privacy, unowned ordinary,
 * and overlapping unowned late privacy records respectively. No auto-resolution subtraction.
 * Legacy records missing resolvedAt are excluded by == null.
 */
export async function countQueue(now: Date, count: (query: CountQuery) => Promise<number>): Promise<IssueCounts> {
  const unresolved: CountFilter = ["resolvedAt", "==", null];
  const privacy: CountFilter = ["privacyRequest", "==", true];
  const unowned: CountFilter = ["ownerEmail", "==", null];
  const privacyLate: CountFilter = ["privacyDueAt", "<", now];
  const [total, open, urgentOpen, privacyOpen, q1, q2, q3] = await Promise.all([
    count([[]]),
    count([[unresolved]]),
    count([[unresolved, ["urgent", "==", true]]]),
    count([[privacy, unresolved]]),
    count([[privacy, unresolved, privacyLate]]),
    count([[unowned, unresolved, ["deadlineAt", "<", now]]]),
    count([[unowned, privacy, unresolved, privacyLate]]),
  ]);
  return { total, open, urgentOpen, privacyOpen, overdue: q1 + q2 - q3 };
}
