import type { ReactNode } from "react";

/*
 * Every dropdown in the import flow: a sensible width and its own chevron sitting just inside
 * the right edge, instead of a native arrow stranded at the end of a full-width box (King,
 * 2026-10-16). The select keeps every native behaviour; only its look changes.
 */
export const selectClass = "min-h-11 w-full min-w-0 appearance-none rounded-xl border border-line-strong bg-bg/60 py-2.5 pr-10 pl-3.5 text-[0.9375rem] text-text transition-colors duration-150 hover:border-faint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50";

export function SelectBox({ children, className = "max-w-sm" }: { children: ReactNode; className?: string }) {
  return <div className={`relative w-full ${className}`}>
    {children}
    <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-muted pointer-events-none absolute top-1/2 right-3.5 -translate-y-1/2"><path d="m6 9 6 6 6-6" /></svg>
  </div>;
}
