import Link from "next/link";
import { notFound } from "next/navigation";

import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { AppPage } from "@/components/layout/AppPage";
import { requireSupportAdminPage } from "@/lib/support/admin-gate";
import { supportContext } from "@/lib/support/firestore-store";
import { HOLD_REASONS, categoryLabel } from "@/lib/support/model";
import { firestoreTombstoneLog } from "@/lib/deletion/tombstone-log";
import { HOLD_OUT_OF_SYNC, HOLD_STATUS_UNAVAILABLE } from "@/lib/support/copy";
import { loadHoldStatus } from "@/lib/support/hold-status";
import { SupportNotFound, adminIssueView } from "@/lib/support/service";

import {
  acceptIssueAction,
  addInternalNoteAction,
  handOffToEngineeringAction,
  liftHoldAction,
  liftOutOfSyncHoldAction,
  linkDuplicateAction,
  markFixedAction,
  markHoldReviewedAction,
  placeHoldAction,
  reapplyHoldAction,
  reassignIssueAction,
  reopenIssueAction,
  replyToTraderAction,
} from "../actions";

export const metadata = { title: "Support issue" };

const when = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Edmonton", dateStyle: "medium", timeStyle: "short" });
const input = "bg-surface border-line-strong text-text rounded-xl border px-3 py-2 text-small";

function Act({ action, issueId, label, disabled = false, children }: { action: (formData: FormData) => Promise<void>; issueId: string; label: string; disabled?: boolean; children?: React.ReactNode }) {
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="issueId" value={issueId} />
      {children}
      <div>
        <Button type="submit" size="sm" disabled={disabled}>
          {label}
        </Button>
      </div>
    </form>
  );
}

/**
 * SUP-001: one issue for the team. Trader-visible messages and internal notes are shown apart;
 * notes are stored in their own collection and never returned to a trader.
 */
export default async function SupportAdminIssuePage({ params }: { params: Promise<{ issueId: string }> }) {
  await requireSupportAdminPage();
  const { issueId } = await params;
  const holdStatus = await loadHoldStatus(() => firestoreTombstoneLog().getHold(issueId));
  let view;
  try {
    view = await adminIssueView(supportContext(), issueId, holdStatus.value ?? null, holdStatus.available);
  } catch (error) {
    if (error instanceof SupportNotFound) notFound();
    throw error;
  }
  const { issue, row } = view;
  const id = issue.id;
  return (
    <AppPage className="flex flex-col gap-6 py-6">
      <Link href="/app/admin/support" className="text-muted hover:text-text text-small">
        ← Support queue
      </Link>
      <header>
        <h1 className="text-[1.5rem] font-semibold tracking-[-0.02em]">
          {categoryLabel(issue.category)} · {row.trader}
        </h1>
        <p className="text-muted mt-2 text-small">
          {issue.status}
          {row.resolution ? ` (${row.resolution})` : ""} · owner {row.owner ?? "none"} · next: {row.nextAction} · deadline {when.format(issue.deadlineAt)}
          {row.overdue ? " · OVERDUE" : ""}
          {issue.urgent ? " · URGENT (Incident Response)" : ""}
          {row.privacyRequest ? ` · privacy request received ${issue.receivedAt ? when.format(issue.receivedAt) : ""}` : ""}
          {row.privacyOfficer ? " · Privacy Officer" : ""}
          {issue.accountDeleted ? " · account deleted (kept under hold)" : ""}
        </p>
        {issue.holdReason ? (
          <p className="text-caution mt-1 text-small">
            On hold: {issue.holdReason} since {issue.holdStartedAt ? when.format(issue.holdStartedAt) : ""} by {issue.holdPlacedBy}
            {row.holdDueForReview ? " · due for review" : ""}
          </p>
        ) : null}
        {row.holdOutOfSync ? (
          <p className="text-error mt-1 text-small font-medium" data-hold-out-of-sync="true">
            {HOLD_OUT_OF_SYNC}: {row.holdSync}
          </p>
        ) : null}
      </header>
      {!holdStatus.available ? <p role="status" className="text-caution text-small">{HOLD_STATUS_UNAVAILABLE}</p> : null}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="gap-4">
          <h2 className="text-text font-medium">Conversation (trader sees this)</h2>
          <ol className="flex flex-col gap-2">
            {view.messages.map((m) => (
              <li key={m.id} className="text-small">
                <span className="text-faint">{String(m.from)} · {when.format(m.createdAt as Date)}</span>
                <p className="whitespace-pre-line">{String(m.text)}</p>
              </li>
            ))}
          </ol>
          {view.shared.length > 0 ? <p className="text-faint text-[0.8125rem]">Shared by the trader: {view.shared.map((s) => `${String(s.kind)} ${String(s.itemId)}`).join(", ")}</p> : null}
          <Act action={replyToTraderAction} issueId={id} label="Send reply">
            <textarea name="message" required rows={3} className={input} aria-label="Reply to the trader" />
            <label className="text-small flex items-center gap-2">
              <input type="checkbox" name="waitForTrader" /> Wait for the trader (closes after 14 days with no reply)
            </label>
          </Act>
        </Card>

        <Card className="gap-4">
          <h2 className="text-text font-medium">Internal notes (team only)</h2>
          <ol className="flex flex-col gap-2">
            {view.notes.map((n) => (
              <li key={n.id} className="text-small">
                <span className="text-faint">{String(n.author)} · {when.format(n.createdAt as Date)}</span>
                <p className="whitespace-pre-line">{String(n.text)}</p>
              </li>
            ))}
          </ol>
          <Act action={addInternalNoteAction} issueId={id} label="Add note">
            <textarea name="note" required rows={2} className={input} aria-label="Internal note" />
          </Act>
        </Card>

        <Card className="gap-4">
          <h2 className="text-text font-medium">Actions</h2>
          <Act action={acceptIssueAction} issueId={id} label="Accept (team on it)" />
          <Act action={reassignIssueAction} issueId={id} label="Reassign">
            <input name="toEmail" required className={input} aria-label="Reassign to (a support admin)" />
          </Act>
          <Act action={handOffToEngineeringAction} issueId={id} label="Hand off to Engineering">
            <textarea name="evidence" required minLength={10} rows={2} className={input} aria-label="Evidence for Engineering" />
          </Act>
          <Act action={markFixedAction} issueId={id} label="Mark fixed">
            <label className="text-small flex items-center gap-2">
              <input type="checkbox" name="kingApproved" required /> King has approved this fix
            </label>
            <input name="approvalReference" required minLength={3} className={input} aria-label="Where King approved" />
          </Act>
          <Act action={reopenIssueAction} issueId={id} label="Reopen" />
          <Act action={linkDuplicateAction} issueId={id} label="Link as duplicate of">
            <input name="otherId" required className={input} aria-label="Other issue ID" />
          </Act>
          {row.holdOutOfSync ? (
            <>
              <Act action={reapplyHoldAction} issueId={id} label="Re-apply hold" disabled={!holdStatus.available} />
              <Act action={liftOutOfSyncHoldAction} issueId={id} label={issue.accountDeleted ? "Lift hold (deletes this record now)" : "Lift hold"} disabled={!holdStatus.available} />
            </>
          ) : issue.holdReason ? (
            <>
              <Act action={markHoldReviewedAction} issueId={id} label="Mark hold reviewed" disabled={!holdStatus.available} />
              <Act action={liftHoldAction} issueId={id} label={issue.accountDeleted ? "Lift hold (deletes this record now)" : "Lift hold"} disabled={!holdStatus.available} />
            </>
          ) : (
            <Act action={placeHoldAction} issueId={id} label="Place hold" disabled={!holdStatus.available}>
              <select name="reason" required disabled={!holdStatus.available} className={input} aria-label="Hold reason">
                {HOLD_REASONS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </Act>
          )}
        </Card>

        <Card className="gap-4">
          <h2 className="text-text font-medium">Audit trail</h2>
          <ol className="flex flex-col gap-1">
            {view.audit.map((a) => (
              <li key={a.id} className="text-[0.8125rem]">
                {when.format(a.at as Date)} · {String(a.actor)} · {String(a.action)}
                {a.from || a.to ? ` · ${String(a.from ?? "")} → ${String(a.to ?? "")}` : ""}
              </li>
            ))}
          </ol>
          {issue.evidence ? <p className="text-faint text-[0.8125rem]">Engineering evidence: {issue.evidence}</p> : null}
          {issue.kingApproval ? <p className="text-faint text-[0.8125rem]">King&apos;s approval recorded by {issue.kingApproval.recordedBy}: {issue.kingApproval.reference}</p> : null}
        </Card>
      </div>
    </AppPage>
  );
}
