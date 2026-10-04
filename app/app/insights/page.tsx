import { cookies } from "next/headers";

import { getSessionUser } from "@/lib/auth/session";
import { listAccounts } from "@/lib/firestore/accounts";
import { getThemePreference } from "@/lib/firestore/preferences";
import { THEME_COOKIE, readTheme, resolveTheme } from "@/lib/theme";
import { InsightsFirstRun } from "@/components/app/InsightsFirstRun";
import { PresenceStamp } from "@/components/app/PresenceStamp";
import { presenceTag } from "@/lib/presence-server";

export const metadata = { title: "Insights" };

function one(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

/**
 * The Insights route.
 *
 * ─── Why there is no Insights read here yet ────────────────────────────────────────
 *
 * Insights is meant to read a trader's own trade history for the patterns in it — what
 * keeps working, what keeps costing them, always shown with the evidence for it. None
 * of that reading exists yet: there is no model of what an insight is, no job that
 * looks for one, nothing to fetch. So this route does not guess at that shape by
 * reading toward it; every visit renders the same first-run invitation until there is
 * a real analysis behind it, which is a decision for when that analysis is designed,
 * not a side effect of drawing its empty state.
 *
 * ─── What it does read ──────────────────────────────────────────────────────────────
 *
 * The trader's own accounts, through the same listAccounts every other section uses,
 * so the chooser in the header is the real one rather than a drawing of it. Insights
 * reads one account's own history, the same way Calendar and Development are scoped,
 * so the choice matters even before there is anything on the screen to scope by it —
 * it is here so the control is real and so the account survives a reload once there
 * is. An id this trader does not own simply does not resolve; it falls back to their
 * first account rather than being trusted.
 *
 * And the theme, by the same precedence the shell itself used: the cookie first,
 * because it is what this response was already stamped with, then the account's
 * stored choice for a browser that has never been told. Resolved here rather than
 * passed down because a layout cannot hand props to the page inside it — Settings,
 * Development and Playbook all read it the same way, for the same reason. The hero
 * needs it for one thing only: there are two plates, a night one and a day one, and
 * which is on the page is not something a colour token can answer.
 */
export default async function InsightsPage({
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
    `/app/insights?account=${encodeURIComponent(next.account)}`;

  return (
    <>
      {/* What the next loading screen may assume (lib/presence): whether there is an account. */}
      {user ? <PresenceStamp tag={presenceTag(user.uid)} accounts={accounts.length > 0} /> : null}
      <InsightsFirstRun theme={theme} accounts={accounts} account={account} accountHref={href} />
    </>
  );
}
