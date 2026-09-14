import Link from "next/link";
import { Plus, Wallet } from "lucide-react";

import { AccountFilters } from "@/components/app/AccountFilters";
import { AccountList } from "@/components/app/AccountList";
import { ButtonLink } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { SectionLabel } from "@/components/ui/SectionLabel";
import { getSessionUser } from "@/lib/auth/session";
import { listAccounts } from "@/lib/firestore/accounts";
import { accountTotalsFor } from "@/lib/firestore/trades";
import { accountPerformance } from "@/lib/trading/performance";
import { applyAccountFilters, readAccountFilters } from "@/lib/trading/account-filters";
import { redirect } from "next/navigation";

export const metadata = { title: "Accounts" };

/**
 * Accounts — a first-class section, not a settings page.
 *
 * Every trade belongs to an account, so this sits in the rail beside Trades rather than
 * behind a preferences menu. There is no copy of it under Settings.
 *
 * Ownership is established here, once: the uid comes from the verified session and is
 * the only thing the repository is given. Every account on this page is by construction
 * the caller's own.
 */
export default async function AccountsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const user = await getSessionUser();
  if (!user) redirect("/login?next=%2Fapp%2Faccounts");

  const accounts = await listAccounts(user.uid);

  /*
   * A balance and a trade count for each account, from the same calculation the
   * account's own page uses — accountPerformanceTotals, then accountPerformance. There
   * is no second idea of what an account is worth anywhere in Vertsai.
   *
   * Every one of those totals is scoped to its own accountId beneath this uid, so a
   * trade counts towards exactly one account and never towards another.
   *
   * One query per account rather than three: the win rate, the target and the rules
   * belong to the account's own page, so this does not pay for counts it will not draw.
   */
  /*
   * Checked against this trader's own accounts, so an id from a hand-edited URL that is
   * not one of theirs narrows to nothing rather than being carried through.
   */
  const filters = readAccountFilters(params, accounts);
  const filtered = applyAccountFilters(accounts, filters);

  /* Only for the accounts actually shown: a narrowed page costs fewer queries, not the same. */
  const totals = await accountTotalsFor(
    user.uid,
    filtered.map((account) => account.id),
  );

  const performance = new Map(
    filtered.map((account) => [
      account.id,
      accountPerformance(account, totals.get(account.id) ?? { status: "unavailable" }),
    ]),
  );

  return (
    <div className="mx-auto w-full max-w-4xl">
      <header className="pt-12 pb-8 lg:pt-14">
        <SectionLabel as="p">Accounts</SectionLabel>

        <div className="mt-5 flex flex-wrap items-start justify-between gap-x-8 gap-y-5">
          <div>
            <h1 className="text-[clamp(1.75rem,3.2vw,2.5rem)] leading-[1.05] font-semibold tracking-[-0.03em]">
              Accounts
            </h1>
            <p className="text-muted mt-4 max-w-xl text-small">
              A trade belongs to one account, and accounts are not interchangeable.
              Vertsai keeps evaluation, funded and cash money apart everywhere it shows a
              figure.
            </p>
          </div>

          <ButtonLink href="/app/accounts/new" variant="primary" size="md">
            <Plus className="size-4" strokeWidth={2} aria-hidden="true" />
            Add account
          </ButtonLink>
        </div>
      </header>

      {accounts.length === 0 ? (
        <div className="border-line rounded-2xl border p-8">
          <EmptyState
            icon={Wallet}
            label="No accounts yet"
            title="Start with the account you trade most."
            description="You can add a personal cash account, a prop-firm evaluation, or a funded account. Every trade you record later belongs to one of them, and an evaluation that becomes funded keeps its own separate history."
            action={
              <ButtonLink href="/app/accounts/new" variant="primary" size="sm">
                Add your first account
              </ButtonLink>
            }
          />
        </div>
      ) : (
        <>
          {/*
            * The filter bar is how accounts are browsed now.
            *
            * A working-scope control sat above it and answered the same question twice —
            * two ways to narrow one list, and no way to tell which one had. The scope
            * itself is untouched: the preference, its action and its reader all remain
            * for whatever reads it next, and nothing else renders it today.
            */}
          <AccountFilters accounts={accounts} value={filters} />

          <p className="text-faint mt-3 mb-8 text-small">
            {filtered.length === accounts.length
              ? `${accounts.length} account${accounts.length === 1 ? "" : "s"}.`
              : `${filtered.length} of ${accounts.length} accounts.`}
          </p>

          {filtered.length === 0 ? (
            <div className="border-line rounded-2xl border p-8">
              <EmptyState
                icon={Wallet}
                label="Nothing matches"
                title="No account matches these filters."
                description="Widen the market or the status, or clear the filters to see every account you have."
                action={
                  <Link href="/app/accounts" className="text-accent text-small underline">
                    Clear the filters
                  </Link>
                }
              />
            </div>
          ) : (
            <AccountList accounts={filtered} performance={performance} />
          )}
        </>
      )}
    </div>
  );
}
