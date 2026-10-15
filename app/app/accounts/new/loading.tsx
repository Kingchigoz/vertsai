import { AccountFormLoading } from "@/components/app/AccountFormLoading";

/**
 * Add an account, while it is still arriving: the form's own frame, so nothing moves when it
 * lands. A loading segment receives no search params, so the heading is the ordinary one; a
 * funded account added from an evaluation retitles it on arrival, one line either way.
 */
export default function LoadingNewAccount() {
  return <AccountFormLoading title="Add an account" back="Accounts" />;
}
