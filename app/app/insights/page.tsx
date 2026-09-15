import { redirect } from "next/navigation";

import {
  InsightsExperience,
  InsightsWithoutAccount,
} from "@/components/app/InsightsExperience";
import { getSessionUser } from "@/lib/auth/session";
import { listAccounts } from "@/lib/firestore/accounts";
import { readInsightFacts } from "@/lib/firestore/insights";
import { listSetups } from "@/lib/firestore/setups";
import { activeAccounts, resolveInsightsAccount } from "@/lib/trading/insight-account";
import { chapters, resolveChapter } from "@/lib/trading/insight-presentation";

export const metadata = { title: "Insights" };

/**
 * The Insights route.
 *
 * ─── What a route is responsible for ───────────────────────────────────────────────
 *
 * Establishing who is asking, settling which account they may see, and reading the evidence
 * exactly once. The experience itself is a component, so the two concerns cannot tangle and
 * so the screen can be rendered from facts that did not come out of Firestore.
 *
 * ─── Scope is resolved, never trusted ──────────────────────────────────────────────
 *
 * The requested account is matched against accounts already read from beneath this uid. An id
 * belonging to somebody else and an id belonging to nobody take the same path and produce the
 * same page, so there is nothing to learn by trying one — and no evidence is read until an
 * account is settled. The chapter and the setup are resolved the same way, downstream.
 */
export default async function InsightsPage({
  searchParams,
}: {
  searchParams: Promise<{
    account?: string | string[];
    view?: string | string[];
    setup?: string | string[];
  }>;
}) {
  const user = await getSessionUser();
  if (!user) redirect("/login?next=%2Fapp%2Finsights");

  const params = await searchParams;
  const one = (value: string | string[] | undefined) =>
    typeof value === "string" ? value : "";

  const accounts = await listAccounts(user.uid);
  const active = activeAccounts(accounts);
  const account = resolveInsightsAccount(accounts, one(params.account));

  if (!account) return <InsightsWithoutAccount archived={accounts.length > 0} />;

  const facts = await readInsightFacts(user.uid, { accountId: account.id });

  /*
   * Only when the open chapter needs a name. Phase 4A attributes evidence to a setupId and
   * nothing else, so the playbook is read purely to turn those ids into names — and every
   * other chapter, and every account whose reviews cannot be attributed, never pays for it.
   *
   * The chapter is resolved here rather than guessed, so the read follows what will actually
   * be rendered even when the trader arrived with no `view` at all.
   */
  const open = resolveChapter(one(params.view), chapters(facts));

  const setupNames =
    open.id === "setups" && facts.setups.length > 0
      ? new Map((await listSetups(user.uid)).map((setup) => [setup.id, setup.name]))
      : new Map<string, string>();

  return (
    <InsightsExperience
      account={account}
      accounts={active}
      facts={facts}
      setupNames={setupNames}
      view={one(params.view)}
      setup={one(params.setup)}
    />
  );
}
