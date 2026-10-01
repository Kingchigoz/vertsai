import { AccountsLoading } from "@/components/app/AppRouteLoading";
import { WorkspaceLoadingBackdrop } from "@/components/app/WorkspaceLoadingBackdrop";

/*
 * The mountain arrives with the skeleton, so it is already there when Accounts, an account
 * or its edit form lands — all three load behind this one boundary.
 */
export default function Loading() {
  return (
    <WorkspaceLoadingBackdrop>
      <AccountsLoading />
    </WorkspaceLoadingBackdrop>
  );
}
