import { notFound, redirect } from "next/navigation";

import { SophiaHeader } from "@/components/app/support/SophiaHeader";
import { SophiaMessages } from "@/components/app/support/SophiaMessages";
import { SupportEmailFallback } from "@/components/app/support/SupportEmailFallback";
import { ShareItemForm } from "@/components/app/support/ShareItemForm";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { AppPage } from "@/components/layout/AppPage";
import { getRequestSessionUser } from "@/lib/auth/session";
import { ISSUE_RECORDED } from "@/lib/support/copy";
import { supportContext } from "@/lib/support/firestore-store";
import { SupportNotFound, traderIssueView } from "@/lib/support/service";

import { traderReopenAction, traderReplyAction } from "../../actions";

export const metadata = { title: "Your issue" };

/** SUP-001: one of the trader's own issues, as the trader may see it (no notes, audit, owner or hold). */
export default async function SupportIssuePage({ params, searchParams }: { params: Promise<{ issueId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await getRequestSessionUser();
  if (!user) redirect("/login?next=%2Fapp%2Fsupport");
  const { issueId } = await params;
  const query = await searchParams;
  let view;
  try {
    view = await traderIssueView(supportContext(), user.uid, issueId);
  } catch (error) {
    if (error instanceof SupportNotFound) notFound();
    throw error;
  }
  const { issue } = view;
  return (
    <AppPage className="flex flex-col gap-8 py-6">
      <SophiaHeader line={`Issue: ${issue.statusLabel}`} />
      {query.recorded ? <p className="text-muted text-small">{ISSUE_RECORDED}</p> : null}
      <Card className="gap-5">
        <SophiaMessages messages={view.messages} />
        {view.shared.length > 0 ? (
          <p className="text-faint text-[0.8125rem]">Shared: {view.shared.map((s) => `${s.kind} ${s.itemId}`).join(", ")}</p>
        ) : null}
        {issue.resolved ? (
          <form action={traderReopenAction}>
            <input type="hidden" name="issueId" value={issue.id} />
            <Button type="submit">Reopen this issue</Button>
          </form>
        ) : null}
        <form action={traderReplyAction} className="border-line flex flex-col gap-3 border-t pt-4">
          <input type="hidden" name="issueId" value={issue.id} />
          <label htmlFor="issue-reply" className="text-text text-small font-medium">
            Reply to the team
          </label>
          <textarea id="issue-reply" name="message" required maxLength={4000} rows={3} className="bg-surface border-line-strong text-text rounded-xl border px-4 py-3 text-small" />
          <div>
            <Button type="submit" variant="primary">
              Send
            </Button>
          </div>
        </form>
        {issue.resolved ? null : <ShareItemForm issueId={issue.id} />}
      </Card>
      <SupportEmailFallback />
    </AppPage>
  );
}
