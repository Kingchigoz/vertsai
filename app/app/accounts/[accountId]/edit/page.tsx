import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { AccountForm } from "@/components/app/AccountForm";
import { DeleteAccountForm } from "@/components/app/DeleteAccountForm";
import {
  archiveAccountAction,
  deleteAccountAction,
  updateAccountAction,
} from "@/app/app/accounts/actions";
import { Button } from "@/components/ui/Button";
import { SectionLabel } from "@/components/ui/SectionLabel";
import { getSessionUser } from "@/lib/auth/session";
import { getAccountUsage, listAccounts } from "@/lib/firestore/accounts";
import { accountDisplayName, accountsDerivedFrom } from "@/lib/trading/accounts";
import { currencyOptions } from "@/lib/trading/money";
import { timezoneOptions } from "@/lib/trading/timezone";
import { WorkspaceBackdrop } from "@/components/app/WorkspaceMountain";
import { workspaceTheme } from "@/components/app/workspace-theme";

export const metadata = { title: "Edit account" };

/**
 * Edit account — and the only place account management lives.
 *
 * Reaching this screen is a decision: the overview is what a trader opens to look at an
 * account, and nobody should have to enter edit mode to read a number. Archive, restore
 * and permanent deletion sit at the bottom, below the form and behind a rule, because a
 * destructive control should never share a resting place with the eye.
 *
 * The account is found by filtering the caller's own accounts, so a foreign id is a 404
 * rather than a permission error.
 */
export default async function EditAccountPage({
  params,
}: {
  params: Promise<{ accountId: string }>;
}) {
  const { accountId } = await params;

  const user = await getSessionUser();
  if (!user) redirect(`/login?next=%2Fapp%2Faccounts%2F${accountId}%2Fedit`);

  const accounts = await listAccounts(user.uid);
  const account = accounts.find((candidate) => candidate.id === accountId);
  if (!account) notFound();

  // Decides which fields are still editable. Reports nothing until trades exist.
  const usage = await getAccountUsage(user.uid, account.id);

  const passedEvaluations = accounts.filter(
    (candidate) =>
      candidate.phase === "evaluation_passed" && candidate.id !== account.id,
  );

  // Named so the refusal on the delete form can be understood before it is triggered.
  const dependents = accountsDerivedFrom(accounts, account.id);

  const updateWithId = updateAccountAction.bind(null, account.id);

  // Keep the server-rendered form and its browser hydration on one ICU/CLDR snapshot.
  const currencies = currencyOptions();
  const zones = timezoneOptions();

  const theme = await workspaceTheme(user.uid);

  return (
    <WorkspaceBackdrop theme={theme}>
      <div className="mx-auto w-full max-w-4xl">
        <header className="pt-12 pb-10 lg:pt-14">
          <SectionLabel as="p">
            <Link
              href="/app/accounts"
              className="hover:text-text transition-colors duration-150"
            >
              Accounts
            </Link>
            <span className="text-faint mx-2" aria-hidden="true">
              ›
            </span>
            <Link
              href={`/app/accounts/${account.id}`}
              className="hover:text-text transition-colors duration-150"
            >
              {account.name}
            </Link>
            <span className="text-faint mx-2" aria-hidden="true">
              ›
            </span>
            Edit
          </SectionLabel>

          <h1 className="mt-5 text-[clamp(1.75rem,3.2vw,2.5rem)] leading-[1.05] font-semibold tracking-[-0.03em]">
            Edit account
          </h1>
          <p className="text-muted mt-4 text-small">{accountDisplayName(account)}</p>
        </header>

        <AccountForm
          action={updateWithId}
          account={account}
          passedEvaluations={passedEvaluations}
          submitLabel="Save changes"
          mode="edit"
          currencies={currencies}
          zones={zones}
          usage={usage}
          cancelHref={`/app/accounts/${account.id}`}
        />

        {/* ───────────────────────────────────────────────────────── management ── */}
        <section className="border-line mt-16 border-t pt-10">
          <SectionLabel as="h2" className="block">
            Management
          </SectionLabel>

          {/* Reversible first, and visually plain. */}
          <div className="mt-6">
            <p className="text-[1.0625rem]">
              {account.status === "archived" ? "Restore account" : "Archive account"}
            </p>
            <p className="text-muted mt-2.5 max-w-xl text-small">
              {account.status === "archived"
                ? "Bring this account back into the active list and into scope selection. Nothing about its history changes."
                : "Hides the account from pickers and scope selection. Nothing is deleted — its trades, its statistics, its phase and its capital kind are all kept, because a retired evaluation is still part of how you got here. Reversible at any time."}
            </p>

            <form action={archiveAccountAction} className="mt-5">
              <input type="hidden" name="accountId" value={account.id} />
              <input
                type="hidden"
                name="status"
                value={account.status === "archived" ? "active" : "archived"}
              />
              <Button type="submit" variant="secondary" size="md">
                {account.status === "archived" ? "Restore account" : "Archive account"}
              </Button>
            </form>
          </div>

          {/* Irreversible, separated by its own rule. */}
          <div className="border-line mt-10 border-t pt-10">
            <p className="text-[1.0625rem]">Delete permanently</p>
            <p className="text-muted mt-2.5 max-w-xl text-small">
              Removes the account and everything it holds. This cannot be undone, and it is
              not the same as archiving.
            </p>

            {dependents.length > 0 ? (
              <p className="border-line text-muted mt-5 max-w-xl border-l-2 py-1 pl-4 text-small">
                {dependents.length === 1 ? "One account was" : `${dependents.length} accounts were`}{" "}
                created from this one ({dependents.map((a) => a.name).join(", ")}), so it
                cannot be deleted — that would leave their lineage pointing at nothing.
                Archive it instead.
              </p>
            ) : null}

            <div className="mt-5">
              <DeleteAccountForm
                accountId={account.id}
                accountName={account.name}
                action={deleteAccountAction}
              />
            </div>
          </div>
        </section>
      </div>
    </WorkspaceBackdrop>
  );
}
