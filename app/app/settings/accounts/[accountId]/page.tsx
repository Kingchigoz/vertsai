import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { AccountForm } from "@/components/app/AccountForm";
import { CapitalKindBadge } from "@/components/app/CapitalKindBadge";
import {
  archiveAccountAction,
  updateAccountAction,
} from "@/app/app/settings/accounts/actions";
import { Button } from "@/components/ui/Button";
import { SectionLabel } from "@/components/ui/SectionLabel";
import { getSessionUser } from "@/lib/auth/session";
import { listAccounts } from "@/lib/firestore/accounts";
import {
  CAPITAL_KIND_MEANING,
  PROP_PHASE_LABELS,
  accountsInLineage,
} from "@/lib/trading/accounts";

export const metadata = { title: "Account" };

/**
 * One account: what it is, its lineage, and the form to change it.
 *
 * The account is found by filtering the caller's own accounts rather than by reading a
 * document path built from the URL. An id belonging to someone else is therefore a 404,
 * not a permission error, because it is genuinely not in the set this trader owns.
 */
export default async function AccountPage({
  params,
}: {
  params: Promise<{ accountId: string }>;
}) {
  const { accountId } = await params;

  const user = await getSessionUser();
  if (!user) redirect("/login?next=%2Fapp%2Fsettings%2Faccounts");

  const accounts = await listAccounts(user.uid);
  const account = accounts.find((candidate) => candidate.id === accountId);
  if (!account) notFound();

  const lineage = accountsInLineage(accounts, account.lineageId);
  const passedEvaluations = accounts.filter(
    (candidate) =>
      candidate.phase === "evaluation_passed" && candidate.id !== account.id,
  );

  const updateWithId = updateAccountAction.bind(null, account.id);

  return (
    <div className="mx-auto w-full max-w-4xl">
      <header className="pt-12 pb-10 lg:pt-14">
        <SectionLabel as="p">
          <Link
            href="/app/settings/accounts"
            className="hover:text-text transition-colors duration-150"
          >
            Accounts
          </Link>
          <span className="text-faint mx-2" aria-hidden="true">
            ›
          </span>
          {account.name}
        </SectionLabel>

        <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-3">
          <h1 className="text-[clamp(1.75rem,3.2vw,2.5rem)] leading-[1.05] font-semibold tracking-[-0.03em]">
            {account.propFirm ? `${account.propFirm} — ` : ""}
            {account.name}
          </h1>
          <CapitalKindBadge capitalKind={account.capitalKind} />
          {account.status === "archived" ? (
            <span className="label border-line text-faint rounded-full border px-2.5 py-1">
              Archived
            </span>
          ) : null}
        </div>

        <p className="text-muted mt-4 max-w-xl text-small">
          {CAPITAL_KIND_MEANING[account.capitalKind]}
        </p>
      </header>

      {/* ── lineage ── */}
      {lineage.length > 1 ? (
        <section className="border-line mb-12 rounded-2xl border p-6">
          <SectionLabel as="h2" className="block">
            Lineage
          </SectionLabel>
          <p className="text-faint mt-3 max-w-xl text-small">
            These accounts are phases of the same run. Each keeps its own trades and its
            own statistics — nothing was moved when one led to the next.
          </p>

          <ol className="mt-6 space-y-0">
            {lineage.map((step, i) => (
              <li key={step.id} className="relative flex items-start gap-4 pb-6 last:pb-0">
                <span className="relative flex flex-col items-center self-stretch">
                  <span
                    aria-hidden="true"
                    className={
                      step.id === account.id
                        ? "bg-accent mt-1.5 size-[9px] shrink-0 rounded-full"
                        : "border-line-strong bg-bg mt-1.5 size-[9px] shrink-0 rounded-full border"
                    }
                  />
                  {i < lineage.length - 1 ? (
                    <span aria-hidden="true" className="bg-line mt-1 w-px flex-1" />
                  ) : null}
                </span>

                <span className="min-w-0 flex-1">
                  {step.id === account.id ? (
                    <span className="text-small">{step.name}</span>
                  ) : (
                    <Link
                      href={`/app/settings/accounts/${step.id}`}
                      className="hover:text-accent text-small transition-colors duration-150"
                    >
                      {step.name}
                    </Link>
                  )}
                  <span className="text-faint mt-1 block text-xs">
                    {step.phase ? PROP_PHASE_LABELS[step.phase] : "Cash account"}
                  </span>
                </span>
              </li>
            ))}
          </ol>
        </section>
      ) : null}

      <AccountForm
        action={updateWithId}
        account={account}
        passedEvaluations={passedEvaluations}
        mode="edit"
        submitLabel="Save changes"
      />

      {/* ── archive ── */}
      <section className="border-line mt-14 border-t pt-8">
        <SectionLabel as="h2" className="block">
          {account.status === "archived" ? "Restore" : "Archive"}
        </SectionLabel>
        <p className="text-muted mt-3 max-w-xl text-small">
          {account.status === "archived"
            ? "Bring this account back into the active list. Nothing about its history changes."
            : "Archiving hides the account from pickers and scope selection. Nothing is deleted — its trades, its statistics and its capital kind are kept, because a retired evaluation is still part of how you got here."}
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
      </section>
    </div>
  );
}
