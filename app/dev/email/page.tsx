import { notFound } from "next/navigation";

import { passwordResetEmail } from "@/lib/email/password-reset";

/**
 * Dev-only preview of Vertsai's emails, at desktop and phone width, with example data.
 * Nothing is sent. A production build serves a 404.
 */
export default function EmailPreviewPage() {
  if (process.env.NODE_ENV !== "development") notFound();
  const mail = passwordResetEmail({
    link: "https://vertsai.com/reset?oobCode=EXAMPLE_ONLY",
    email: "trader@example.com",
  });

  return (
    <main className="bg-bg text-text min-h-screen p-8">
      <p className="text-muted text-small">Preview only. Example data; nothing is sent.</p>
      <h1 className="text-title mt-2">Password reset email</h1>
      <p className="text-muted mt-1">
        Subject: <span className="text-text">{mail.subject}</span>
      </p>
      <p className="text-faint text-small mt-1">Inbox preview line: {mail.preheader}</p>

      <div className="mt-8 flex flex-wrap items-start gap-8">
        <figure>
          <figcaption className="text-muted text-small mb-2">Desktop</figcaption>
          <iframe title="Desktop" srcDoc={mail.html} className="border-line h-[760px] w-[640px] rounded-xl border" />
        </figure>
        <figure>
          <figcaption className="text-muted text-small mb-2">Phone</figcaption>
          <iframe title="Phone" srcDoc={mail.html} className="border-line h-[760px] w-[375px] rounded-xl border" />
        </figure>
        <figure className="max-w-md">
          <figcaption className="text-muted text-small mb-2">Plain text version</figcaption>
          <pre className="bg-surface border-line text-small rounded-xl border p-5 whitespace-pre-wrap">{mail.text}</pre>
        </figure>
      </div>
    </main>
  );
}
