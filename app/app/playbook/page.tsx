import Link from "next/link";
import { redirect } from "next/navigation";
import { Archive, BookOpen, Plus } from "lucide-react";

import { ButtonLink } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { SectionLabel } from "@/components/ui/SectionLabel";
import { cookies } from "next/headers";

import { getSessionUser } from "@/lib/auth/session";
import { getThemePreference } from "@/lib/firestore/preferences";
import { THEME_COOKIE, readTheme, resolveTheme } from "@/lib/theme";
import { PlaybookFirstRun } from "@/components/app/PlaybookFirstRun";
import { listSetups } from "@/lib/firestore/setups";
import {
  signSetupExamplePreviews,
  summariseSetupExamples,
  type SetupExampleSummary,
} from "@/lib/firestore/setup-examples";
import { countRules, describeSetup, type Setup } from "@/lib/trading/playbook";
import { SetupCover } from "@/components/app/SetupCover";
import { cn } from "@/lib/cn";

export const metadata = { title: "Playbook" };

/**
 * The playbook — what a trader was supposed to do.
 *
 * Trades records what happened; this records what was meant to. The distinction is the
 * product: a profitable trade can be badly executed and a losing one can be a setup
 * taken perfectly, and neither can be said at all unless both records exist separately.
 *
 * A library rather than a dashboard. Each setup shows only what identifies it — its
 * name, what it trades, and how much of it has been written down — because the numbers
 * that would belong on a card here (how often it works, what it makes) are not
 * something Vertsai knows yet, and inventing them would be the one thing that would
 * make the rest untrustworthy.
 */
export default async function PlaybookPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await getSessionUser();
  if (!user) redirect("/login?next=%2Fapp%2Fplaybook");

  const params = await searchParams;
  const showArchived = params.archived === "1";

  const setups = await listSetups(user.uid);

  /*
   * ─── The first run ─────────────────────────────────────────────────────────────
   *
   * Nothing written down yet. It is its own screen rather than a panel inside this one —
   * it takes the whole content area, including the room behind the header — so it returns
   * before the library's shape is built.
   *
   * Reached only when the read has completed and come back empty. A pending read is the
   * route's loading state and never this: "we do not know yet" and "there is nothing" are
   * different things to say, and each would be a lie in the other's words.
   */
  if (setups.length === 0) {
    return <PlaybookFirstRunScreen uid={user.uid} />;
  }

  const active = setups.filter((setup) => setup.status === "active");
  const archived = setups.filter((setup) => setup.status === "archived");
  const shown = showArchived ? archived : active;

  /*
   * One cover per card, signed only for the setups actually on screen. A setup with no
   * examples gets no cover and its card stays exactly as it was — the thumbnail is an
   * enhancement to a row, not a shape the row depends on.
   */
  const summaries = await summariseSetupExamples(
    user.uid,
    shown.map((setup) => setup.id),
  );
  const covers = [...summaries.values()].map((summary) => summary.cover).filter((c) => c !== null);
  const coverUrls = await signSetupExamplePreviews(covers);

  return (
    <div className="mx-auto w-full max-w-4xl pb-4">
      <header className="pt-12 pb-8 lg:pt-14">
        <SectionLabel as="p">Playbook</SectionLabel>

        <div className="mt-5 flex flex-wrap items-start justify-between gap-x-8 gap-y-5">
          <div>
            <h1 className="text-[clamp(1.75rem,3.2vw,2.5rem)] leading-[1.05] font-semibold tracking-[-0.03em]">
              Playbook
            </h1>
            <p className="text-muted mt-4 max-w-xl text-small">
              Your setups, rules and invalidations.
            </p>
          </div>

          {/* Unconditional: the no-setups case returned its own screen further up. */}
          <ButtonLink href="/app/playbook/new" variant="primary" size="md">
            <Plus className="size-4" strokeWidth={2} aria-hidden="true" />
            Create setup
          </ButtonLink>
        </div>
      </header>

      {params.deleted === "1" ? (
        <p role="status" className="border-line bg-surface text-muted mb-8 rounded-xl border px-4 py-3 text-small">
          The setup was deleted, along with its examples. Nothing else was changed.
        </p>
      ) : null}

      <>
          {/*
           * The archived view is a filter on the same library, not a second page. A
           * retired setup is still part of a trader's history and should read like one.
           */}
          {archived.length > 0 ? (
            <div className="border-line mb-6 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border px-4 py-3">
              <Link
                href="/app/playbook"
                className={cn(
                  "text-small transition-colors duration-150",
                  showArchived ? "text-muted hover:text-text" : "text-text",
                )}
              >
                Active ({active.length})
              </Link>
              <Link
                href="/app/playbook?archived=1"
                className={cn(
                  "inline-flex items-center gap-1.5 text-small transition-colors duration-150",
                  showArchived ? "text-text" : "text-muted hover:text-text",
                )}
              >
                <Archive className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                Archived ({archived.length})
              </Link>
            </div>
          ) : null}

          {shown.length === 0 ? (
            <div className="border-line rounded-2xl border p-8">
              <EmptyState
                icon={showArchived ? Archive : BookOpen}
                title={showArchived ? "Nothing archived." : "Nothing active."}
                description={
                  showArchived
                    ? "Setups you retire will be kept here, with everything they hold."
                    : "Every setup you have is archived. Restore one, or write a new one."
                }
              />
            </div>
          ) : (
            <ul className="space-y-3">
              {shown.map((setup) => (
                <li key={setup.id}>
                  <SetupRow
                    setup={setup}
                    summary={summaries.get(setup.id)}
                    coverUrl={
                      summaries.get(setup.id)?.cover
                        ? (coverUrls.get(summaries.get(setup.id)!.cover!.id) ?? null)
                        : null
                    }
                  />
                </li>
              ))}
            </ul>
          )}
      </>
    </div>
  );
}

/**
 * The first-run screen's one read: the theme, which decides which of the two desks is on
 * the page. By the same precedence the shell itself used — the cookie first, because it
 * is what this response was already stamped with, then the stored choice for a browser
 * that has never been told. Settings reads it the same way and for the same reason: a
 * layout cannot hand props to the page inside it.
 *
 * Nothing about accounts, and deliberately. A playbook is the trader's, not an account's
 * — a Setup lives at users/{uid}/setups with no accountId, and one setup is used across
 * every account the trader holds — so there is no account for this screen to choose
 * between and none it needs to exist. A trader who has not added an account yet reaches
 * this screen and the create flow behind it exactly as one with five does.
 */
async function PlaybookFirstRunScreen({ uid }: { uid: string }) {
  const cookieTheme = (await cookies()).get(THEME_COOKIE)?.value;
  const theme = resolveTheme(
    cookieTheme,
    readTheme(cookieTheme) ? null : await getThemePreference(uid),
  );

  return <PlaybookFirstRun theme={theme} createHref="/app/playbook/new" />;
}

function SetupRow({
  setup,
  summary,
  coverUrl,
}: {
  setup: Setup;
  summary?: SetupExampleSummary;
  coverUrl: string | null;
}) {
  const rules = countRules(setup.rules);
  const examples = summary?.count ?? 0;

  return (
    <Link
      href={`/app/playbook/${setup.id}`}
      className="group bg-surface border-line hover:border-line-strong flex items-center gap-4 rounded-2xl border px-5 py-4 transition-colors duration-150 sm:gap-5 sm:px-6"
    >
      {/* The text never yields to the image: it takes the room and the cover gets what is left. */}
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span className="group-hover:text-accent text-[1.0625rem] transition-colors duration-150">
            {setup.name}
          </span>
          {setup.status === "archived" ? (
            <span className="label border-line text-faint rounded-full border px-2.5 py-1">
              Archived
            </span>
          ) : null}
        </span>

        <span className="text-muted mt-1.5 block text-small">{describeSetup(setup)}</span>

        <span className="text-faint mt-2.5 block text-small">
          {rules === 0 ? "No rules yet" : `${rules} ${rules === 1 ? "rule" : "rules"}`}
          {examples > 0 ? ` · ${examples} ${examples === 1 ? "example" : "examples"}` : ""}
        </span>
      </span>

      {coverUrl ? (
        <span className="border-line bg-hero-ground block h-14 w-20 shrink-0 overflow-hidden rounded-lg border sm:h-16 sm:w-24">
          <SetupCover
            src={coverUrl}
            alt=""
            className="h-full w-full object-cover"
          />
        </span>
      ) : null}
    </Link>
  );
}
