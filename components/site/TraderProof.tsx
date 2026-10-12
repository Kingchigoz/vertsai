/**
 * How many traders use Vertsai, and how they rate it, said once, in the homepage opening.
 *
 * Both figures are the owner's, confirmed as accurate on 2026-10-12. They are public
 * claims, so they live here and nowhere else, and they only change when the real figures
 * do. The rating comes from Vertsai's own user survey, not a public review site, so the
 * capsule says so.
 */
export const TRADER_COUNT_LABEL = "1,000+";
export const SURVEY_RATING = { score: 4.8, outOf: 5 };

const STAR = "M10 1.6l2.47 5.01 5.53.8-4 3.9.94 5.5L10 14.2l-4.94 2.6.94-5.5-4-3.9 5.53-.8L10 1.6z";

/** Five stars, filled to the score: a row of empty stars under a row of full ones, clipped. */
function Stars({ value, outOf, size = 14 }: { value: number; outOf: number; size?: number }) {
  const row = (fill: string) => (
    <span className="flex gap-0.5">
      {Array.from({ length: outOf }, (_, i) => (
        <svg key={i} viewBox="0 0 20 20" width={size} height={size} className="shrink-0" aria-hidden="true">
          <path d={STAR} fill={fill} />
        </svg>
      ))}
    </span>
  );
  return (
    <span className="relative inline-flex" role="img" aria-label={`${value} out of ${outOf} stars`}>
      {row("rgba(245,247,250,0.16)")}
      <span className="absolute inset-y-0 left-0 overflow-hidden" style={{ width: `${(value / outOf) * 100}%` }}>
        {row("#14d1a1")}
      </span>
    </span>
  );
}

/** One slim capsule under the hero's buttons: the rating and the count, read in a glance. */
export function TraderProof({ className }: { className?: string }) {
  return (
    <p
      className={`inline-flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-2xl px-4 py-2.5 text-[0.875rem] leading-none shadow-[inset_0_0_0_1px_var(--s-line-2)] sm:rounded-full ${className ?? ""}`}
    >
      <span className="inline-flex items-center gap-2">
        <Stars value={SURVEY_RATING.score} outOf={SURVEY_RATING.outOf} size={13} />
        <span className="s-num font-medium text-[var(--s-text)]">{SURVEY_RATING.score}</span>
        <span className="s-muted">survey rating</span>
      </span>
      <span className="hidden h-3.5 w-px bg-[var(--s-line-2)] sm:block" aria-hidden="true" />
      <span>
        <span className="s-muted">Trusted by </span>
        <span className="font-medium text-[var(--s-text)]">{TRADER_COUNT_LABEL} traders</span>
      </span>
    </p>
  );
}
