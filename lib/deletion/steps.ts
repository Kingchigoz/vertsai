import type { AccountDeletionStep } from "./account.ts";
import { validateDeletionUid } from "./uid.ts";
import { cancelSubscriptionsForDeletion, findDeletionCustomers, type StripeDeletionClient } from "./stripe.ts";
import { deleteTopLevelUserData, deleteUserStorage, deleteUserFirestore, deleteUserAuth, type DeletionFirestore, type DeletionStorage, type DeletionAuth } from "./user-data.ts";

export interface AccountDeletionServices {
  firestore: DeletionFirestore;
  storage: DeletionStorage;
  auth: DeletionAuth;
  stripe: StripeDeletionClient;
  importLearning: AccountDeletionStep["run"];
  support: AccountDeletionStep["run"];
}

/** The sole ordered list, shared by server wiring, restore re-deletion, and in-memory tests. */
export function buildAccountDeletionSteps(deps: AccountDeletionServices): AccountDeletionStep[] {
  return [
    { name: "stripe", run: async (uid, options) => {
      validateDeletionUid(uid);
      const billing = await deps.firestore.db.doc(`users/${uid}/billing/current`).get();
      const customerId = billing.data()?.customerId;
      // Always include metadata.uid matches: creation may precede saving the id, or billing may be restored to an older id.
      const customers = [...new Set([
        ...(typeof customerId === "string" && customerId ? [customerId] : []),
        ...await findDeletionCustomers(deps.stripe, uid),
      ])];
      return cancelSubscriptionsForDeletion(deps.stripe, customers, options);
    } },
    { name: "importLearning", run: deps.importLearning },
    { name: "support", run: deps.support },
    { name: "topLevel", run: (uid, options) => deleteTopLevelUserData(deps.firestore, deps.auth, uid, options) },
    { name: "storage", run: (uid, options) => deleteUserStorage(deps.storage, uid, options) },
    { name: "firestore", run: (uid, options) => deleteUserFirestore(deps.firestore, uid, options) },
    { name: "auth", run: (uid, options) => deleteUserAuth(deps.auth, uid, options) },
  ];
}
