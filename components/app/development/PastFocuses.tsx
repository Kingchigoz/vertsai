import { Check, Archive } from "lucide-react";

import { cn } from "@/lib/cn";
import type { PastFocusView } from "@/lib/development/view";

export type { PastFocusView };

/**
 * What the trader worked on before: the record that makes Development a history rather than a
 * to-do list. Each past focus as one line: what it was, when, where, and how often it was followed
 * against where it started. Nothing to click: past focuses are finished work.
 */
export function PastFocuses({ past }: { past: PastFocusView[] }) {
  return (
    <section aria-label="Past focuses" className="flex flex-col gap-3">
      <h2 className="text-text text-[0.9375rem] font-semibold">What you have worked on</h2>
      <ol className="grid gap-x-8 gap-y-1 sm:grid-cols-2 2xl:grid-cols-1">
        {past.map((p) => (
          <li key={p.id} className="border-line flex items-start gap-3 border-t py-4">
            <span aria-hidden="true" className={cn("mt-0.5 grid size-6 shrink-0 place-items-center rounded-full", p.status === "Done" ? "bg-accent/12 text-accent-ink" : "bg-text/[0.07] text-muted")}>
              {p.status === "Done" ? <Check className="size-3" strokeWidth={2.5} /> : <Archive className="size-3" strokeWidth={2.25} />}
            </span>
            <div className="min-w-0">
              <p className="text-text text-small font-medium">
                {p.title}
                <span className="text-faint ml-2 text-[0.75rem] font-normal">{p.status}</span>
              </p>
              <p className="text-muted mt-0.5 text-[0.75rem]">
                {p.period}, {p.scope}
              </p>
              <p className="text-faint mt-1 text-[0.75rem] tabular-nums">{p.result}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
