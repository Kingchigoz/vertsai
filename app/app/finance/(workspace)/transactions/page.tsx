import { FinanceHeader } from "@/components/app/finance/FinanceHeader";
import { TransactionsView } from "@/components/app/finance/TransactionsView";
import { isFinanceCategory, transactionCategoriesFor } from "@/lib/trading/finance";
import { entriesInPeriod } from "@/lib/trading/finance-metrics";
import { formatFinanceDate } from "@/lib/trading/finance-period";

import { isFinanceContext, loadFinance, paramOf, resolveFinanceContext } from "../../finance-context";
import { financeHeaderView } from "../../finance-standing";

export const metadata = { title: "Transactions · Finance" };

export default async function TransactionsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const ctx = await resolveFinanceContext(searchParams, "/app/finance/transactions");
  /* No accounts: the workspace draws the first-run that sends the trader to create one. */
  if (!isFinanceContext(ctx)) return null;

  const { account, period } = ctx;
  const data = await loadFinance(ctx);
  const header = await financeHeaderView(ctx, data, "transactions");
  const currency = account.currency;
  const periodEntries = entriesInPeriod(data.entries, period);
  const categories = transactionCategoriesFor(account.capitalKind);
  const requested = paramOf(ctx.params, "add");
  const initialAdd = requested === "transaction" ? categories[0] : isFinanceCategory(requested) && categories.includes(requested) ? requested : null;

  return (
    <>
      <FinanceHeader view={header} />
      <div aria-hidden="true" className="h-5" />
      <TransactionsView
        account={{ id: account.id, currency, propFirm: account.propFirm, name: account.name }}
        entries={periodEntries}
        categories={categories}
        evaluations={data.evaluations.map((e) => ({ id: e.id, label: `Started ${formatFinanceDate(e.startedOn, "long")}` }))}
        today={ctx.today}
        initialAdd={initialAdd}
        initialEdit={paramOf(ctx.params, "edit") || null}
        evaluationsHref={ctx.href("evaluations")}
        kind={account.capitalKind}
      />
    </>
  );
}

/**
 * A personal account's ledger summed by what each kind of record is. Net cash flow is
 * defined once, in finance-metrics, and is cash movement, never trading P&L, so it is not
 * coloured as a gain or a loss.
 */
