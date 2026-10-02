import { redirect } from "next/navigation";

import { TradeImport } from "@/components/app/TradeImport";
import { getSessionUser } from "@/lib/auth/session";
import { listAccounts } from "@/lib/firestore/accounts";
import { getImportTimezone } from "@/lib/firestore/preferences";
import { listResumableImportJobs } from "@/lib/firestore/import-jobs";
import { IMPORT_ADAPTERS } from "@/lib/trading/import/registry";

export const metadata = { title: "Import trades" };

/**
 * Import trades.
 *
 * The route establishes who is asking, which accounts they own and what Vertsai already
 * knows about how their broker writes times. Everything else — reading the file,
 * reconstructing positions, deciding what is a duplicate — happens in a Server Action,
 * so the parser under test is the parser that runs and no part of it ships to a browser.
 */
export default async function ImportTradesPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login?next=%2Fapp%2Ftrades%2Fimport");

  const accounts = (await listAccounts(user.uid)).filter(
    (account) => account.status === "active",
  );

  /* One source today. Read from the registry so a second needs no change here. */
  const provider = IMPORT_ADAPTERS[0]!;
  const [remembered, resumableJobs] = await Promise.all([
    getImportTimezone(user.uid, provider.provider),
    listResumableImportJobs(user.uid, accounts.map((account) => account.id)),
  ]);

  return (
    <TradeImport
      accounts={accounts.map((account) => ({
        id: account.id,
        /* The trader's own name for it; the firm is carried separately, not glued on. */
        name: account.name,
        /* Whichever of these the account actually has. Nothing is invented. */
        firm: account.category === "prop" ? account.propFirm : account.broker,
        currency: account.currency,
        markets: account.markets,
      }))}
      sources={IMPORT_ADAPTERS.map((adapter) => ({
        provider: adapter.provider,
        label: adapter.label,
        needsTimezone: adapter.capabilities.time === "requires-timezone",
      }))}
      rememberedTimezone={remembered}
      resumableJobs={resumableJobs}
    />
  );
}
