import Link from "next/link";
import { redirect } from "next/navigation";

import { AccountForm } from "@/components/app/AccountForm";
import { createAccountAction } from "@/app/app/settings/accounts/actions";
import { SectionLabel } from "@/components/ui/SectionLabel";
import { getSessionUser } from "@/lib/auth/session";
import { listAccounts } from "@/lib/firestore/accounts";

export const metadata = { title: "Add account" };

export default async function NewAccountPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login?next=%2Fapp%2Fsettings%2Faccounts%2Fnew");

  const accounts = await listAccounts(user.uid);

  // Only a passed evaluation can be named as the source of a funded account, so the
  // picker offers nothing else — and the server re-checks the rule regardless.
  const passedEvaluations = accounts.filter(
    (account) => account.phase === "evaluation_passed",
  );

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
          New
        </SectionLabel>

        <h1 className="mt-5 text-[clamp(1.75rem,3.2vw,2.5rem)] leading-[1.05] font-semibold tracking-[-0.03em]">
          Add an account
        </h1>
      </header>

      <AccountForm
        action={createAccountAction}
        passedEvaluations={passedEvaluations}
        mode="create"
        submitLabel="Create account"
      />
    </div>
  );
}
