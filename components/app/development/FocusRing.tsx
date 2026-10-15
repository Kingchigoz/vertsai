import { cn } from "@/lib/cn";

/*
 * The focus ring (option C, the website's ring): how often the habit has held since the focus began,
 * empty until that is a rate. No client code, so server pages and client panels both draw it.
 */
export function FocusRing({ value, size = "lg" }: { value: number; size?: "sm" | "md" | "lg" }) {
  const r = 30;
  const c = 2 * Math.PI * r;
  return (
    <svg viewBox="0 0 72 72" className={cn("shrink-0 -rotate-90", size === "sm" ? "size-12" : size === "md" ? "size-16" : "size-[4.5rem]")} aria-hidden="true">
      <circle cx="36" cy="36" r={r} fill="none" stroke="var(--color-line-strong)" strokeWidth="6" />
      <circle cx="36" cy="36" r={r} fill="none" stroke="var(--color-accent)" strokeWidth="6" strokeLinecap="round" strokeDasharray={`${c * Math.max(0, Math.min(1, value))} ${c}`} />
    </svg>
  );
}
