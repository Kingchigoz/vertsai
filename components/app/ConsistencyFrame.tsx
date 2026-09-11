const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri"];

/**
 * The consistency plot, with no series in it.
 *
 * The frame is drawn — baseline, weekday ticks, gridlines — and nothing is plotted.
 * A chart region that renders its own axes reads as waiting; one that renders a
 * plausible-looking line reads as a lie, and one that renders nothing at all reads as
 * broken.
 *
 * The dashed baseline is the flat line a week with no trades actually is, which is the
 * honest zero rather than a decorative placeholder.
 */
export function ConsistencyFrame() {
  return (
    <figure className="mt-1">
      <svg
        viewBox="0 0 320 96"
        preserveAspectRatio="none"
        role="img"
        aria-label="Trade consistency chart, empty — no trades recorded this week."
        className="h-24 w-full"
      >
        {[24, 48, 72].map((y) => (
          <line
            key={y}
            x1="0"
            y1={y}
            x2="320"
            y2={y}
            stroke="var(--color-line)"
            strokeWidth="1"
            vectorEffect="non-scaling-stroke"
          />
        ))}
        <line
          x1="0"
          y1="95"
          x2="320"
          y2="95"
          stroke="var(--color-line-strong)"
          strokeWidth="1"
          strokeDasharray="4 6"
          vectorEffect="non-scaling-stroke"
        />
      </svg>

      <div className="text-faint mt-3 flex justify-between text-small" aria-hidden="true">
        {DAYS.map((day) => (
          <span key={day}>{day}</span>
        ))}
      </div>
    </figure>
  );
}
