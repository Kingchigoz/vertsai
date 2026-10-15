import { AccountFormLoading } from "@/components/app/AccountFormLoading";

/**
 * Edit account, while it is still arriving: the form's own frame and no mountain, like the
 * page. Without it the route would stream in behind the Accounts boundary, whose frame is the
 * old one under the mountain, which would flash and vanish.
 */
export default function LoadingEditAccount() {
  return <AccountFormLoading title="Edit account" back="Account" />;
}
