import { TRIAL } from "@/lib/pricing";
import { cn } from "@/lib/cn";

/**
 * The trial as two dated facts on a rail rather than a badge.
 *
 * "7-day free trial" tells a visitor nothing about the day that actually worries them,
 * which is the seventh. Drawing the span with a filled node at the start and an open
 * one at the end says when the charge begins before anyone has to ask, and it reuses
 * the spine-and-node device the rest of the site already uses for anything that
 * happens in sequence.
 *
 * The two facts stack below `sm`: side by side they had about 90px each inside the
 * card on a small phone, which is not a measure.
 */
export function PriceTrialRail({ className }: { className?: string }) {
  return (
    <div className={cn(className)}>
      <div aria-hidden="true" className="flex items-center">
        <span className="bg-accent size-[7px] shrink-0 rounded-full" />
        <span className="from-accent/50 to-line-strong h-px flex-1 bg-linear-to-r" />
        <span className="border-line-strong bg-surface size-[7px] shrink-0 rounded-full border" />
      </div>

      <dl className="mt-3.5 flex flex-col gap-3.5 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
        <div>
          <dt className="label text-accent">{TRIAL.start.day}</dt>
          <dd className="text-muted mt-2 text-small">{TRIAL.start.detail}</dd>
        </div>
        <div className="sm:text-right">
          <dt className="label text-faint">{TRIAL.end.day}</dt>
          <dd className="text-muted mt-2 text-small">{TRIAL.end.detail}</dd>
        </div>
      </dl>
    </div>
  );
}
