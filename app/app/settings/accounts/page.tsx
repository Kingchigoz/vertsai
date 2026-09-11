import Link from "next/link";
import { Plus, Wallet } from "lucide-react";

import { AccountList } from "@/components/app/AccountList";
import { AccountScopeSelect } from "@/components/app/AccountScopeSelect";
import { setScopeAction } from "@/app/app/settings/accounts/actions";
import { ButtonLink } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { SectionLabel } from "@/components/ui/SectionLabel";
import { getSessionUser } from "@/lib/auth/session";
import { listAccounts } from "@/lib/firestore/accounts";
import { getScopePreference } from "@/lib/firestore/preferences";
import { isScopeValid, scopeMixesCapitalKinds, resolveScope } from "@/lib/trading/scope";
import { redirect } from "next/navigation";

export const metadata = { title: "Accounts" };

/**
 * Settings → Accounts.
 *
 * Ownership is established here, once: the uid comes from the verified session and is
 * the only thing the repository is given. Every account on this page is by construction
 * the caller's own.
 */
export default async function AccountsPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login?next=%2Fapp%2Fsettings%2Faccounts");

  const [accounts, storedScope] = await Promise.all([
    listAccounts(user.uid),
    getScopePreference(user.uid),
  ]);

  // A stored scope naming an account that has since been archived away or deleted
  // resolves to nothing rather than silently widening to everything.
  const scope = isScopeValid(storedScope, accounts) ? storedScope : { kind: "all" as const };
  const inScope = resolveScope(scope, accounts);

  return (
    <div className="mx-auto w-full max-w-4xl">
      <header className="pt-12 pb-8 lg:pt-14">
        <SectionLabel as="p">
          <Link href="/app/settings" className="hover:text-text transition-colors duration-150">
            Settings
          </Link>
          <span className="text-faint mx-2" aria-hidden="true">
            ›
          </span>
          Accounts
        </SectionLabel>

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

          <ButtonLink href="/app/settings/accounts/new" variant="primary" size="md">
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
              <ButtonLink href="/app/settings/accounts/new" variant="primary" size="sm">
                Add your first account
              </ButtonLink>
            }
          />
        </div>
      ) : (
        <>
          <div className="border-line mb-10 flex flex-wrap items-center justify-between gap-4 rounded-xl border px-4 py-3">
            <AccountScopeSelect scope={scope} accounts={accounts} action={setScopeAction} />

            <p className="text-faint text-small">
              {scopeMixesCapitalKinds(inScope)
                ? "Spans more than one kind of money — figures stay separated."
                : `${inScope.length} account${inScope.length === 1 ? "" : "s"} in scope.`}
            </p>
          </div>

          <AccountList accounts={accounts} />
        </>
      )}
    </div>
  );
}
