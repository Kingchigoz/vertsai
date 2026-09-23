import { cookies } from "next/headers";

import { cn } from "@/lib/cn";

import { getSessionUser } from "@/lib/auth/session";
import { listAccounts } from "@/lib/firestore/accounts";
import { getThemePreference } from "@/lib/firestore/preferences";
import { THEME_COOKIE, readTheme, resolveTheme } from "@/lib/theme";
import { DevelopmentFirstRun } from "@/components/app/DevelopmentFirstRun";
import { CalendarAccountSelect } from "@/components/app/CalendarAccountSelect";

export const metadata = { title: "Development" };

function one(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

/**
 * The Development route.
 *
 * ─── Why there is no Development read here yet ─────────────────────────────────────
 *
 * This screen is the no-Development state, and the honest reason every trader sees it is
 * that no trader can have a Development: the record, the claim and everything that used to
 * maintain them were removed deliberately, and what replaces them has not been designed.
 *
 * So the branch is not written. Guessing at a shape for a Development now — a document, a
 * claim, a status field — and reading it from here would decide the data model as a side
 * effect of rendering a page, which is exactly the decision this stage is meant to leave
 * open. When there is something to ask, this is the one place that asks it.
 *
 * ─── What it does read ─────────────────────────────────────────────────────────────
 *
 * The trader's own accounts, through the same listAccounts every other section uses, so
 * the selector in the header is the real one rather than a drawing of it. The choice rides
 * in the URL exactly as it does elsewhere, and an id this trader does not own simply does
 * not resolve — it falls back to their first account rather than being trusted.
 *
 * Nothing on the screen below is scoped by it yet, because there is nothing on the screen
 * to scope. It is here so the control is real and so the account survives a reload when
 * there is something for it to select.
 *
 * And the theme, by the same precedence the shell itself used: the cookie first, because it
 * is what this response was already stamped with and the two must agree, then the account's
 * stored choice for a browser that has never been told. It is resolved here rather than
 * passed down because a layout cannot hand props to the page inside it — Settings reads it
 * the same way, for the same reason.
 *
 * The hero needs it for one thing only: there are two rooms, a night one and a day one, and
 * which of them is on the page is not something a colour token can answer. Resolving it on
 * the server is what keeps it to one download and no repaint — the right plate is in the
 * first byte of markup rather than swapped in afterwards.
 */
export default async function DevelopmentPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await getSessionUser();
  const accounts = user ? await listAccounts(user.uid) : [];

  const cookieTheme = (await cookies()).get(THEME_COOKIE)?.value;
  const theme = resolveTheme(
    cookieTheme,
    readTheme(cookieTheme) || !user ? null : await getThemePreference(user.uid),
  );

  const requested = one((await searchParams).account);
  const account = accounts.find((candidate) => candidate.id === requested) ?? accounts[0];

  const href = (next: { account: string }) =>
    `/app/development?account=${encodeURIComponent(next.account)}`;

  return (
    /* No bottom padding: the hero below reaches the window's edge, and this would stop it. */
    <div
      className={cn(
        "flex flex-col gap-6 pt-6",
        /*
         * ─── Why this page has a surface of its own in one theme ──────────────────
         *
         * Because in that theme the page and the picture on it are not the same room.
         *
         * The dark plate's wall and the product's dark ground are ten levels apart, so the
         * hero can simply arrive out of the page and nobody can say where. The day plate's
         * wall and the product's near-white ground are a hundred and nineteen apart, and no
         * gradient closes that without either drawing a band of its own or bleaching the
         * room to hide it. The reference does not try: it sets the heading, the subtitle
         * and the chooser on the wall and lets the wall carry on above the desk.
         *
         * So in daylight this page is walled. The tone is the plate's own family, the
         * hero's washes are mixed from the very same token, and the negative margins take
         * it out to the edges the shell pads — which is what makes the join under the
         * chooser vanish rather than merely soften: there is no second colour to join to.
         * The padding puts the content back exactly where it was, so neither theme moves:
         * each negative margin is cancelled by the padding beside it, including at the
         * foot, where the hero's own bleed would otherwise end the wall a shell's padding
         * short of the window and leave a notch of page in the left gutter.
         *
         * Scoped to this page and this theme. The rail, every other route and the dark
         * Development page keep the ground they were designed on.
         */
        theme === "light" &&
          "bg-[var(--development-wall)] -mx-5 -mb-24 px-5 pb-24 sm:-mx-10 sm:px-10",
      )}
    >
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-text text-[2rem] leading-tight font-semibold tracking-[-0.02em]">
            Development
          </h1>
          <p className="text-muted mt-1 text-[0.9375rem]">
            Small steps. A stronger, more consistent you.
          </p>
        </div>

        <div className="flex items-start gap-8">
          {/*
           * The product's own account control, not a second one built to match a picture.
           * A trader with no accounts gets no chooser, because there is nothing to choose
           * between and an empty control is furniture.
           */}
          {account ? (
            <CalendarAccountSelect accounts={accounts} account={account} href={href} />
          ) : null}

          {/*
           * The mark the reference sets opposite the title. Presentational, and hidden from
           * anything that reads the page aloud — it is a mark, not a sentence.
           */}
          <p
            aria-hidden="true"
            className="label text-muted hidden pt-1 text-right leading-[2.1] lg:block"
          >
            Process today.
            <br />
            A better tomorrow.
            <span className="mt-2 ml-auto block h-px w-10 bg-[var(--development-rule)]" />
          </p>
        </div>
      </header>

      <DevelopmentFirstRun theme={theme} />
    </div>
  );
}
