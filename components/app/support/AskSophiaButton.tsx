"use client";

import { useRef, useState } from "react";

import { ASK_SOPHIA } from "@/lib/support/copy";

import { SophiaPopup } from "./SophiaPopup";

type PopupState = "closed" | "open" | "minimized";

/**
 * SUP-001 / SUP-UI-002: the floating Ask Sophia button (Sophia's face, as on the About page) and
 * the compact chat it opens. It never navigates: the full page at /app/support and its deep
 * links are reached from Settings and from "Talk to a person". Rendered only inside the signed-in
 * /app shell, outside the paid-access gate, so a locked-out trader can still reach Sophia.
 * Minimize keeps the conversation (the popup stays mounted, hidden); Close forgets it.
 */
export function AskSophiaButton() {
  const [state, setState] = useState<PopupState>("closed");
  const button = useRef<HTMLButtonElement>(null);

  function hide(next: "closed" | "minimized") {
    setState(next);
    button.current?.focus();
  }

  return (
    <>
      <button
        ref={button}
        type="button"
        aria-expanded={state === "open"}
        aria-controls="sophia-popup"
        onClick={() => setState(state === "open" ? "minimized" : "open")}
        className="bg-surface border-line-strong text-text hover:bg-surface-raised focus-visible:outline-accent fixed right-4 bottom-4 z-40 inline-flex size-12 cursor-pointer items-center justify-center rounded-full border p-1 text-small font-medium shadow-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 lg:bottom-6 lg:size-auto lg:h-12 lg:justify-start lg:gap-2.5 lg:py-1 lg:pr-4 lg:pl-1"
      >
        {/* A plain <img>: the image component is not on the support import allow-list (tests/support-separation). */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/team-sophia.webp" alt="" width={40} height={40} className="size-10 rounded-full object-cover object-[50%_18%]" />
        {/* Below lg, Sophia's face alone in the corner, so the pill never covers a card; the name stays for screen readers. */}
        <span className="sr-only lg:not-sr-only">{ASK_SOPHIA}</span>
      </button>
      {state !== "closed" ? <SophiaPopup open={state === "open"} onMinimize={() => hide("minimized")} onClose={() => hide("closed")} /> : null}
    </>
  );
}
