import { cn } from "@/lib/cn";
import type { FocusView } from "@/lib/development/view";

/*
 * The parts of a focus every Development screen draws the same way (the current focus, its review,
 * a past focus): a figure, and the situation track either side of the start. No client code.
 */

export function Figure({ label, value, detail, muted = false }: { label: string; value: string; detail: string; muted?: boolean }) {
  return (
    <div className="min-w-0">
      <p className="text-muted text-small">{label}</p>
      <p className={cn("mt-1 leading-none font-semibold tracking-[-0.03em] tabular-nums", muted ? "text-text/60 text-[2rem]" : "text-accent-ink text-[3rem]")}>{value}</p>
      <p className="text-faint mt-2 text-[0.75rem] tabular-nums">{detail}</p>
    </div>
  );
}

/* The start, frozen and quieter; then every situation since, still-open ones dashed. */
export function Track({ view, className }: { view: Pick<FocusView, "track" | "trackLabel" | "situation">; className?: string }) {
  const { start, since } = view.track;
  if (!start.length && !since.length) return null;
  return (
    <div className={cn("mt-7", className)}>
      <div className="flex h-16 items-end gap-[3px]" role="img" aria-label={view.trackLabel}>
        {start.map((m) => (
          <span key={`s-${m.key}`} className={cn("min-w-px flex-1 rounded-[2px] opacity-50", m.state === "followed" ? "bg-accent h-12" : "bg-text/40 h-4")} />
        ))}
        {start.length ? <span aria-hidden="true" className="bg-accent mx-1.5 h-16 w-0.5 shrink-0 rounded-full" /> : null}
        {since.length ? (
          since.map((m) => (
            <span
              key={`n-${m.key}`}
              className={cn("min-w-px flex-1 rounded-[2px]", m.state === "followed" ? "bg-accent h-12" : m.state === "missed" ? "bg-error/80 h-4" : "border-line-strong h-12 border border-dashed")}
            />
          ))
        ) : (
          <span className="text-faint w-32 shrink-0 self-center pl-1 text-[0.75rem] leading-snug sm:w-44">Your next {view.situation.one} will appear here.</span>
        )}
      </div>
      <div className="text-faint mt-2 flex justify-between gap-4 text-[0.75rem]">
        <span>{start.length ? "Before you started" : "No starting point"}</span>
        <span>Since {view.track.startedOn}</span>
      </div>
    </div>
  );
}
