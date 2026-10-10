import Link from "next/link";
import { cookies } from "next/headers";
import { ArrowRight } from "lucide-react";

import { getSessionUser } from "@/lib/auth/session";
import { listAccounts } from "@/lib/firestore/accounts";
import { getThemePreference } from "@/lib/firestore/preferences";
import { THEME_COOKIE, readTheme, resolveTheme } from "@/lib/theme";
import { AppPage } from "@/components/layout/AppPage";
import { buttonClassName } from "@/components/ui/Button";
import { DevelopmentScreen } from "@/components/app/DevelopmentScreen";
import { FocusWorkspace } from "@/components/app/development/FocusWorkspace";
import { PresenceStamp } from "@/components/app/PresenceStamp";
import { WorkspaceBackdrop } from "@/components/app/WorkspaceMountain";
import { insightRef } from "@/lib/insights/handoff-ref";
import { insightSuggestions, type InsightSuggestion } from "@/lib/development/insight-source";
import { loadDevelopment } from "@/lib/development/store";
import { focusView, pastFocusView, type PastFocusView } from "@/lib/development/view";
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
 * Without a focus, the first-run screen, with the Insights Development could follow (one stored
 * document, never a recomputation of Insights) and the last focus the trader closed.
 *
 * ─── What it draws ──────────────────────────────────────────────────────────────────
 *
 *   a current focus      the workspace, in the shared shell (mountain, width, gutters)
 *   no focus             the first-run room, with its one action live
 *   a read that failed   the shell, saying so, with a way to try again
 *
 * The theme is resolved as Settings and Insights resolve it: the first-run room has a night plate
 * and a day plate.
 */
export default async function DevelopmentPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await getSessionUser();
  const accounts = user ? await listAccounts(user.uid) : [];

  const cookieTheme = (await cookies()).get(THEME_COOKIE)?.value;
  const theme = resolveTheme(cookieTheme, readTheme(cookieTheme) || !user ? null : await getThemePreference(user.uid));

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
        <WorkspaceBackdrop theme={theme}>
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
        </WorkspaceBackdrop>
      </>
    );
  }

  /* A focus set aside before it counted anything holds no evidence: it is not history worth reading. */
  const past: PastFocusView[] = loaded.past.filter((p) => p.status === "completed" || (p.tracked?.situations ?? 0) > 0).map((p) => pastFocusView(p, names));

  if (loaded.current) {
    const view = focusView(loaded.current, names, insightsHref);
    return (
      <>
        {/* What the next loading screen may assume (lib/presence): accounts, and a current focus. */}
        {user && !preview ? <PresenceStamp tag={presenceTag(user.uid)} accounts={accounts.length > 0} development /> : null}
        <WorkspaceBackdrop theme={theme}>
          <AppPage className="py-6">
            {already ? (
              <p role="status" className="text-muted mb-4 text-small">
                You are already working on this focus, so Vertsai kept the one you started.
              </p>
            ) : null}
            <FocusWorkspace key={view.id} view={view} revision={loaded.current.revision} past={past} />
          </AppPage>
        </WorkspaceBackdrop>
      </>
    );
  }

  const suggestions = user ? await insightSuggestions(user.uid, accounts).catch(() => [] as InsightSuggestion[]) : [];
  return (
    <>
      {user ? <PresenceStamp tag={presenceTag(user.uid)} accounts={accounts.length > 0} development={false} /> : null}
      <DevelopmentScreen theme={theme} action={accounts.length ? { href: "/app/development/new", label: "Start a development focus" } : { href: "/app/accounts/new", label: "Add an account first" }}>
        <FirstRunFollowUps suggestions={suggestions} last={past[0] ?? null} />
      </DevelopmentScreen>
    </>
  );
}

const insightsHref = (scopeKey: string, insightId: string) => {
  const ref = insightRef(insightId);
  const account = scopeKey === "all" ? "all" : scopeKey.slice("account-".length);
  return `/app/insights?${new URLSearchParams({ account, ...(ref ? { insight: ref } : {}) }).toString()}`;
};

/** What follows the first run's action: Insights Development can follow, and the last focus closed. */
function FirstRunFollowUps({ suggestions, last }: { suggestions: InsightSuggestion[]; last: PastFocusView | null }) {
  if (!suggestions.length && !last) return null;
  return (
    <div className="mt-9 flex max-w-[30rem] flex-col gap-6">
      {suggestions.length ? (
        <div>
          <p className="text-muted text-small">Or start from what Insights noticed</p>
          <ul className="mt-2 flex flex-col">
            {suggestions.map((s) => (
              <li key={s.href}>
                <Link
                  href={s.href}
                  className="group/s border-line hover:border-line-strong focus-visible:outline-accent-ink -mx-3 flex min-h-12 items-center gap-3 rounded-xl px-3 py-2.5 transition-colors duration-150 hover:bg-[color-mix(in_oklab,var(--color-surface)_55%,transparent)] focus-visible:outline-2"
                >
                  <span className="min-w-0 flex-1">
                    <span className="text-text block text-[0.9375rem] leading-snug font-medium">{s.title}</span>
                    <span className="text-faint block text-[0.75rem]">Work on it as: {s.focus}</span>
                  </span>
                  <ArrowRight className="text-muted size-4 shrink-0 transition-transform duration-150 group-hover/s:translate-x-0.5" strokeWidth={2} aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {last ? (
        <p className="text-faint text-[0.75rem] leading-relaxed">
          Last focus: <span className="text-muted">{last.title}</span>, {last.status.toLowerCase()} ({last.period}). {last.result}.
        </p>
      ) : null}
    </div>
  );
}
