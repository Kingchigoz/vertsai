/** SUP-001: how the dashboard shows a trader: first letter of the name and of the domain only (t***@e***). */
export function maskEmail(email: string | null | undefined): string {
  if (!email) return "unknown";
  const at = email.lastIndexOf("@");
  if (at <= 0 || at === email.length - 1) return "unknown";
  const name = email.slice(0, at).trim();
  const domain = email.slice(at + 1).trim();
  if (!name || !domain) return "unknown";
  return `${name[0]!.toLowerCase()}***@${domain[0]!.toLowerCase()}***`;
}
