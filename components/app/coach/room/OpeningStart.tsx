"use client";

import { useActionState, useState } from "react";

import { startConversationAction, type StartState } from "@/app/app/ai-coach/conversation-actions";
import { cn } from "@/lib/cn";
import { coachAppCheckToken } from "@/lib/coach-app-check-client";

import { Composer } from "./Composer";
import { CoachThinking, TraderBubble } from "./Messages";

const INITIAL: StartState = { error: null };

/**
 * The room's composer: anything the trader wants to ask, which becomes a conversation.
 *
 * While it is on its way the room turns into that conversation in place: what they wrote,
 * and their coach reading it. Everything else on the opening steps back until it arrives.
 */
export function OpeningStart({
  coachName,
  portrait,
  modelReady,
  children,
}: {
  coachName: string;
  portrait: React.ReactNode;
  modelReady: boolean;
  children: React.ReactNode;
}) {
  const [text, setText] = useState("");
  const [sent, setSent] = useState("");
  /* Starting an open conversation asks for the coach's first reply: a token is minted for it, here, on submit. */
  const [state, action, pending] = useActionState(async (previous: StartState, formData: FormData) => {
    const token = await coachAppCheckToken();
    if (token) formData.set("appCheckToken", token);
    return startConversationAction(previous, formData);
  }, INITIAL);

  return (
    <>
      <form
        action={(formData) => {
          const message = formData.get("message");
          setSent(typeof message === "string" ? message.trim() : "");
          action(formData);
        }}
        className="mt-8"
      >
        <input type="hidden" name="kind" value="open" />
        <Composer
          value={text}
          onChange={setText}
          pending={pending && !modelReady}
          locked={pending && modelReady}
          label={`Message ${coachName}`}
          placeholder={`Ask ${coachName} about your trading…`}
        />
        <div aria-live="polite" className="mt-2.5 min-h-5 px-1 text-small">
          {!pending && state.error ? (
            <p className="text-error">{state.error}</p>
          ) : !modelReady ? (
            <p className="text-faint">
              {coachName} can&apos;t reply yet: Coach&apos;s AI connection isn&apos;t set up. What you write is kept.
            </p>
          ) : null}
        </div>
      </form>

      {pending ? (
        <div className="mt-8 grid gap-6" aria-live="polite">
          <TraderBubble text={sent} provisional />
          {modelReady ? <CoachThinking name={coachName} portrait={portrait} /> : null}
        </div>
      ) : null}

      <div className={cn("transition-opacity duration-200", pending && "pointer-events-none opacity-30")} inert={pending}>
        {children}
      </div>
    </>
  );
}
