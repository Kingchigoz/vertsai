import { redirect } from "next/navigation";

import { createDevelopmentAction } from "@/app/app/development/actions";
import { DevelopmentForm } from "@/components/app/DevelopmentForm";
import { Shell } from "@/components/app/DevelopmentExperience";
import { SectionLabel } from "@/components/ui/SectionLabel";
import { getSessionUser } from "@/lib/auth/session";
import { listAccounts } from "@/lib/firestore/accounts";
import { readCurrentDevelopment } from "@/lib/firestore/development";
import { activeAccounts } from "@/lib/trading/insight-account";

export const metadata = { title: "Start a Development" };

/**
 * Starting something.
 *
 * ─── Why this checks first ─────────────────────────────────────────────────────────
 *
 * One active Development is a domain invariant, enforced by a document that either exists
 * or does not, so a second start is refused by the database whatever this page does. The
 * check here is not the enforcement — it is so a trader who already has one never fills in
 * a form that cannot be accepted. The action handles the race the check cannot.
 *
 * ─── No baseline is read here ──────────────────────────────────────────────────────
 *
 * Deliberately. The authoritative before is captured at the moment the trader commits, and
 * a figure shown beforehand would be provisional — a number they would remember and Vertsai
 * would then quietly contradict by one review. So this page costs two flat reads and one
 * small collection, and the expensive read happens exactly once, on submit.
 */
export default async function StartDevelopmentPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login?next=%2Fapp%2Fdevelopment%2Fnew");

  const [current, accounts] = await Promise.all([
    readCurrentDevelopment(user.uid),
    listAccounts(user.uid),
  ]);

  if (current) redirect("/app/development");

  return (
    <Shell>
      <header className="pt-12 lg:pt-14">
        <SectionLabel as="p">Development</SectionLabel>
        <h1 className="mt-5 max-w-[20ch] text-[clamp(1.75rem,3.2vw,2.5rem)] leading-[1.05] font-light tracking-[-0.032em] text-balance">
          Start something.
        </h1>
        <p className="text-muted mt-6 max-w-[54ch] text-body">
          One thing, chosen by you, from today. Vertsai will mark the day so what happens
          afterwards can be weighed against what came before.
        </p>
      </header>

      <div className="border-line mt-12 border-t pt-12">
        <DevelopmentForm accounts={activeAccounts(accounts)} action={createDevelopmentAction} />
      </div>
    </Shell>
  );
}
