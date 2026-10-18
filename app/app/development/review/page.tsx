import { redirect } from "next/navigation";

import { getRequestSessionUser } from "@/lib/auth/session";
import { listAccounts } from "@/lib/firestore/accounts";
import { AppPage } from "@/components/layout/AppPage";
import { ReviewWorkspace, type ReviewChoice } from "@/components/app/development/ReviewWorkspace";
import { insightRef } from "@/lib/insights/handoff-ref";
import { insightSuggestions, type InsightSuggestion } from "@/lib/development/insight-source";
import { loadDevelopment } from "@/lib/development/store";
import { focusView } from "@/lib/development/view";
import { PREVIEW_NAMES, PREVIEW_STATES, previewFocus, type PreviewState } from "../dev-preview";

export const metadata = { title: "Review your focus" };

/**
 * Review the current focus, then decide (option C; preview `app/app/zz-dev-review`). Reached from
 * the focus's Manage menu (`?choice=finish` or `?choice=switch`) or from its "Review it" when
 * Vertsai suggests a review. Reads what the Development page reads; with no current focus there is
 * nothing to review, so it goes back to Development. Nothing on this route calls a model, and nothing
 * changes until the trader confirms a choice (changeFocusAction).
 */
export default async function ReviewPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await getRequestSessionUser();
  if (!user) redirect("/login");
  const accounts = await listAccounts(user.uid);
  const params = await searchParams;
  /* Development builds only: a focus built in memory by the real engine, nothing read or written (dev-preview). */
  const preview = process.env.NODE_ENV === "development" && (PREVIEW_STATES as readonly unknown[]).includes(params.preview) ? (params.preview as PreviewState) : null;
  const loaded = preview ? ({ ok: true, current: previewFocus(preview), past: [] } as const) : await loadDevelopment(user.uid, accounts);
  if (!loaded.ok || !loaded.current) redirect("/app/development");

  const names = { ...Object.fromEntries(accounts.map((a) => [a.id, a.name])), ...(preview ? PREVIEW_NAMES : {}) };
  const view = focusView(loaded.current, names, insightsHref);
  const asked = params.choice;
  const initial: ReviewChoice | null = asked === "finish" || asked === "switch" || asked === "keep" ? asked : null;
  const [suggestion] = await insightSuggestions(user.uid, accounts).catch(() => [] as InsightSuggestion[]);

  return (
    <AppPage className="py-6">
      <ReviewWorkspace key={view.id} view={view} revision={loaded.current.revision} initial={initial} next={suggestion ? { title: suggestion.title, href: suggestion.href } : null} />
    </AppPage>
  );
}

const insightsHref = (scopeKey: string, insightId: string) => {
  const ref = insightRef(insightId);
  const account = scopeKey === "all" ? "all" : scopeKey.slice("account-".length);
  return `/app/insights?${new URLSearchParams({ account, ...(ref ? { insight: ref } : {}) }).toString()}`;
};
