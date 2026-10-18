import { validateDeletionUid } from "./uid.ts";

interface Page<T> { data: T[]; has_more: boolean }
interface Subscription { id: string; status: string }
interface PaymentMethod { id: string }

// Atlas/Victoria ruling: every subscription that can still bill or be resumed.
export const DELETION_CANCEL_STATUSES: readonly string[] = ["active", "trialing", "past_due", "unpaid", "incomplete", "paused"];

/** Structural subset satisfied by Stripe; no SDK runtime is loaded here. */
export interface StripeDeletionClient {
  customers: {
    search(params: { query: string; limit: number; page?: string }): Promise<{
      data: { id: string }[]; has_more: boolean; next_page?: string | null;
    }>;
  };
  subscriptions: {
    list(params: { customer: string; status: "all"; limit: number; starting_after?: string }): Promise<Page<Subscription>>;
    cancel(id: string, params: { prorate: false; invoice_now: false }, options: { idempotencyKey: string }): Promise<unknown>;
  };
  paymentMethods: {
    list(params: { customer: string; limit: number; starting_after?: string }): Promise<Page<PaymentMethod>>;
    detach(id: string): Promise<unknown>;
  };
}

export async function findDeletionCustomers(stripe: StripeDeletionClient, uid: string): Promise<string[]> {
  validateDeletionUid(uid);
  const ids: string[] = [];
  let page: string | undefined;
  do {
    const result = await stripe.customers.search({ query: `metadata['uid']:'${uid}'`, limit: 100, ...(page ? { page } : {}) });
    ids.push(...result.data.map((customer) => customer.id));
    if (!result.has_more) break;
    if (!result.next_page || result.next_page === page) throw new Error("Stripe customer pagination did not advance");
    page = result.next_page;
  } while (true);
  return [...new Set(ids)];
}

async function listAll<T extends { id: string }>(list: (after?: string) => Promise<Page<T>>): Promise<T[]> {
  const items: T[] = [];
  let after: string | undefined;
  do {
    const result = await list(after);
    items.push(...result.data);
    if (!result.has_more) return items;
    const next = result.data.at(-1)?.id;
    if (!next || next === after) throw new Error("Stripe pagination did not advance");
    after = next;
  } while (true);
}

/** Keep customers, metadata, invoices and charges for disputes. Never update/delete a customer. */
export async function cancelSubscriptionsForDeletion(
  stripe: StripeDeletionClient,
  customerIds: string[],
  { dryRun }: { dryRun: boolean },
): Promise<{ customers: number; subscriptionsCanceled: number; paymentMethodsDetached: number }> {
  if (typeof dryRun !== "boolean") throw new TypeError("dryRun must be a boolean");
  const counts = { customers: 0, subscriptionsCanceled: 0, paymentMethodsDetached: 0 };
  for (const customer of new Set(customerIds)) {
    const subscriptions = await listAll((after) => stripe.subscriptions.list({ customer, status: "all", limit: 100, ...(after ? { starting_after: after } : {}) }));
    const cancel = subscriptions.filter((subscription) => DELETION_CANCEL_STATUSES.includes(subscription.status));
    // Refund terms remain open under CR-004: immediate cancellation, no proration/refund.
    for (const subscription of cancel) {
      if (!dryRun) await stripe.subscriptions.cancel(subscription.id, { prorate: false, invoice_now: false }, { idempotencyKey: `vertsai-delete-cancel-${subscription.id}` });
      counts.subscriptionsCanceled += 1;
    }
    // Finish paging before detaching: detachment changes the customer's list and its cursors.
    const methods = await listAll((after) => stripe.paymentMethods.list({ customer, limit: 100, ...(after ? { starting_after: after } : {}) }));
    for (const method of methods) {
      if (!dryRun) await stripe.paymentMethods.detach(method.id);
      counts.paymentMethodsDetached += 1;
    }
    // Customers with work to do, not retained customer records; a completed retry counts zero.
    if (cancel.length || methods.length) counts.customers += 1;
  }
  return counts;
}
