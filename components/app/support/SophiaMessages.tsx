import Link from "next/link";

import { SOPHIA_NAME } from "@/lib/support/copy";
import { messageParts } from "@/lib/support/inline-code";

import { SophiaBadge } from "./SophiaBadge";

/** Sophia's and the team's words: an inline `/app/...` path is an in-app link, other `code` loses its backticks. */
function MessageText({ text }: { text: string }) {
  return (
    <>
      {messageParts(text).map((part, i) =>
        part.kind === "link" ? (
          <Link key={i} className="text-text underline underline-offset-4 break-words" href={part.href}>
            {part.href}
          </Link>
        ) : (
          part.text
        ),
      )}
    </>
  );
}

/** A conversation as the trader sees it: their words, Sophia's (labelled AI), and the team's. */
export function SophiaMessages({ messages }: { messages: { id: string; from: "trader" | "sophia" | "team"; text: string }[] }) {
  if (messages.length === 0) return null;
  return (
    <ol className="flex flex-col gap-3">
      {messages.map((m) => (
        <li key={m.id} className={m.from === "trader" ? "bg-surface-raised ml-auto max-w-xl rounded-2xl px-4 py-3" : "bg-surface border-line mr-auto max-w-xl rounded-2xl border px-4 py-3"}>
          <div className="text-faint mb-1 flex items-center gap-2 text-[0.75rem]">
            {m.from === "trader" ? "You" : m.from === "team" ? "Vertsai team" : (
              <>
                {SOPHIA_NAME} <SophiaBadge />
              </>
            )}
          </div>
          <p className="text-text text-small leading-relaxed whitespace-pre-line">{m.from === "trader" ? m.text : <MessageText text={m.text} />}</p>
        </li>
      ))}
    </ol>
  );
}
