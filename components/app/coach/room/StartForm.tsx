"use client";

import { useActionState } from "react";

import { startConversationAction, type StartState } from "@/app/app/ai-coach/conversation-actions";
import type { Subject } from "@/lib/coach-room";

const INITIAL: StartState = { error: null };

/** The subject as named form fields, which is what subjectFromForm reads back on the server. */
export function SubjectFields({ subject }: { subject: Subject }) {
  return (
    <>
      {Object.entries(subject).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={String(value)} />
      ))}
    </>
  );
}

/**
 * A form that starts a conversation about `subject` and opens it. Its children are drawn
 * with whether it is on its way, so a row can say "Opening…" where it was clicked.
 */
export function StartForm({
  subject,
  className,
  children,
}: {
  subject: Subject;
  className?: string;
  children: (state: { pending: boolean; error: string | null }) => React.ReactNode;
}) {
  const [state, action, pending] = useActionState(startConversationAction, INITIAL);
  return (
    <form action={action} className={className}>
      <SubjectFields subject={subject} />
      {children({ pending, error: pending ? null : state.error })}
    </form>
  );
}
