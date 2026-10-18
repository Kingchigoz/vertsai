import { notFound, redirect } from "next/navigation";

import { AccountForm } from "@/components/app/AccountForm";
import { AccountManage } from "@/components/app/AccountManage";
import {
  archiveAccountAction,
  deleteAccountAction,
  updateAccountAction,
} from "@/app/app/accounts/actions";
import { AppPage } from "@/components/layout/AppPage";
import { getRequestSessionUser } from "@/lib/auth/session";
import { getAccountUsage, listAccounts } from "@/lib/firestore/accounts";
import { accountsDerivedFrom } from "@/lib/trading/accounts";
import { hasFinanceRecords } from "@/lib/trading/account-lifecycle";
import { currencyOptions } from "@/lib/trading/money";
import { timezoneOptions } from "@/lib/trading/timezone";

export const metadata = { title: "Edit account" };

/**
 * Edit account, and the only place account management lives: archive, restore and
 * permanent deletion sit under the form (AccountManage), in the approved redesign
 * (King, 2026-10-14).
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

  const user = await getRequestSessionUser();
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

  const trades = usage.tradeCount;

  return (
    <AppPage className="py-6">
      <AccountForm
        title="Edit account"
        lead={
          trades > 0
            ? `${trades === 1 ? "One trade is" : `${trades} trades are`} filed in this account. What they depend on is locked, and says why.`
            : "Change anything; nothing is recorded in it yet that depends on these settings."
        }
        back={{ href: `/app/accounts/${account.id}`, label: account.name }}
        action={updateWithId}
        account={account}
        passedEvaluations={passedEvaluations}
        submitLabel="Save changes"
        mode="edit"
        currencies={currencies}
        zones={zones}
        usage={usage}
        cancelHref={`/app/accounts/${account.id}`}
      >
        <AccountManage
          accountId={account.id}
          accountName={account.name}
          archived={account.status === "archived"}
          tradeCount={trades}
          hasFinance={hasFinanceRecords(usage)}
          dependents={dependents.map((a) => a.name)}
          archiveAction={archiveAccountAction}
          deleteAction={deleteAccountAction}
        />
      </AccountForm>
    </AppPage>
  );
}
