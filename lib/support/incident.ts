/**
 * SUP-001: Incident Response routing. A critical issue (app down, data lost or wrong, login
 * failure, payment failure, security) is recorded with `urgent: true` and appears in the
 * dashboard's Incident Response queue (/app/admin/support?view=incident). That is the whole of the
 * routing in this release: King ruled out automatic emails and messages.
 *
 * notifyIncidentResponse is the hook point for a future notification. It deliberately does
 * nothing in v15 and must stay free of any network call: an admin tags Noah by hand in the
 * Incident Response group (docs/runbooks/support-urgent-issues.md). Automatic notification is
 * post-launch ticket SUP-IR-001.
 */
import type { SupportIssue } from "./model.ts";

export async function notifyIncidentResponse(issue: Pick<SupportIssue, "id" | "urgent">): Promise<void> {
  void issue;
}
