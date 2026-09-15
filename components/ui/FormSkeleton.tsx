import { cn } from "@/lib/cn";

/**
 * The shape of a form that has not arrived yet.
 *
 * ─── Why these are not generic blocks ──────────────────────────────────────────────
 *
 * Every measurement here is taken from the control it stands in for: a field is the
 * `flex flex-col gap-2` of Field, over the `h-11 rounded-xl border` of Input and Select;
 * a section is the wide-tracked legend and its `mb-4`. So the page that arrives lands on
 * the geometry already drawn rather than pushing it around, and the wait reads as the
 * form assembling rather than as a loading screen that happens to precede one.
 *
 * ─── Quiet on purpose ──────────────────────────────────────────────────────────────
 *
 * Surfaces only, no filled bars where a control goes: an empty field is the absence of
 * an answer, which is what is actually true here. The single pulse lives on the
 * container so the whole region breathes together instead of a dozen things blinking out
 * of step, and `motion-safe:` means a trader who has asked for less motion is shown the
 * same layout perfectly still rather than a faster version of the animation.
 *
 * None of it is announced. The placeholders are `aria-hidden`, and the region that holds
 * them carries one polite status message — see the loading routes.
 */

/** A line of text that is not there yet. */
export function SkeletonLine({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cn("bg-surface rounded-md", className)} />;
}

/** One labelled control: the label line, then the control's own footprint. */
export function SkeletonField({ label = "w-24" }: { label?: string }) {
  return (
    <div className="flex flex-col gap-2">
      <SkeletonLine className={cn("h-3", label)} />
      <div aria-hidden="true" className="border-line bg-surface/40 h-11 rounded-xl border" />
    </div>
  );
}

/** A section of the form: its eyebrow, then whatever it contains. */
export function SkeletonSection({
  legend = "w-28",
  className,
  children,
}: {
  legend?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={className}>
      {/* The legend's own height: --text-label at line-height 1. */}
      <SkeletonLine className={cn("mb-4 h-[0.6875rem]", legend)} />
      {children}
    </div>
  );
}

/**
 * A choice rendered as a card rather than a control — the `rounded-xl border px-4 py-3.5`
 * pair at the top of the account form, holding a title line and a description line.
 */
export function SkeletonCard() {
  return (
    <div aria-hidden="true" className="border-line bg-surface/40 rounded-xl border px-4 py-3.5">
      <SkeletonLine className="h-4 w-32" />
      <SkeletonLine className="mt-2 h-3 w-full max-w-[13rem]" />
    </div>
  );
}

/** The submit row, under its rule, where the real form puts one. */
export function SkeletonActions() {
  return (
    <div className="border-line mt-10 flex flex-wrap items-center gap-3 border-t pt-8">
      <SkeletonLine className="h-11 w-36 rounded-xl" />
      <SkeletonLine className="h-11 w-24 rounded-xl" />
    </div>
  );
}
