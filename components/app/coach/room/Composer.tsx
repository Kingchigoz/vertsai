"use client";

import { ArrowUp, LoaderCircle } from "lucide-react";
import { useLayoutEffect, useRef } from "react";

import { cn } from "@/lib/cn";
import { MESSAGE_MAX } from "@/lib/coach-room";

/**
 * Where the trader writes to their coach. Lives inside a <form>: Enter sends (by submitting
 * that form), Shift+Enter starts a new line, and the box grows with what is written up to
 * a limit, then scrolls.
 *
 * Two different waits, shown differently:
 *   pending   the trader's own words are still on their way: the button says so (a spinner)
 *   locked    their words are in and the coach is replying: nothing more can be sent yet, but
 *             the button only rests. The coach's "is thinking" says what is happening; a
 *             spinner here as well would read as the message still uploading.
 */
export function Composer({
  value,
  onChange,
  placeholder,
  pending,
  locked = false,
  followEnd = false,
  disabled,
  autoFocus,
  label,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  pending: boolean;
  locked?: boolean;
  /** Pinned at the foot of a conversation: growing keeps a reader at the end of the page there. */
  followEnd?: boolean;
  disabled?: boolean;
  autoFocus?: boolean;
  label: string;
  className?: string;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);

  /*
   * Grow with the text: reset, then take the content's own height, capped by max-height. Pinned
   * under a conversation, a trader reading at the end of the page stays at the end as it grows,
   * so a long answer pushes the conversation up instead of climbing over the words it answers.
   */
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return;
    const page = document.scrollingElement;
    const atEnd = followEnd && page !== null && page.scrollHeight - page.clientHeight - page.scrollTop < 4;
    box.style.height = "auto";
    box.style.height = `${box.scrollHeight}px`;
    /* A scrollbar only once the text outgrows the box: otherwise an empty track stands at its edge. */
    box.style.overflowY = box.scrollHeight > box.clientHeight ? "auto" : "hidden";
    if (atEnd) page.scrollTop = page.scrollHeight;
  }, [value, followEnd]);

  const length = [...value].length;
  const near = length > MESSAGE_MAX * 0.85;
  const over = length > MESSAGE_MAX;
  const empty = value.trim().length === 0;

  return (
    <div
      className={cn(
        "border-line-strong bg-surface focus-within:border-accent/50 focus-within:ring-accent/15 relative rounded-[1.375rem] border shadow-[0_4px_14px_-8px_rgb(0_0_0/0.22)] transition-[border-color,box-shadow] duration-200 focus-within:ring-4",
        className,
      )}
    >
      <label className="sr-only" htmlFor="coach-composer">
        {label}
      </label>
      <textarea
        id="coach-composer"
        ref={ref}
        name="message"
        rows={1}
        value={value}
        autoFocus={autoFocus}
        disabled={disabled}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            if (!pending && !locked && !empty && !over) event.currentTarget.form?.requestSubmit();
          }
        }}
        className="placeholder:text-faint block max-h-[40vh] min-h-[3.5rem] w-full resize-none bg-transparent py-4 pr-16 pl-5 text-body leading-relaxed outline-none disabled:opacity-60"
      />
      <div className="absolute right-2.5 bottom-2.5 flex items-center gap-2">
        {near ? (
          <span className={cn("text-[0.75rem] tabular-nums", over ? "text-error" : "text-faint")} aria-live="polite">
            {length.toLocaleString("en-US")}/{MESSAGE_MAX.toLocaleString("en-US")}
          </span>
        ) : null}
        <button
          type="submit"
          disabled={pending || locked || empty || over || disabled}
          className="bg-accent text-on-accent focus-visible:ring-accent/60 focus-visible:ring-offset-surface disabled:bg-surface-raised disabled:text-faint inline-flex size-10 items-center justify-center rounded-full transition-[background-color,color,transform] duration-150 focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none active:scale-95 disabled:active:scale-100"
        >
          {pending ? (
            <LoaderCircle className="size-[18px] motion-safe:animate-spin" strokeWidth={2} aria-hidden="true" />
          ) : (
            <ArrowUp className="size-[18px]" strokeWidth={2.25} aria-hidden="true" />
          )}
          <span className="sr-only">{pending ? "Sending" : "Send"}</span>
        </button>
      </div>
    </div>
  );
}
