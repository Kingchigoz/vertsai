import Link from "next/link";
import { redirect } from "next/navigation";

import { SetupForm } from "@/components/app/SetupForm";
import { createSetupAction } from "@/app/app/playbook/actions";
import { SectionLabel } from "@/components/ui/SectionLabel";
import { getSessionUser } from "@/lib/auth/session";

export const metadata = { title: "Create setup" };

/**
 * Writing a setup down for the first time.
 *
 * Nothing is required beyond a name, a market and a direction. A trader who knows what
 * the setup looks like but has not yet worked out how they manage it should be able to
 * write the half they know — a partial playbook is worth more than an unwritten one,
 * and the sections they leave empty are a question they will come back to.
 */
export default async function NewSetupPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login?next=%2Fapp%2Fplaybook%2Fnew");

  return (
    <div className="mx-auto w-full max-w-3xl pb-4">
      <header className="pt-12 pb-10 lg:pt-14">
        <SectionLabel as="p">
          <Link href="/app/playbook" className="hover:text-text transition-colors duration-150">
            Playbook
          </Link>
          <span className="text-faint mx-2" aria-hidden="true">›</span>
          New setup
        </SectionLabel>

        <h1 className="mt-5 text-[clamp(1.625rem,3vw,2.25rem)] leading-[1.08] font-semibold tracking-[-0.03em]">
          Create setup
        </h1>
        <p className="text-muted mt-4 max-w-xl text-small">
          Recognise it, enter it, know when it is wrong, manage it, leave it. Fill in what
          you know — you can add the rest, and its charts, once it exists.
        </p>
      </header>

      <SetupForm
        action={createSetupAction}
        submitLabel="Create setup"
        cancelHref="/app/playbook"
      />
    </div>
  );
}
