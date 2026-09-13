import { cn } from "@/lib/cn";

/**
 * A checkbox in Vertsai's own materials.
 *
 * The native control is painted by the operating system, and `accent-color` only tints
 * it once it is checked — so an unchecked box stayed a bright white square on a dark
 * surface, the single loudest thing on a screen built to be quiet. Stripping the
 * appearance and drawing it from the existing tokens is what puts it back in the page.
 *
 * Unchecked is the surface showing through a hairline. Checked fills with the same
 * emerald the primary action uses, with the tick knocked out in the page's own ground —
 * the dark-on-emerald pairing the Get started button already establishes. The partial
 * state a select-all needs is a dash in the same materials.
 *
 * Both marks are drawn with pseudo-elements rather than an icon or an inline image: no
 * asset to ship, no second element in the markup, and the control stays a single input
 * that the browser, the keyboard and a screen reader all still understand. Focus is
 * left to the global focus-visible rule, which is already an emerald ring.
 *
 * No new colour is introduced. Every value here is a token that was already in use.
 */
export const CHECKBOX_CLASS = [
  "relative size-3.5 shrink-0 cursor-pointer appearance-none rounded-[4px] border",
  "border-line-strong bg-transparent transition-colors duration-150",
  "hover:border-muted",
  "checked:border-accent checked:bg-accent",
  "indeterminate:border-accent indeterminate:bg-accent",
  "disabled:cursor-not-allowed disabled:opacity-50",
  // The tick.
  "after:absolute after:top-[1px] after:left-[4px] after:h-[7px] after:w-[3px] after:rotate-45",
  "after:border-r-2 after:border-b-2 after:border-bg after:opacity-0 after:content-['']",
  "after:transition-opacity after:duration-150",
  "checked:after:opacity-100 indeterminate:after:opacity-0",
  // The dash, for a partly-selected set.
  "before:absolute before:top-1/2 before:left-1/2 before:h-[2px] before:w-[7px]",
  "before:-translate-x-1/2 before:-translate-y-1/2 before:rounded-full before:bg-bg",
  "before:opacity-0 before:content-['']",
  "indeterminate:before:opacity-100",
].join(" ");

/**
 * The control itself.
 *
 * Nothing but an input with the house style on it — no wrapper, no label, no layout
 * opinion — because the three places that use it sit in very different arrangements: a
 * table cell, a stacked option row, a line of prose. Each one positions it; this only
 * decides what it looks like.
 *
 * `type` is applied after the spread so a caller cannot accidentally turn it into
 * something that is not a checkbox and inherit checkbox styling for it.
 */
export function Checkbox({
  className,
  ...props
}: React.InputHTMLAttributes<HTMLInputElement> & {
  ref?: React.Ref<HTMLInputElement>;
}) {
  return <input {...props} type="checkbox" className={cn(CHECKBOX_CLASS, className)} />;
}
