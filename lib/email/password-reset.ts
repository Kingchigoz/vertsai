/**
 * The Vertsai password reset email: subject, HTML and plain text.
 *
 * Designed by Claude for King (2026-10-14) to replace Firebase's fixed template once
 * Vertsai sends its own mail. NOT WIRED YET. Codex: generate the link on the server with
 * the Admin SDK (`getAuth().generatePasswordResetLink(email, actionCodeSettings)`), send
 * this through an email provider from a verified vertsai.com address, and keep
 * `requestPasswordReset` (lib/auth/client.ts) answering the same for unknown addresses.
 *
 * Email clients support little CSS: the layout is tables with inline styles and
 * bgcolor attributes, no web fonts, no SVG, no images (the wordmark is set in text, so
 * nothing is blocked or broken when images are off). Dark by design, with
 * `color-scheme: dark` declared so clients that respect it do not invert it.
 */

const C = {
  ground: "#0a0b0b",
  card: "#15191a",
  line: "#262c2e",
  text: "#f5f7fa",
  muted: "#9aa3ad",
  faint: "#868f9a",
  emerald: "#14d1a1",
  onEmerald: "#06120e",
};
const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif";
const SUPPORT = "support@vertsai.com";

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);
}

export function passwordResetEmail({ link, email }: { link: string; email: string }) {
  const subject = "Reset your Vertsai password";
  const preheader = "Use this link to choose a new password. If you did not ask, ignore this email.";
  const safeLink = escapeHtml(link);
  const safeEmail = escapeHtml(email);

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark">
<meta name="supported-color-schemes" content="dark">
<title>${subject}</title>
<style>:root{color-scheme:dark;supported-color-schemes:dark}a{color:${C.emerald}}@media (max-width:520px){.pad{padding:28px 22px!important}.h1{font-size:24px!important}}</style>
</head>
<body style="margin:0;padding:0;background:${C.ground};" bgcolor="${C.ground}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:${C.ground};">${preheader}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.ground}" style="background:${C.ground};">
  <tr>
    <td align="center" style="padding:40px 16px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px;">
        <tr>
          <td style="padding:0 4px 24px;font-family:${FONT};font-size:15px;letter-spacing:6px;color:${C.text};">
            VERTS<span style="color:${C.emerald};">A</span>I
          </td>
        </tr>
        <tr>
          <td class="pad" bgcolor="${C.card}" style="background:${C.card};border:1px solid ${C.line};border-radius:18px;padding:36px 36px 32px;font-family:${FONT};">
            <h1 class="h1" style="margin:0;font-size:26px;line-height:1.2;font-weight:600;letter-spacing:-0.4px;color:${C.text};">Reset your password</h1>
            <p style="margin:14px 0 0;font-size:15px;line-height:1.6;color:${C.muted};">
              Someone asked to reset the password for the Vertsai account <span style="color:${C.text};">${safeEmail}</span>. If that was you, choose a new one below.
            </p>
            <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:28px 0 0;">
              <tr>
                <td bgcolor="${C.emerald}" style="background:${C.emerald};border-radius:999px;">
                  <a href="${safeLink}" style="display:inline-block;padding:14px 28px;font-family:${FONT};font-size:15px;font-weight:600;color:${C.onEmerald};text-decoration:none;border-radius:999px;">Choose a new password</a>
                </td>
              </tr>
            </table>
            <p style="margin:24px 0 0;font-size:13px;line-height:1.6;color:${C.faint};">
              The link works once and expires soon. If the button does not open, copy this into your browser:<br>
              <a href="${safeLink}" style="color:${C.emerald};word-break:break-all;">${safeLink}</a>
            </p>
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:28px 0 0;">
              <tr><td style="border-top:1px solid ${C.line};font-size:0;line-height:0;">&nbsp;</td></tr>
            </table>
            <p style="margin:20px 0 0;font-size:14px;line-height:1.6;color:${C.muted};">
              <span style="color:${C.text};">Did not ask for this?</span> Ignore this email. Your password stays the same, and nobody can change it without this link.
            </p>
          </td>
        </tr>
        <tr>
          <td style="padding:22px 4px 0;font-family:${FONT};font-size:12px;line-height:1.6;color:${C.faint};">
            Vertsai will never ask for your password or card details by email.<br>
            Questions? Write to <a href="mailto:${SUPPORT}" style="color:${C.muted};">${SUPPORT}</a>.
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>
</body>
</html>`;

  const text = `Reset your Vertsai password

Someone asked to reset the password for the Vertsai account ${email}. If that was you, choose a new one here:

${link}

The link works once and expires soon.

Did not ask for this? Ignore this email. Your password stays the same, and nobody can change it without this link.

Vertsai will never ask for your password or card details by email.
Questions? Write to ${SUPPORT}.`;

  return { subject, preheader, html, text };
}
