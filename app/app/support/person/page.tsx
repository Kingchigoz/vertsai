import { redirect } from "next/navigation";

import { SophiaHeader } from "@/components/app/support/SophiaHeader";
import { SupportEmailFallback } from "@/components/app/support/SupportEmailFallback";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { AppPage } from "@/components/layout/AppPage";
import { getRequestSessionUser } from "@/lib/auth/session";
import { ISSUE_CATEGORIES, categoryLabel } from "@/lib/support/model";

import { talkToPersonAction } from "../actions";

export const metadata = { title: "Talk to a person" };

/** SUP-001: "Talk to a person": records an issue for the Vertsai team. */
export default async function TalkToPersonPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await getRequestSessionUser();
  if (!user) redirect("/login?next=%2Fapp%2Fsupport%2Fperson");
  const params = await searchParams;
  const chatId = typeof params.chat === "string" ? params.chat : null;
  return (
    <AppPage className="flex flex-col gap-8 py-6">
      <SophiaHeader line="Tell the Vertsai team what's wrong. A person reads every issue." chatId={chatId} />
      <Card className="max-w-2xl gap-5">
        <form action={talkToPersonAction} className="flex flex-col gap-4">
          {chatId ? <input type="hidden" name="chatId" value={chatId} /> : null}
          <label htmlFor="support-category" className="text-text text-small font-medium">
            What is it about?
          </label>
          <select id="support-category" name="category" required className="bg-surface border-line-strong text-text h-10 rounded-full border px-4 text-small">
            {ISSUE_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {categoryLabel(c)}
              </option>
            ))}
          </select>
          <label htmlFor="support-summary" className="text-text text-small font-medium">
            What happened?
          </label>
          <textarea id="support-summary" name="summary" required minLength={3} maxLength={4000} rows={5} className="bg-surface border-line-strong text-text rounded-xl border px-4 py-3 text-small" />
          <div>
            <Button type="submit" variant="primary">
              Send to the team
            </Button>
          </div>
        </form>
      </Card>
      <SupportEmailFallback />
    </AppPage>
  );
}
