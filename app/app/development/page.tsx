import { redirect } from "next/navigation";

import {
  closeDevelopmentAction,
  renameDevelopmentAction,
} from "@/app/app/development/actions";
import { DevelopmentClose } from "@/components/app/DevelopmentClose";
import {
  DevelopmentActive,
  DevelopmentEmpty,
  Shell,
} from "@/components/app/DevelopmentExperience";
import { DevelopmentRecentlyEnded } from "@/components/app/DevelopmentRecentlyEnded";
import { DevelopmentRename } from "@/components/app/DevelopmentRename";
import { getSessionUser } from "@/lib/auth/session";
import { getAccount } from "@/lib/firestore/accounts";
import { readCurrentDevelopment, readRecentlyEnded } from "@/lib/firestore/development";
import { listTradePage } from "@/lib/firestore/trades";
import { accountDisplayName } from "@/lib/trading/accounts";
import { activeView, emptyView, endedView } from "@/lib/trading/development-presentation";

export const metadata = { title: "Development" };

/**
 * The Development route.
 *
 * ─── What a route is responsible for ───────────────────────────────────────────────
 *
 * Establishing who is asking and reading the record once. The experience itself is a
 * component, so the two concerns cannot tangle and every state can be rendered in a test
 * from a plain object rather than from Firestore.
 *
 * ─── What it costs ─────────────────────────────────────────────────────────────────
 *
 * Two flat document reads when something is running — the claim, then the record it names —
 * and a third only for a Development restricted to one account, which is the only state that
 * needs a name rather than an id. That does not grow with how long a trader has been using
 * Vertsai, which is the whole reason the running count lives on the document rather than in
 * a windowed query.
 *
 * With nothing running it is the claim, one trade to learn whether there is any history at
 * all, and one finished Development so that six weeks of work does not vanish the moment it
 * is completed.
 *
 * ─── Nothing here decides what is true ─────────────────────────────────────────────
 *
 * The reading arrives from Phase 5A alongside the record and is passed through untouched.
 * This route computes no rate, resolves no veto and holds no threshold.
 */
export default async function DevelopmentPage({
  searchParams,
}: {
  searchParams: Promise<{
    started?: string | string[];
    reworded?: string | string[];
    ended?: string | string[];
  }>;
}) {
  const user = await getSessionUser();
  if (!user) redirect("/login?next=%2Fapp%2Fdevelopment");

  const params = await searchParams;
  const one = (value: string | string[] | undefined) => (typeof value === "string" ? value : "");

  const current = await readCurrentDevelopment(user.uid);

  if (!current) {
    /*
     * One trade answers "is there any history at all". A review can only exist for a trade,
     * so no trades is the one state in which "there will be no before" is certain — and
     * certainty is the only thing worth spending a read on here.
     */
    const [firstPage, previous] = await Promise.all([
      listTradePage(user.uid, { limit: 1 }),
      readRecentlyEnded(user.uid),
    ]);
    const ended = previous ? endedView(previous) : null;

    return (
      <Shell>
        {one(params.ended) === "1" ? (
          <p role="status" aria-live="polite" className="sr-only">
            Ended. You can start something new whenever you are ready.
          </p>
        ) : null}

        <DevelopmentEmpty
          view={emptyView(firstPage.trades.length > 0, one(params.ended) === "1")}
          ended={ended ? <DevelopmentRecentlyEnded ended={ended} /> : null}
        />
      </Shell>
    );
  }

  const { development, reading } = current;

  /*
   * Only for a Development restricted to one account. The scope carries an id because that
   * is what it means; a trader reads a name. An account since deleted resolves to null and
   * becomes a phrase rather than a failure.
   */
  const scoped =
    development.scope.kind === "account"
      ? await getAccount(user.uid, development.scope.accountId).catch(() => null)
      : null;

  const view = activeView(development, reading, scoped ? accountDisplayName(scoped) : null);

  return (
    <Shell>
      <DevelopmentActive
        view={view}
        announcement={
          one(params.started) === "1"
            ? "Started. Vertsai has recorded what your reviews said beforehand."
            : one(params.reworded) === "1"
              ? "Saved."
              : null
        }
        rename={
          <DevelopmentRename
            id={development.id}
            title={development.title}
            revision={view.revision}
            action={renameDevelopmentAction}
          />
        }
        ending={
          <DevelopmentClose
            id={development.id}
            revision={view.revision}
            action={closeDevelopmentAction}
          />
        }
      />
    </Shell>
  );
}
