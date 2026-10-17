# Support: urgent issues (Incident Response)

SUP-001. Applies to the support dashboard at `/app/admin/support` (support admins only).

## When an issue is marked urgent

An issue is urgent when the trader picks a critical category (app down, data lost or wrong, login failure, payment failure, security). Urgent issues are highlighted and listed in the Incident Response queue (`/app/admin/support?view=incident`).

1. Check the Incident Response queue whenever you open the dashboard.
2. For every new urgent issue, tag Noah by hand in the Incident Response group, with the issue ID (the first 8 characters shown in the queue) and the category. Do not paste trader details, messages or anything the trader shared.
3. Accept the issue in the dashboard so it shows as "team on it" with an owner.

The app sends no notification itself in v15: the `notifyIncidentResponse` hook (`lib/support/incident.ts`) is deliberately empty. Automatic notification is post-launch ticket SUP-IR-001.

## Response deadlines (internal only)

Deadlines are for the team and are never shown to traders.

- A critical issue (security, payment, data exposure, or a trader who's locked out, and the other urgent categories) must be accepted within 4 hours.
- Any other escalated issue must be accepted within 48 hours.
- Privacy and identity requests (CR-012 / CR-013) keep their 30-day due date from when they were received.

A missed deadline shows as overdue on the dashboard. When a deadline is missed, the admin tells Whisky, with the issue ID and which deadline was missed.
