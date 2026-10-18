import Link from "next/link";
import { redirect } from "next/navigation";

import { SophiaAskForm } from "@/components/app/support/SophiaAskForm";
import { SophiaHeader } from "@/components/app/support/SophiaHeader";
import { SophiaMessages } from "@/components/app/support/SophiaMessages";
import { SupportEmailFallback } from "@/components/app/support/SupportEmailFallback";
import { ShareItemForm } from "@/components/app/support/ShareItemForm";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { AppPage } from "@/components/layout/AppPage";
import { getRequestSessionUser } from "@/lib/auth/session";
import { SOPHIA_DAILY_LIMIT_REACHED, SOPHIA_HANDOFF_OFFER, SOPHIA_INTRO, SUPPORT_ISSUE_LIMIT_REACHED, TALK_TO_PERSON } from "@/lib/support/copy";
import { supportContext } from "@/lib/support/firestore-store";
import { listTraderIssues, traderChatView, SupportNotFound, type TraderChatView } from "@/lib/support/service";

import { endChatAction } from "./actions";

export const metadata = { title: "Ask Sophia" };

/** SUP-001: Sophia's screen. The trader's own chat (by ?chat=) and their own issues; nothing else is read. */
export default async function SupportPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await getRequestSessionUser();
  if (!user) redirect("/login?next=%2Fapp%2Fsupport");
  const params = await searchParams;
  const chatParam = typeof params.chat === "string" ? params.chat : null;
  const ctx = supportContext();
  let chat: TraderChatView | null = null;
  if (chatParam) {
    try {
      chat = await traderChatView(ctx, user.uid, chatParam);
    } catch (error) {
      if (!(error instanceof SupportNotFound)) throw error;
    }
  }
  const issues = await listTraderIssues(ctx, user.uid);
  const live = chat && !chat.ended && !chat.issueId ? chat : null;

  return (
    <AppPage className="flex flex-col gap-8 py-6">
      <SophiaHeader line={SOPHIA_INTRO} chatId={live?.id ?? null} />
      {params.issueLimit === "1" ? <p role="status" className="text-muted text-small">{SUPPORT_ISSUE_LIMIT_REACHED}</p> : null}
      <Card className="gap-5">
        {chat ? <SophiaMessages messages={chat.messages} /> : null}
        {params.limited ? (
          <div className="flex flex-col gap-2" data-sophia-limit="true">
            <p className="text-muted text-small">{SOPHIA_DAILY_LIMIT_REACHED}</p>
            <p className="text-small">
              {SOPHIA_HANDOFF_OFFER}{" "}
              <Link className="s-link" href={live ? `/app/support/person?chat=${encodeURIComponent(live.id)}` : "/app/support/person"}>
                {TALK_TO_PERSON}
              </Link>
            </p>
          </div>
        ) : null}
        {chat?.issueId ? (
          <p className="text-muted text-small">
            This chat is now an issue. <Link className="s-link" href={`/app/support/issues/${encodeURIComponent(chat.issueId)}`}>Open it</Link>
          </p>
        ) : (
          <SophiaAskForm chatId={live?.id ?? null} />
        )}
        {live ? (
          <div className="border-line flex flex-col gap-4 border-t pt-4">
            <ShareItemForm chatId={live.id} />
            <form action={endChatAction}>
              <input type="hidden" name="chatId" value={live.id} />
              <Button type="submit" variant="ghost" size="sm">
                End this chat
              </Button>
            </form>
          </div>
        ) : null}
      </Card>
      <section aria-labelledby="my-issues" className="flex flex-col gap-3">
        <h2 id="my-issues" className="text-text text-[1.0625rem] font-medium">
          Your issues
        </h2>
        {issues.length === 0 ? (
          <p className="text-muted text-small">None yet.</p>
        ) : (
          <ul className="border-line border-t">
            {issues.map((issue) => (
              <li key={issue.id} className="border-line border-b">
                <Link href={`/app/support/issues/${encodeURIComponent(issue.id)}`} className="flex items-center gap-4 py-3">
                  <span className="text-text min-w-0 flex-1 truncate text-small">{issue.summary}</span>
                  <span className="text-faint text-[0.8125rem]">{issue.statusLabel}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
      <SupportEmailFallback />
    </AppPage>
  );
}
