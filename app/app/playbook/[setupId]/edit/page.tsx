import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { SetupForm } from "@/components/app/SetupForm";
import { updateSetupAction } from "@/app/app/playbook/actions";
import { SectionLabel } from "@/components/ui/SectionLabel";
import { getSessionUser } from "@/lib/auth/session";
import { MalformedSetupError, getSetup } from "@/lib/firestore/setups";
import { describeSetup } from "@/lib/trading/playbook";

export const metadata = { title: "Edit setup" };

/**
 * Editing a setup.
 *
 * The same form as creation, deliberately — a second, edit-only form would be a second
 * definition of what a setup may be, and the two would disagree within a release.
 *
 * The identity does not move. This is the same setup with a higher revision, whatever
 * changes: a renamed setup is still the one every past trade was taken with, and a
 * reworded rule is still the same rule. That is why rules carry ids the form submits
 * back rather than being rebuilt from their text.
 *
 * The revision this form was built from goes with it. If the setup has moved in the
 * meantime — another tab, another device — the repository refuses the write rather than
 * letting the older form win.
 */
export default async function EditSetupPage({
  params,
}: {
  params: Promise<{ setupId: string }>;
}) {
  const { setupId } = await params;

  const user = await getSessionUser();
  if (!user) redirect(`/login?next=%2Fapp%2Fplaybook%2F${setupId}%2Fedit`);

  let setup;
  try {
    setup = await getSetup(user.uid, setupId);
  } catch (error) {
    if (!(error instanceof MalformedSetupError)) throw error;
    setup = null;
  }
  if (!setup) notFound();

  const updateWithId = updateSetupAction.bind(null, setup.id);

  return (
    <div className="mx-auto w-full max-w-3xl pb-4">
      <header className="pt-12 pb-10 lg:pt-14">
        <SectionLabel as="p">
          <Link href="/app/playbook" className="hover:text-text transition-colors duration-150">
            Playbook
          </Link>
          <span className="text-faint mx-2" aria-hidden="true">›</span>
          <Link
            href={`/app/playbook/${setup.id}`}
            className="hover:text-text transition-colors duration-150"
          >
            {setup.name}
          </Link>
          <span className="text-faint mx-2" aria-hidden="true">›</span>
          Edit
        </SectionLabel>

        <h1 className="mt-5 text-[clamp(1.625rem,3vw,2.25rem)] leading-[1.08] font-semibold tracking-[-0.03em]">
          Edit setup
        </h1>
        <p className="text-muted mt-4 max-w-xl text-small">
          {describeSetup(setup)} · revision {setup.revision}. Charts are managed on the
          setup itself.
        </p>
      </header>

      <SetupForm
        action={updateWithId}
        setup={setup}
        submitLabel="Save changes"
        cancelHref={`/app/playbook/${setup.id}`}
      />
    </div>
  );
}
