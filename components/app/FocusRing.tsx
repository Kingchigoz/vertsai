/**
 * The development dial, with nothing on it.
 *
 * The track is drawn dashed and no arc is filled, so the ring reads as a gauge waiting
 * for a reading rather than as a gauge reporting zero — a solid empty track looks like
 * a result, and this is not one. The figure in the middle is an em dash for the same
 * reason the performance slots are: the shape of the measurement is honest, a number
 * would not be.
 */
export function FocusRing() {
  return (
    <div className="relative flex size-[124px] shrink-0 items-center justify-center">
      <svg viewBox="0 0 120 120" aria-hidden="true" className="size-full -rotate-90">
        <circle
          cx="60"
          cy="60"
          r="52"
          fill="none"
          stroke="var(--color-line-strong)"
          strokeWidth="2"
          strokeDasharray="3 7"
          strokeLinecap="round"
        />
      </svg>

      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-faint text-[1.75rem] leading-none font-light" aria-hidden="true">
          —
        </span>
        <span className="label text-faint mt-2.5">Not set</span>
      </div>
    </div>
  );
}
