/**
 * The illustrative records behind the Finance page. The net result is summed from the
 * records that count toward it, so the deposit, kept apart, can never leak into it.
 */
export type Entry = {
  label: string;
  account: string;
  amount: number;
  /** False for money moved, not made: deposits and withdrawals on your own account. */
  counts: boolean;
};

export const RECORDS: Entry[] = [
  { label: "Data feed", account: "Personal", amount: -45, counts: true },
  { label: "Evaluation fee", account: "MAX50", amount: -165, counts: true },
  { label: "Payout", account: "Funded 50K", amount: 1200, counts: true },
  { label: "Deposit", account: "Personal", amount: 2000, counts: false },
];

export const NET = RECORDS.filter((r) => r.counts).reduce((sum, r) => sum + r.amount, 0);

/* How the payout is planned to be split. Vertsai records the plan only. */
export const PAYOUT = 1200;
export const PLAN = [
  { label: "Set aside for tax", share: 30 },
  { label: "Savings", share: 40 },
  { label: "Pay yourself", share: 30 },
];

export function money(value: number) {
  const text = `$${Math.abs(value).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return value < 0 ? `−${text}` : `+${text}`;
}

/** A plain amount, no sign: for shares of a payout. */
export function usd(value: number) {
  return `$${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
