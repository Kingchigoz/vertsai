"use client";

import { ArrowRight, ListFilter, LoaderCircle } from "lucide-react";
import { useState, useTransition } from "react";

import { subjectChoicesAction } from "@/app/app/ai-coach/conversation-actions";
import { cn } from "@/lib/cn";
import type { SubjectChoice } from "@/lib/firestore/coach-context";

import { Sheet } from "./Sheet";
import { StartForm } from "./StartForm";

const TITLES = { trade: "Choose a trade", day: "Choose a day", week: "Choose a week" } as const;
const DESCRIPTIONS = {
  trade: "Your most recent trades, newest first.",
  day: "Your recent trading days, one account at a time.",
  week: "Your recent weeks, one account at a time.",
} as const;

/**
 * Another trade, day or week to start from than the one the room suggests. The choices are
 * read when the sheet opens, never with the room.
 */
export function ChooseAnother({ kind, className }: { kind: "trade" | "day" | "week"; className?: string }) {
  const [open, setOpen] = useState(false);
  const [choices, setChoices] = useState<SubjectChoice[] | null | "failed">(null);
  const [, startTransition] = useTransition();

  function show() {
    setOpen(true);
    if (choices === null || choices === "failed") {
      setChoices(null);
      startTransition(async () => {
        /* A request that fails on the way (offline, a deploy) is the sheet's own failed state, never the page's. */
        try {
          setChoices((await subjectChoicesAction(kind)) ?? "failed");
        } catch {
          setChoices("failed");
        }
      });
    }
  }

  return (
    <>
      <button type="button" onClick={show} className={className}>
        <ListFilter className="size-4 sm:hidden" strokeWidth={1.75} aria-hidden="true" />
        <span className="max-sm:sr-only">Choose</span>
        <span className="sr-only"> {kind === "trade" ? "another trade" : kind === "day" ? "another day" : "another week"}</span>
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title={TITLES[kind]} description={DESCRIPTIONS[kind]}>
        {choices === null ? (
          <ul aria-hidden="true" className="grid gap-1">
            {Array.from({ length: 6 }, (_, i) => (
              <li key={i} className="flex items-center justify-between gap-4 px-3 py-3">
                <span className="grid flex-1 gap-2">
                  <span className="bg-surface-raised h-3.5 w-2/3 rounded motion-safe:animate-pulse" />
                  <span className="bg-surface-raised h-2.5 w-1/3 rounded motion-safe:animate-pulse" />
                </span>
                <span className="bg-surface-raised h-3.5 w-14 rounded motion-safe:animate-pulse" />
              </li>
            ))}
          </ul>
        ) : choices === "failed" ? (
          <p className="text-muted px-3 py-2 text-small">These couldn&apos;t be loaded. Close this and try again.</p>
        ) : choices.length === 0 ? (
          <p className="text-muted px-3 py-2 text-small">Nothing recorded yet. Trades you record or import in Trades will appear here.</p>
        ) : (
          <ul className="grid gap-0.5">
            {choices.map((choice, index) => (
              <li key={index}>
                <StartForm subject={choice.subject}>
                  {({ pending, error }) => (
                    <>
                      <button
                        type="submit"
                        disabled={pending}
                        className="group hover:bg-surface-raised focus-visible:ring-accent/60 flex w-full items-center gap-4 rounded-xl px-3 py-3 text-left transition-colors focus-visible:ring-2 focus-visible:outline-none"
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-small font-medium">{choice.label}</span>
                          <span className="text-faint block truncate text-[0.75rem]">{choice.detail}</span>
                        </span>
                        {choice.flag ? (
                          <span
                            className={cn(
                              "shrink-0 text-small tabular-nums",
                              choice.tone === "gain" ? "text-accent" : choice.tone === "loss" ? "text-error" : "text-muted",
                            )}
                          >
                            {choice.flag}
                          </span>
                        ) : null}
                        {pending ? (
                          <LoaderCircle className="text-muted size-4 shrink-0 motion-safe:animate-spin" aria-hidden="true" />
                        ) : (
                          <ArrowRight className="text-faint group-hover:text-text size-4 shrink-0 transition-colors" aria-hidden="true" />
                        )}
                      </button>
                      {error ? <p className="text-error px-3 pb-2 text-small">{error}</p> : null}
                    </>
                  )}
                </StartForm>
              </li>
            ))}
          </ul>
        )}
      </Sheet>
    </>
  );
}
