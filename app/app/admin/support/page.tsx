import Link from "next/link";

import { AppPage } from "@/components/layout/AppPage";
import { requireSupportAdminPage } from "@/lib/support/admin-gate";
import { supportContext } from "@/lib/support/firestore-store";
import { firestoreTombstoneLog } from "@/lib/deletion/tombstone-log";
import { HOLD_OUT_OF_SYNC, HOLD_STATUS_UNAVAILABLE } from "@/lib/support/copy";
import { loadHoldStatus } from "@/lib/support/hold-status";
import { categoryLabel } from "@/lib/support/model";
import { listQueue } from "@/lib/support/service";
import { decodeIssueCursor } from "@/lib/support/queue-page";

export const metadata = { title: "Support admin" };

const when = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Edmonton", dateStyle: "medium", timeStyle: "short" });
const VIEWS = [
  { id: "all", label: "Queue" },
  { id: "incident", label: "Incident Response" },
  { id: "privacy", label: "Privacy requests" },
  { id: "holds", label: "Holds" },
] as const;

/**
 * SUP-001: the support dashboard. The admin role is checked on the server for this request
 * (requireSupportAdminPage) before anything is read. Counts describe the whole queue before view filtering.
 */
export default async function SupportAdminPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireSupportAdminPage();
  const params = await searchParams;
  const view = params.view === "incident" || params.view === "privacy" || params.view === "holds" ? params.view : "all";
  const cursor = typeof params.cursor === "string" && decodeIssueCursor(params.cursor) ? params.cursor : null;
  const holdStatus = await loadHoldStatus(() => firestoreTombstoneLog().listHolds());
  const { rows, pinnedRows, counts, nextCursor } = await listQueue(supportContext(), view, holdStatus.value, cursor);
  const pageHref = (next?: string) => `/app/admin/support?${new URLSearchParams({ view, ...(next ? { cursor: next } : {}) })}`;
  const sections = [{ label: "Open urgent issues — pinned", rows: pinnedRows }, { label: "Queue", rows: rows.slice(pinnedRows.length) }];

  return (
    <AppPage className="flex flex-col gap-6 py-6">
      <header>
        <h1 className="text-[clamp(1.75rem,3.2vw,2.5rem)] leading-[1.05] font-semibold tracking-[-0.03em]">Support</h1>
        <p className="text-muted mt-3 text-small">
          {counts.total} issues · {counts.open} open (incl. waiting on trader) · {counts.urgentOpen} urgent open · {counts.privacyOpen} privacy open · {counts.overdue} overdue (incl. waiting on trader) · {counts.onHold} on hold ·{" "}
          {counts.holdsDueForReview} holds due for review
          {holdStatus.available ? ` · ${counts.holdsOutOfSync} holds out of sync` : ""}
          {counts.activeHoldCopiesWithoutRecord ? ` · ${counts.activeHoldCopiesWithoutRecord} active hold copies with no record` : ""}
        </p>
        <p className="text-muted mt-2 text-small">Overdue means not accepted by the 4h/48h deadline, or a privacy request past its 30-day due date. Counts use stored resolution state, so issues waiting on the trader past day 14 count until settled.</p>
      </header>
      {!holdStatus.available ? <p role="status" className="text-caution text-small">{HOLD_STATUS_UNAVAILABLE}</p> : null}
      <nav className="flex gap-2" aria-label="Views">
        {VIEWS.map((v) => (
          <Link key={v.id} href={v.id === "all" ? "/app/admin/support" : `/app/admin/support?view=${v.id}`} aria-current={v.id === view ? "page" : undefined} className={v.id === view ? "bg-surface-raised text-text rounded-full px-3.5 py-1.5 text-small font-medium" : "text-muted hover:text-text rounded-full px-3.5 py-1.5 text-small"}>
            {v.label}
          </Link>
        ))}
      </nav>
      {!cursor && counts.urgentOpen > 50 && (view === "all" || view === "incident") ? <p role="status" className="text-caution text-small">
        Showing {pinnedRows.length} of {counts.urgentOpen} open urgent issues in the pinned section. Additional urgent issues remain in the queue pages.
      </p> : null}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[960px] text-left text-small">
          <thead className="text-faint text-[0.75rem]">
            <tr className="border-line border-b">
              {["ID", "Trader", "Category", "Created", "Status", "Owner", "Next action", "Deadline"].map((h) => (
                <th key={h} className="py-2 pr-3 font-medium">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          {sections.filter((section) => section.rows.length > 0).map((section) => <tbody key={section.label} aria-label={section.label}>
            {pinnedRows.length > 0 ? <tr><th colSpan={8} scope="rowgroup" className="py-3 font-medium">
              {section.label}
            </th></tr> : null}
            {section.rows.map((r) => (
              <tr
                key={r.id}
                data-urgent={r.urgent && !r.resolved ? "true" : undefined}
                data-overdue={r.overdue ? "true" : undefined}
                data-privacy={r.privacyRequest && !r.resolved ? "true" : undefined}
                data-hold-out-of-sync={r.holdOutOfSync ? "true" : undefined}
                className={
                  "border-line border-b " +
                  (r.urgent && !r.resolved ? "bg-error/10 " : r.privacyRequest && !r.resolved ? "bg-caution/10 " : "") +
                  (r.overdue ? "outline-error/60 outline outline-1 -outline-offset-1" : "")
                }
              >
                <td className="py-2 pr-3 font-mono text-[0.75rem]">
                  <Link className="s-link" href={`/app/admin/support/${encodeURIComponent(r.id)}`}>
                    {r.id.slice(0, 8)}
                  </Link>
                </td>
                <td className="py-2 pr-3">{r.trader}</td>
                <td className="py-2 pr-3">
                  {categoryLabel(r.category)}
                  {r.urgent ? <span className="text-error ml-2 font-medium">Urgent</span> : null}
                  {r.privacyOfficer ? <span className="text-caution ml-2 font-medium">Privacy Officer</span> : null}
                </td>
                <td className="py-2 pr-3">{when.format(r.createdAt)}</td>
                <td className="py-2 pr-3">
                  {r.status}
                  {r.resolution ? <span className="text-faint block text-[0.75rem]">{r.resolution}</span> : null}
                  {r.onHold ? <span className="text-caution block text-[0.75rem]">On hold{r.holdDueForReview ? " · due for review" : ""}</span> : null}
                  {r.holdOutOfSync ? <span className="text-error block text-[0.75rem] font-medium">{HOLD_OUT_OF_SYNC}</span> : null}
                  {r.duplicateOf ? <span className="text-faint block text-[0.75rem]">Duplicate of {r.duplicateOf.slice(0, 8)}</span> : null}
                </td>
                <td className="py-2 pr-3">{r.owner ?? (r.routedTo ? `Routed: ${r.routedTo}` : "Unassigned")}</td>
                <td className="py-2 pr-3">{r.nextAction}</td>
                <td className={"py-2 pr-3 " + (r.overdue ? "text-error font-medium" : "")}>
                  {when.format(r.deadlineAt)}
                  {r.overdue ? " · overdue" : ""}
                </td>
              </tr>
            ))}
          </tbody>)}
        </table>
        {rows.length === 0 ? <p className="text-muted py-6 text-small">No issues in this view.</p> : null}
      </div>
      <nav className="flex gap-4 text-small" aria-label="Queue pages">
        {cursor ? <Link className="s-link" href={pageHref()}>First page</Link> : null}
        {nextCursor ? <Link className="s-link" href={pageHref(nextCursor)}>Next 50</Link> : null}
      </nav>
    </AppPage>
  );
}
