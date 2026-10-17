/**
 * SUP-001: Incident Response routing. A critical issue (app down, data lost or wrong, login
 * failure, payment failure, security) is recorded with `urgent: true` and appears in the
 * dashboard's Incident Response queue (/app/admin/support?view=incident). That is the whole of the
 * routing in this release: King ruled out automatic emails and messages.
 *
 * notifyIncidentResponse is the hook point for a future notification (open question: who is told,
 * and how). It deliberately does nothing today and must stay free of any network call until that
 * is decided.
 */
import type { SupportIssue } from "./model.ts";

export async function notifyIncidentResponse(issue: Pick<SupportIssue, "id" | "urgent">): Promise<void> {
  void issue;
}
