import { redirect } from "next/navigation";

import { ImportFlow } from "@/components/app/import-flow/ImportFlow";
import { getSessionUser } from "@/lib/auth/session";
import { listAccounts } from "@/lib/firestore/accounts";
import { importUiHints } from "@/lib/trading/import/import-ui-state";

export const metadata = { title: "Import trades" };

/**
 * The new trade import, built from King's approved design (2026-10-15). It lives on its own
 * route while it is built and reviewed, so the existing importer at /app/trades/import (and the
 * checks that pin it) stay untouched. At merge, Codex and King decide when this replaces it.
 */
export default async function ImportNewPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await getSessionUser();
  if (!user) redirect("/login?next=%2Fapp%2Fimport-new");
  const owned = await listAccounts(user.uid);
  const accounts = owned.map(account => ({ id: account.id, name: account.name, firm: account.category === "prop" ? account.propFirm : account.broker, currency: account.currency, markets: account.markets, status: account.status }));
  const params = await searchParams;
  const platform = typeof params.platform === "string" ? params.platform : null;
  return <ImportFlow ownedAccounts={accounts} initialHints={importUiHints({ ...params, mode: "generic" }, accounts)} initialPlatform={platform} />;
}
