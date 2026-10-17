import { ButtonLink } from "@/components/ui/Button";
import { sessionIsSupportAdmin } from "@/lib/support/admin-gate";
import { ADMIN_BUTTON } from "@/lib/support/copy";

/**
 * SUP-001: Home's Admin button, top right, rendered only when the server confirms the session is
 * a support admin. Hiding it is convenience; the dashboard checks the role on every request.
 */
export async function SupportAdminButton() {
  if (!(await sessionIsSupportAdmin())) return null;
  return (
    <div className="flex justify-end">
      <ButtonLink href="/app/admin/support" size="sm">
        {ADMIN_BUTTON}
      </ButtonLink>
    </div>
  );
}
