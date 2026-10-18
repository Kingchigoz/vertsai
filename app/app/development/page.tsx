
import { getRequestSessionUser } from "@/lib/auth/session";
import { listAccounts } from "@/lib/firestore/accounts";
import { AppPage } from "@/components/layout/AppPage";
import { buttonClassName } from "@/components/ui/Button";
import { DevelopmentScreen } from "@/components/app/DevelopmentScreen";
import { FocusWorkspace } from "@/components/app/development/FocusWorkspace";
import { PresenceStamp } from "@/components/app/PresenceStamp";
import { insightRef } from "@/lib/insights/handoff-ref";
import { insightSuggestions, type InsightSuggestion } from "@/lib/development/insight-source";
import { loadDevelopment } from "@/lib/development/store";
import { focusView } from "@/lib/development/view";
import { presenceTag } from "@/lib/presence-server";
import { PREVIEW_NAMES, PREVIEW_STATES, previewFocus, type PreviewState } from "./dev-preview";

export const metadata = { title: "Development" };

/**
 * The Development route.
 *
 * ─── What it reads ──────────────────────────────────────────────────────────────────
 *
 * The trader's own accounts (the same listAccounts every section uses), then their current focus
 * and past ones (lib/development/store). The current focus is re-evaluated only when its evidence
 * could have changed: the trades changed, or a situation in progress has settled. Otherwise the
 * stored evaluation is drawn as it is. Nothing on this route calls a language model.
 *
 * Without a focus, the first-run screen (4l), with Insights' top suggestion Development could follow
 * (one stored document, never a recomputation of Insights). Past focuses live on their own page.
 *
 * ─── What it draws ──────────────────────────────────────────────────────────────────
 *
 *   a current focus      the workspace (option C, counted), in the shared frame; no backdrop
 *   no focus             the first run, "Your words. Your progress.", with its one action live
 *   a read that failed   the shell, saying so, with a way to try again
 */
export default async function DevelopmentPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await getRequestSessionUser();
  const accounts = user ? await listAccounts(user.uid) : [];

  const params = await searchParams;
  const already = params.already === "1";
  /* Development builds only: a focus state built in memory by the real engine, nothing read or written (dev-preview). */
  const preview = process.env.NODE_ENV === "development" && (PREVIEW_STATES as readonly unknown[]).includes(params.preview) ? (params.preview as PreviewState) : null;
  const loaded = preview
    ? ({ ok: true, current: previewFocus(preview), past: [] } as const)
    : user
      ? await loadDevelopment(user.uid, accounts)
      : ({ ok: true, current: null, past: [] } as const);
  const names = { ...Object.fromEntries(accounts.map((a) => [a.id, a.name])), ...(preview ? PREVIEW_NAMES : {}) };

  if (!loaded.ok) {
    return (
      <>
        {user ? <PresenceStamp tag={presenceTag(user.uid)} accounts={accounts.length > 0} /> : null}
        <AppPage className="py-6">
            <header>
              <h1 className="text-text text-[2rem] leading-tight font-semibold tracking-[-0.02em]">Development</h1>
              <p className="text-muted mt-1 text-[0.9375rem]">What you are working on, and whether it is changing.</p>
            </header>
            <section role="alert" className="border-line bg-surface mt-6 rounded-2xl border p-6 sm:p-8">
              <h2 className="text-text text-[1.5rem] leading-snug font-semibold tracking-[-0.015em]">Development could not be read just now</h2>
              <p className="text-muted mt-3 max-w-[60ch] text-[0.9375rem] leading-relaxed">Your focus and your trades are untouched. Vertsai could not finish reading them this time.</p>
              <a href="/app/development" className={buttonClassName({ variant: "secondary", size: "md", className: "mt-6" })}>
                Try again
              </a>
            </section>
        </AppPage>
      </>
    );
  }

  if (loaded.current) {
    const view = focusView(loaded.current, names, insightsHref);
    return (
      <>
        {/* What the next loading screen may assume (lib/presence): accounts, and a current focus. */}
        {user && !preview ? <PresenceStamp tag={presenceTag(user.uid)} accounts={accounts.length > 0} development /> : null}
        <AppPage className="py-6">
            {already ? (
              <p role="status" className="text-muted mb-4 text-small">
                You are already working on this focus, so Vertsai kept the one you started.
              </p>
            ) : null}
            <FocusWorkspace key={view.id} view={view} revision={loaded.current.revision} />
        </AppPage>
      </>
    );
  }

  const [suggestion] = user && accounts.length ? await insightSuggestions(user.uid, accounts).catch(() => [] as InsightSuggestion[]) : [];
  return (
    <>
      {user ? <PresenceStamp tag={presenceTag(user.uid)} accounts={accounts.length > 0} development={false} /> : null}
      <DevelopmentScreen start={{ hasAccount: accounts.length > 0, suggestion: suggestion ? { title: suggestion.title, href: suggestion.href } : null }} />
    </>
  );
}

const insightsHref = (scopeKey: string, insightId: string) => {
  const ref = insightRef(insightId);
  const account = scopeKey === "all" ? "all" : scopeKey.slice("account-".length);
  return `/app/insights?${new URLSearchParams({ account, ...(ref ? { insight: ref } : {}) }).toString()}`;
};
