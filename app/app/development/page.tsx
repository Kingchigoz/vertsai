import { cookies } from "next/headers";

import { getSessionUser } from "@/lib/auth/session";
import { listAccounts } from "@/lib/firestore/accounts";
import { getThemePreference } from "@/lib/firestore/preferences";
import { THEME_COOKIE, readTheme, resolveTheme } from "@/lib/theme";
import { DevelopmentScreen } from "@/components/app/DevelopmentScreen";
import { PresenceStamp } from "@/components/app/PresenceStamp";
import { presenceTag } from "@/lib/presence-server";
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
    <>
      {/* What the next loading screen may assume (lib/presence): whether there is an account. */}
      {user ? <PresenceStamp tag={presenceTag(user.uid)} accounts={accounts.length > 0} /> : null}
      <DevelopmentScreen
        theme={theme}
        chooser={account ? <CalendarAccountSelect accounts={accounts} account={account} href={href} /> : null}
      />
    </>
  );
}
