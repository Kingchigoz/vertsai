import Link from "next/link";

import { buttonClassName } from "@/components/ui/Button";
import { CONTACT_EMAIL } from "@/lib/contact";
import { EMAIL_FALLBACK, SOPHIA_NAME, TALK_TO_PERSON } from "@/lib/support/copy";

import { SophiaBadge } from "./SophiaBadge";

/**
 * SUP-001: the header of every Sophia screen: her name with the AI assistant label right beside
 * it, and "Talk to a person" (with the email fallback). tests/support-screens holds every Sophia
 * page to rendering this.
 */
export function SophiaHeader({ line, chatId }: { line?: string; chatId?: string | null }) {
  const person = chatId ? `/app/support/person?chat=${encodeURIComponent(chatId)}` : "/app/support/person";
  return (
    <header className="flex flex-wrap items-start justify-between gap-4">
      <div className="max-w-2xl">
        <div className="flex items-center gap-2.5">
          <h1 className="text-[clamp(1.75rem,3.2vw,2.5rem)] leading-[1.05] font-semibold tracking-[-0.03em]">{SOPHIA_NAME}</h1>
          <SophiaBadge />
        </div>
        {line ? <p className="text-muted mt-3 text-[0.9375rem] leading-relaxed">{line}</p> : null}
      </div>
      <div className="flex flex-col items-end gap-1">
        <Link href={person} className={buttonClassName({ variant: "secondary", size: "sm" })}>
          {TALK_TO_PERSON}
        </Link>
        <a href={`mailto:${CONTACT_EMAIL}`} className="text-faint hover:text-text text-[0.8125rem]">
          {EMAIL_FALLBACK}
        </a>
      </div>
    </header>
  );
}
