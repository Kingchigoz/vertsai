import type { ImportMappingReviewStateReport } from "./mapping-review-state.ts";
import type { ImportSessionReviewResult } from "./session-review-contract.ts";
import type { ImportSessionView } from "./session-contract.ts";

export interface ImportSessionReviewActionView {
  version: 1;
  session: ImportSessionView;
  report: ImportMappingReviewStateReport;
}

export interface ImportSessionReviewActionMutation {
  version: 1;
  changed: boolean;
  invalidatedConfirmationRefs: readonly string[];
  session: ImportSessionView;
  report: ImportMappingReviewStateReport;
}

export type ImportSessionReviewActionResult<T> = ImportSessionReviewResult<T>;
