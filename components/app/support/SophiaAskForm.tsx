"use client";

import { getLimitedUseToken } from "firebase/app-check";
import { useRef } from "react";
import { useFormStatus } from "react-dom";

import { Button } from "@/components/ui/Button";
import { getFirebaseAppCheck } from "@/lib/firebase-app-check";
import { ASK_SOPHIA } from "@/lib/support/copy";

import { askSophiaAction } from "@/app/app/support/actions";

/**
 * The question box. On send, the browser mints one limited-use App Check token for that one
 * question (only spent if Sophia's model is configured and an approved article matched); where it
 * cannot, the question still goes and Sophia answers with the article's own text.
 */
async function sophiaAppCheckToken(): Promise<string> {
  try {
    return (await getLimitedUseToken(getFirebaseAppCheck())).token;
  } catch {
    return "";
  }
}

function AskButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant="primary" size="md" disabled={pending} aria-busy={pending}>
      {ASK_SOPHIA}
    </Button>
  );
}

export function SophiaAskForm({ chatId }: { chatId: string | null }) {
  const requestId = useRef<HTMLInputElement>(null);
  return (
    <form
      onSubmit={() => {
        if (requestId.current && !requestId.current.value) requestId.current.value = crypto.randomUUID();
      }}
      action={async (formData) => {
        formData.set("appCheckToken", await sophiaAppCheckToken());
        await askSophiaAction(formData);
      }}
      className="flex flex-col gap-3"
    >
      {chatId ? <input type="hidden" name="chatId" value={chatId} /> : null}
      <input ref={requestId} type="hidden" name="requestId" defaultValue="" />
      <label htmlFor="sophia-question" className="text-text text-small font-medium">
        Your question
      </label>
      <textarea
        id="sophia-question"
        name="question"
        onChange={() => { if (requestId.current) requestId.current.value = crypto.randomUUID(); }}
        required
        maxLength={4000}
        rows={3}
        className="bg-surface border-line-strong text-text rounded-xl border px-4 py-3 text-small"
      />
      <div>
        <AskButton />
      </div>
    </form>
  );
}
