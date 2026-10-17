"use client";

import { getLimitedUseToken } from "firebase/app-check";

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

export function SophiaAskForm({ chatId }: { chatId: string | null }) {
  return (
    <form
      action={async (formData) => {
        formData.set("appCheckToken", await sophiaAppCheckToken());
        await askSophiaAction(formData);
      }}
      className="flex flex-col gap-3"
    >
      {chatId ? <input type="hidden" name="chatId" value={chatId} /> : null}
      <label htmlFor="sophia-question" className="text-text text-small font-medium">
        Your question
      </label>
      <textarea
        id="sophia-question"
        name="question"
        required
        maxLength={4000}
        rows={3}
        className="bg-surface border-line-strong text-text rounded-xl border px-4 py-3 text-small"
      />
      <div>
        <Button type="submit" variant="primary" size="md">
          {ASK_SOPHIA}
        </Button>
      </div>
    </form>
  );
}
