import { FinanceContentLoading } from "@/components/app/finance/FinanceWorkspace";

/**
 * A tab change inside the Finance workspace: the content only.
 *
 * This boundary sits inside the (workspace) layout, so whatever the workspace is drawing — the
 * shell with its mountain, heading, selectors and tabs, or the illustrated first-run — stays
 * exactly where it is while the next screen is read. What stands beneath it depends on what
 * the workspace knows about the account (FinanceContentLoading). Entering Finance from
 * elsewhere shows app/app/finance/loading.tsx instead, because the workspace is not there yet.
 */
export default function FinanceTabLoading() {
  return <FinanceContentLoading />;
}
