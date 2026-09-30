import { redirect } from "next/navigation";

/**
 * The old "Add a transaction" address. Recording now happens in place on Transactions, for
 * the selected account, so any link that still points here lands on that form.
 */
export default function NewTransactionPage() {
  redirect("/app/finance/transactions?add=transaction");
}
