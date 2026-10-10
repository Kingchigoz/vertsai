"use client";

import Link from "next/link";
import { ArrowRight, LoaderCircle, type LucideIcon } from "lucide-react";

import { cn } from "@/lib/cn";
import { FOCUS_AREAS, type FocusId } from "@/lib/coach";
import type { Subject } from "@/lib/coach-room";
import type { RoomStarters, Starter } from "@/lib/firestore/coach-context";

import { ChooseAnother } from "./ChooseSheet";
import { KIND_ICONS } from "./parts";
import { StartForm } from "./StartForm";

/**
 * Where coaching can start: one line each, drawn from the trader's own records. Each opens
 * a conversation about that thing, with Vertsai's facts already beside it and the coach's
 * first question waiting. Rows, not cards: a coach offers a few ways in, not a dashboard.
 */
export function Starters({ starters, focus, coachName }: { starters: RoomStarters; focus: readonly FocusId[]; coachName: string }) {
  return (
    <section aria-labelledby="coach-starters" className="mt-12">
      <h2 id="coach-starters" className="text-body font-semibold">
        Or start from
      </h2>
      <ul className="divide-line border-line mt-3 divide-y border-y">
        {starters.trade ? (
          <StarterRow starter={starters.trade} choose="trade" />
        ) : null}
        {starters.day ? <StarterRow starter={starters.day} choose="day" /> : null}
        {starters.week ? <StarterRow starter={starters.week} choose="week" /> : null}
        {!starters.hasTrades ? (
          <li className="grid grid-cols-[2.5rem_minmax(0,1fr)] items-center gap-x-4 py-4">
            <IconTile icon={KIND_ICONS.trade} muted />
            <p className="text-muted text-small leading-relaxed">
              Reviews of trades, days and weeks start from what you record.{" "}
              <Link href="/app/trades" className="text-text underline underline-offset-4 hover:no-underline">
                Record or import a trade
              </Link>{" "}
              and {coachName} can go through it with you.
            </p>
          </li>
        ) : null}
        <FocusRow focus={focus} />
        <StarterRow
          starter={{
            subject: { kind: "prepare" },
            title: "Before you trade",
            detail: "Your focus, what you've agreed and your playbook, before you start.",
          }}
        />
      </ul>
    </section>
  );
}

function IconTile({ icon: Icon, muted }: { icon: LucideIcon; muted?: boolean }) {
  return (
    <span className="border-line bg-surface inline-flex size-10 items-center justify-center rounded-xl border">
      <Icon className={cn("size-[18px]", muted ? "text-faint" : "text-accent in-[[data-theme=light]]:text-accent-deep")} strokeWidth={1.75} aria-hidden="true" />
    </span>
  );
}

function StarterRow({ starter, choose }: { starter: Starter; choose?: "trade" | "day" | "week" }) {
  /* The row is one surface: its hover and press tint run under "Choose" too, edge to edge. */
  return (
    <li className="-mx-3 flex items-center gap-1 rounded-xl pr-2 transition-colors duration-150 hover:bg-surface/70 has-[button[type=submit]:active]:bg-surface">
      <StartForm subject={starter.subject} className="min-w-0 flex-1">
        {({ pending, error }) => (
          <>
            <button
              type="submit"
              disabled={pending}
              className="group focus-visible:ring-accent/60 grid w-full grid-cols-[2.5rem_minmax(0,1fr)_auto] items-center gap-x-4 rounded-xl py-3.5 pl-3 text-left focus-visible:ring-2 focus-visible:outline-none"
            >
              <IconTile icon={KIND_ICONS[starter.subject.kind]} />
              <span className="min-w-0">
                <span className="block text-body leading-snug font-medium">{starter.title}</span>
                <span className="text-muted mt-0.5 block text-small leading-snug">
                  {starter.detail}
                  {starter.flag ? <span className="text-text font-medium"> · {starter.flag}</span> : null}
                </span>
              </span>
              {pending ? (
                <span className="text-muted inline-flex items-center gap-1.5 pr-1 text-small">
                  <LoaderCircle className="size-4 motion-safe:animate-spin" aria-hidden="true" />
                  Opening
                </span>
              ) : (
                /* On a phone, a row that offers "Choose" lets the words stand alone: the whole row is the way in. */
                <ArrowRight
                  className={cn("text-faint mr-1 size-4 transition-[color,transform] duration-150 group-hover:translate-x-0.5 group-hover:text-text", choose && "max-sm:hidden")}
                  aria-hidden="true"
                />
              )}
            </button>
            {error ? <p className="text-error pb-3 pl-[4.25rem] text-small">{error}</p> : null}
          </>
        )}
      </StartForm>
      {choose ? (
        <ChooseAnother
          kind={choose}
          className="text-muted hover:text-text hover:bg-bg/60 focus-visible:ring-accent/60 inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3 text-small transition-colors focus-visible:ring-2 focus-visible:outline-none"
        />
      ) : null}
    </li>
  );
}

function FocusRow({ focus }: { focus: readonly FocusId[] }) {
  if (focus.length === 0) return null;
  return (
    <li className="grid grid-cols-[2.5rem_minmax(0,1fr)] items-center gap-x-4 py-3.5">
      <IconTile icon={KIND_ICONS.focus} />
      <div className="min-w-0">
        <p className="text-body leading-snug font-medium">Work on what you asked for</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {focus.map((id) => {
            const subject: Subject = { kind: "focus", focus: id };
            return (
              <StartForm key={id} subject={subject}>
                {({ pending, error }) => (
                  <button
                    type="submit"
                    disabled={pending}
                    title={error ?? undefined}
                    className={cn(
                      "border-line-strong hover:bg-surface-raised hover:border-accent/40 focus-visible:ring-accent/60 inline-flex h-8 items-center gap-1.5 rounded-full border px-3.5 text-small transition-[background-color,border-color,transform] duration-150 focus-visible:ring-2 focus-visible:outline-none active:scale-[0.97]",
                      error && "border-error/60",
                    )}
                  >
                    {pending ? <LoaderCircle className="size-3.5 motion-safe:animate-spin" aria-hidden="true" /> : null}
                    {FOCUS_AREAS.find((a) => a.id === id)!.label}
                  </button>
                )}
              </StartForm>
            );
          })}
        </div>
      </div>
    </li>
  );
}
