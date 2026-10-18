import { AUTO_RESOLVE_DAYS, DAY_MS, HOLD_REASONS, HOLD_REVIEW_DAYS, ISSUE_STATUSES, PRIVACY_REQUEST } from "./model.ts";
import type { IssueCounts } from "./store.ts";

export type CountFilter = readonly [field: string, op: "==" | "<" | "<=" | "in", value: unknown];
/** OR of AND clauses. Firestore's OR counts matching documents once, including overlaps. */
export type CountQuery = readonly (readonly CountFilter[])[];

export async function countQueue(now: Date, count: (query: CountQuery) => Promise<number>): Promise<IssueCounts> {
  const unresolved: CountFilter = ["resolvedAt", "==", null];
  const held: CountFilter = ["holdReason", "in", HOLD_REASONS];
  const reviewCutoff = new Date(now.getTime() - HOLD_REVIEW_DAYS * DAY_MS);
  const waitingCutoff = new Date(now.getTime() - AUTO_RESOLVE_DAYS * DAY_MS);
  const privacyLate: CountFilter = ["privacyDueAt", "<", now];
  const acceptanceLate: CountQuery = [
    [["deadlineAt", "<", now], ["category", "==", PRIVACY_REQUEST]],
    [["deadlineAt", "<", now], ["ownerEmail", "==", null]],
  ];
  // Subtract overdue waiting-on-trader records from each open aggregate. This exactly matches
  // resolvedAtOf for model-shaped records, even before/after the page's lazy autoResolve writes.
  // No full issue scan or settling is needed. Missing/null waitingSince never closes an issue.
  const openCount = async (query: CountQuery): Promise<number> => {
    const base = query.map((clause) => [unresolved, ...clause]);
    const stale = base.map((clause) => [...clause, ["status", "==", "waiting on trader"] as const, ["waitingSince", "<=", waitingCutoff] as const]);
    const [storedOpen, autoClosed] = await Promise.all([count(base), count(stale)]);
    return storedOpen - autoClosed;
  };
  const [total, open, urgentOpen, privacyOpen, overdue, onHold, holdsDueForReview, statuses] = await Promise.all([
    count([[]]),
    openCount([[]]),
    openCount([[["urgent", "==", true]]]),
    openCount([[["category", "==", PRIVACY_REQUEST]], [["privacyRequest", "==", true]]]),
    // Count the union by inclusion/exclusion. Putting different range fields in a single OR
    // would implicitly order by both and omit legacy records without optional privacyDueAt.
    Promise.all([
      openCount([[privacyLate]]),
      openCount(acceptanceLate),
      openCount(acceptanceLate.map((clause) => [privacyLate, ...clause])),
    ]).then(([privacy, acceptance, both]) => privacy + acceptance - both),
    count([[held]]),
    Promise.all([
      count([[held, ["holdReviewedAt", "<=", reviewCutoff]]]),
      count([[held, ["holdReviewedAt", "==", null], ["holdStartedAt", "<=", reviewCutoff]]]),
    ]).then(([reviewed, unreviewed]) => reviewed + unreviewed),
    Promise.all(ISSUE_STATUSES.map(async (status) => [status, await count([[["status", "==", status]]])] as const)),
  ]);
  // Exact for SupportIssue's stored nullable fields and valid hold reasons. Legacy records missing
  // resolvedAt/ownerEmail/holdReviewedAt are excluded by == null (Firestore excludes absent fields).
  // Legacy privacy categories are included even without privacyRequest. No summary-text inference.
  return { total, open, urgentOpen, privacyOpen, overdue, onHold, holdsDueForReview, byStatus: Object.fromEntries(statuses) };
}
