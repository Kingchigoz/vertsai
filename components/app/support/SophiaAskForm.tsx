"use client";

import { getLimitedUseToken } from "firebase/app-check";
import { Send } from "lucide-react";
import { useRef, useState } from "react";
import { useFormStatus } from "react-dom";

import { Button } from "@/components/ui/Button";
import { getFirebaseAppCheck } from "@/lib/firebase-app-check";
import { ASK_SOPHIA } from "@/lib/support/copy";

import { askSophiaAction, type SophiaPopupResult } from "@/app/app/support/actions";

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
      {pending ? <span className="mr-2 inline-block size-4 animate-spin rounded-full border-2 border-current border-r-transparent" aria-hidden="true" /> : null}
      {ASK_SOPHIA}
    </Button>
  );
}

/** The popup's Send icon: disabled and aria-busy while the form's action is pending or the read-back runs. */
function SendButton({ busy }: { busy: boolean }) {
  const { pending } = useFormStatus();
  const waiting = pending || busy;
  return (
    <Button type="submit" variant="primary" size="sm" disabled={waiting} aria-busy={waiting} aria-label="Send" className="size-10 shrink-0 px-0">
      {waiting ? <span className="inline-block size-4 animate-spin rounded-full border-2 border-current border-r-transparent" aria-hidden="true" /> : <Send className="size-4" aria-hidden="true" />}
    </Button>
  );
}

function PendingStatus({ busy = false, popup }: { busy?: boolean; popup: boolean }) {
  const { pending } = useFormStatus();
  if (!pending && !busy) return null;
  return <span role="status" aria-live="polite" className={popup ? "text-muted w-full text-small" : "text-muted text-small"}>Sophia is typing…</span>;
}

/**
 * `variant="popup"` is the compact chat widget (components/app/support/SophiaPopup): the same
 * action and the same token, but it asks the server not to redirect and reports the outcome to
 * `onAsked`. Without it this is the full page's form, exactly as before.
 */
export function SophiaAskForm({
  chatId,
  variant = "page",
  inputId = "sophia-question",
  busy = false,
  onAsking,
  onAsked,
  onFailed,
}: {
  chatId: string | null;
  variant?: "page" | "popup";
  inputId?: string;
  /** Popup only: a question is in flight, so one click stays one question. */
  busy?: boolean;
  onAsking?: () => void;
  onAsked?: (result: SophiaPopupResult | void) => void | Promise<void>;
  onFailed?: () => void;
}) {
  const popup = variant === "popup";
  const requestId = useRef<HTMLInputElement>(null);
  const [popupRequestId, setPopupRequestId] = useState("");
  const [question, setQuestion] = useState("");
  return (
    <form
      onReset={popup ? (event) => event.preventDefault() : undefined}
      onSubmit={() => {
        if (requestId.current && !requestId.current.value) {
          const id = crypto.randomUUID();
          requestId.current.value = id;
          if (popup) setPopupRequestId(id);
        }
        if (popup) onAsking?.();
      }}
      action={async (formData) => {
        try {
          formData.set("appCheckToken", await sophiaAppCheckToken());
          const result = await askSophiaAction(formData);
          await onAsked?.(result);
          if (popup) {
            setQuestion("");
            setPopupRequestId("");
            if (requestId.current) requestId.current.value = "";
          }
        } catch (error) {
          if (!popup) throw error;
          onFailed?.();
        }
      }}
      className={popup ? "flex flex-wrap items-end gap-2" : "flex flex-col gap-3"}
    >
      {chatId ? <input type="hidden" name="chatId" value={chatId} /> : null}
      <input ref={requestId} type="hidden" name="requestId" value={popup ? popupRequestId : undefined} defaultValue={popup ? undefined : ""} readOnly={popup} />
      {popup ? <input type="hidden" name="surface" value="popup" /> : null}
      <label htmlFor={inputId} className={popup ? "sr-only" : "text-text text-small font-medium"}>
        Your question
      </label>
      <textarea
        id={inputId}
        name="question"
        value={popup ? question : undefined}
        onChange={(event) => {
          if (popup) setQuestion(event.target.value);
          const id = crypto.randomUUID();
          if (requestId.current) requestId.current.value = id;
          if (popup) setPopupRequestId(id);
        }}
        required
        maxLength={4000}
        rows={popup ? 2 : 3}
        onKeyDown={
          popup
            ? (event) => {
                if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  if (!busy) event.currentTarget.form?.requestSubmit();
                }
              }
            : undefined
        }
        className={
          popup
            ? "bg-surface border-line-strong text-text focus-visible:outline-accent min-w-0 flex-1 resize-none rounded-xl border px-3 py-2 text-small focus-visible:outline-2"
            : "bg-surface border-line-strong text-text rounded-xl border px-4 py-3 text-small"
        }
      />
      {popup ? (
        <SendButton busy={busy} />
      ) : (
        <div>
          <AskButton />
        </div>
      )}
      <PendingStatus busy={popup && busy} popup={popup} />
    </form>
  );
}
