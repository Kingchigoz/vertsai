import "server-only";

import { listAccounts } from "@/lib/firestore/accounts";
import { formatPnl, money } from "@/lib/trading/money";
import { focusById } from "@/lib/development/store";
import { isSafeFocusId } from "@/lib/development/stored";
import { focusView, ruleCopy, shortDate } from "@/lib/development/view";

/**
 * One development focus, described for Coach: what the trader is working on, where they started,
 * and how it has gone, exactly as Development shows it.
 *
 * Read from the trader's own focus document (lib/development/store), never recomputed here: the
 * evaluation Development stored is the evidence. Bounded by construction: the rule, the starting
 * point, the tallies, the latest situations as a short sequence, the review, and the source
 * Insight's own sentence. No trade list, no history dump.
 *
 * Shaped as Coach's neutral handoff description (lib/firestore/coach-handoff HandoffContext), so
 * Development knows nothing about Coach's fact sheets and Coach knows nothing about evaluators.
 * Development measures; Coach explains.
 */

export interface DevelopmentHandoff {
  title: string;
  headline: string;
  sections: { title: string; rows: { label: string; value: string; computed: boolean }[] }[];
  gaps: string[];
  accountId: string | null;
}

export async function developmentHandoff(uid: string, focusId: string): Promise<DevelopmentHandoff | null> {
  if (!isSafeFocusId(focusId)) return null;
  const [focus, accounts] = await Promise.all([focusById(uid, focusId), listAccounts(uid)]);
  if (!focus) return null;
  const names = Object.fromEntries(accounts.map((a) => [a.id, a.name]));
  const view = focusView(focus, names, () => "");
  const copy = ruleCopy(focus.rule);
  const e = focus.evaluation;
  /* The latest situations as a sequence the coach can talk about ("missed two of the last five"). */
  const recent = (e?.outcomes ?? []).slice(-10).map((o) => (o.f ? "followed" : "missed")).join(", ");

  const rows = (pairs: [string, string | null | undefined, boolean][]) => pairs.filter((p): p is [string, string, boolean] => Boolean(p[1])).map(([label, value, computed]) => ({ label, value, computed }));
  const only = focus.scope.accountIds.length === 1 && names[focus.scope.accountIds[0]!] ? focus.scope.accountIds[0]! : null;

  return {
    title: view.title,
    headline: `Development focus: ${view.title}`,
    sections: [
      {
        title: "What the trader is working on",
        rows: rows([
          ["Focus", `${view.title}. ${view.behaviour}`, false],
          ["What counts", view.definition, false],
          ["Accounts", view.scope.long, false],
          ["Started", view.startedOn, false],
          ["Status", focus.status === "active" ? "Active" : focus.status === "paused" ? `Paused since ${view.pausedSince ?? "recently"}` : focus.status === "completed" ? "Completed by the trader" : "Set aside by the trader", false],
          ["Came from", view.source ? `Insight: ${view.source.title}. ${view.source.observation}` : "Chosen by the trader in Development", false],
        ]),
      },
      {
        title: "Vertsai's measurement",
        rows: rows([
          ["Starting point", view.start ? `${view.start.value} (${view.start.detail})` : "None: too few earlier situations to set one", true],
          ["Since starting", view.since ? `${view.since.value} (${view.since.detail})` : `No ${copy.situation.many} yet`, true],
          ["Progress", `${view.label}. ${view.headline} ${view.comparison}`.trim(), true],
          ["Change", view.change, true],
          ["Latest situations, oldest first", recent || null, true],
          ["What changed recently", view.latest, true],
          ["Review", view.review ? `${view.review.title}: ${view.review.body}` : null, true],
          ["Evaluated", e ? shortDate(e.evaluatedAt) : null, false],
        ]),
      },
      ...(view.outcome
        ? [
            {
              title: "Outcome context (not how progress is judged)",
              rows: view.outcome.rows.map((r) => ({
                label: r.label,
                value: `${r.trades} trades, won ${r.winRate}${r.money.length ? `, ${r.money.map((m) => `${m.average ? "average" : "net"} ${formatPnl(money(m.minor, m.currency))}`).join(", ")}` : ""}`,
                computed: true,
              })),
            },
          ]
        : []),
    ],
    gaps: [
      ...view.notices.map((n) => n.text),
      ...(e ? [] : ["Vertsai has not evaluated this focus yet."]),
    ],
    accountId: only,
  };
}
