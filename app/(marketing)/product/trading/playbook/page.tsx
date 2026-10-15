import { AreaNav, AreaWillDo } from "@/components/site/AreaParts";
import { Closing } from "@/components/site/Parts";
import { PlayOnce } from "@/components/site/PlayOnce";
import { PlaybookHero } from "@/components/site/playbook/PlaybookHero";
import { Window } from "@/components/site/Window";
import { getArea } from "@/lib/product-content";

export const metadata = { title: "Playbook" };

/* One trade read against the setup's rules. Illustrative. */
const CHECKS = [
  { rule: "Higher time frame trend was clear", kept: true },
  { rule: "Entered on a close outside the range", kept: true },
  { rule: "Risked half a percent", kept: true },
  { rule: "Left the stop where it was placed", kept: false },
];

/**
 * Playbook, staged like the homepage rather than the shared area template, and kept light
 * on the browser (every motion plays once). A setup is written in the opening; one
 * winning trade is then read against its rules; then what the area will do, from
 * lib/product-content.ts.
 */
export default function Page() {
  const area = getArea("playbook")!;

  return (
    <>
      <AreaNav area={area} />
      <PlaybookHero />

      {/* ───────────────────────────────────────── a trade against the rules */}
      <section className="s-light scroll-mt-20" id="against">
        <div className="s-wrap s-section grid items-center gap-14 lg:grid-cols-12 lg:gap-16">
          <div className="lg:col-span-5">
            <h2 className="s-h2">
              Won is not the same as right.
            </h2>
            <p className="s-body mt-6">{area.body[0]}</p>
            <p className="s-body mt-4">{area.body[1]}</p>
          </div>
          <div className="lg:col-span-7">
            <Window title="Trades / ES long, against Opening range breakout">
              <PlayOnce className="s-chk p-5 sm:p-6">
                <div className="flex items-baseline justify-between gap-4">
                  <span>
                    <span className="block text-[1.0625rem] font-medium">ES long</span>
                    <span className="s-small block">Thu 2 Oct, 09:41</span>
                  </span>
                  <span className="s-num text-[1.375rem] font-medium text-[var(--s-emerald)]">+$210.00</span>
                </div>
                <ul className="mt-5 grid gap-2">
                  {CHECKS.map((c, i) => (
                    <li key={c.rule} className="s-chk__row" data-kept={c.kept} style={{ "--i": i } as React.CSSProperties}>
                      <svg className="s-chk__mark" viewBox="0 0 16 16" aria-hidden="true">
                        <circle cx="8" cy="8" r="8" />
                        {c.kept ? <path d="M4.5 8.5l2.2 2.2L11.5 6" /> : <path d="M5.5 5.5l5 5M10.5 5.5l-5 5" />}
                      </svg>
                      <span>{c.rule}</span>
                      <span className="sr-only">{c.kept ? "kept" : "broken"}</span>
                    </li>
                  ))}
                </ul>
                <p className="s-chk__verdict mt-5">
                  <b>Matched 3 of 4.</b> Profitable, not on plan.
                </p>
              </PlayOnce>
            </Window>
          </div>
        </div>
      </section>

      <AreaWillDo area={area} />

      <Closing />
    </>
  );
}
