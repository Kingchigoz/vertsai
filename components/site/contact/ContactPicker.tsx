"use client";

import { useState } from "react";

import { CONTACT_EMAIL } from "@/lib/contact";

/**
 * Contact: choose what the message is about, see what helps us answer it, then open an
 * email already addressed, with the subject and a few prompts filled in. The prompts are
 * a fixed template; nothing the visitor has typed or done goes into the link.
 *
 * Light on the browser: a state change and a short crossfade, nothing else moves.
 */

const REASONS = [
  {
    id: "issue",
    label: "Something not working",
    helps: ["What you were doing", "Which screen you were on", "What you expected to happen", "A screenshot, if you can"],
    prompts: "What I was doing:\n\nWhich screen:\n\nWhat I expected:\n\nWhat happened instead:\n",
  },
  {
    id: "account",
    label: "Your account",
    helps: ["Write from the email you sign in with", "Signing in, your trial, or what Vertsai keeps about you", "Never your password or card details"],
    prompts: "My question about my account:\n",
  },
  {
    id: "idea",
    label: "An idea",
    helps: ["What you wish Vertsai did, or did differently", "How you trade", "Where it would help you"],
    prompts: "My idea:\n\nHow I trade:\n\nWhere it would help:\n",
  },
] as const;

export function ContactPicker() {
  const [id, setId] = useState<(typeof REASONS)[number]["id"]>("issue");
  const reason = REASONS.find((r) => r.id === id)!;
  const href = `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(reason.label)}&body=${encodeURIComponent(reason.prompts)}`;

  return (
    <div className="s-pbx__card s-ct">
      <p className="font-medium">What is it about?</p>
      <div role="group" aria-label="What your message is about" className="mt-3 flex flex-wrap gap-2">
        {REASONS.map((r) => (
          <button
            key={r.id}
            type="button"
            className="s-chip"
            aria-pressed={r.id === id}
            onClick={() => setId(r.id)}
          >
            {r.label}
          </button>
        ))}
      </div>

      <div key={reason.id} className="s-ct__helps mt-5">
        <p className="s-small">What helps us answer</p>
        <ul className="mt-2.5 grid gap-2">
          {reason.helps.map((h) => (
            <li key={h} className="flex gap-3 text-[0.9375rem]">
              <span className="mt-[0.55em] size-1.5 shrink-0 rounded-full bg-[var(--s-emerald)]" aria-hidden="true" />
              {h}
            </li>
          ))}
        </ul>
      </div>

      <a href={href} className="s-btn s-btn--primary mt-6 w-full justify-center">
        Write to us about this
      </a>
      <p className="s-faint mt-3 text-[0.8125rem] leading-relaxed">
        Opens your email app with the subject filled in and a few prompts to answer.
      </p>
    </div>
  );
}

/** The address itself, with a one-tap copy for anyone not using a mail app. */
export function CopyEmail() {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <a href={`mailto:${CONTACT_EMAIL}`} className="s-h3 s-link">
        {CONTACT_EMAIL}
      </a>
      <button
        type="button"
        className="s-chip"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(CONTACT_EMAIL);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          } catch {
            setCopied(false);
          }
        }}
      >
        <span aria-live="polite">{copied ? "Copied" : "Copy address"}</span>
      </button>
    </div>
  );
}
