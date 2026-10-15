import { FinanceHero } from "@/components/site/finance/FinanceHero";
import { PAYOUT, PLAN, RECORDS, money, usd } from "@/components/site/finance/ledger";
import { AreaNav, AreaWillDo } from "@/components/site/AreaParts";
import { Closing } from "@/components/site/Parts";
import { PlayOnce } from "@/components/site/PlayOnce";
import { Window } from "@/components/site/Window";
import { getArea } from "@/lib/product-content";

export const metadata = { title: "Finance" };

/**
 * Finance, staged like the homepage and kept light on the browser (every motion plays
 * once). A ledger fills in beside the headline with the deposit left out of the result;
 * the records sort into what counts and what is kept apart; a payout is split by the
 * plan Vertsai records (it never holds or moves money); then what the area does, from
 * lib/product-content.ts. Figures come from components/site/finance/ledger.ts.
 */
export default function Page() {
  const area = getArea("finance")!;
  const counts = RECORDS.filter((r) => r.counts);
  const apart = RECORDS.filter((r) => !r.counts);

  return (
    <>
      <AreaNav area={area} />
      <FinanceHero />

      {/* ───────────────────────────────────────── counts vs kept apart */}
      <section className="s-light scroll-mt-20" id="apart">
        <div className="s-wrap s-section grid items-center gap-14 lg:grid-cols-12 lg:gap-16">
          <div className="lg:col-span-5">
            <h2 className="s-h2">A deposit is not profit.</h2>
            <p className="s-body mt-6">{area.body[0]}</p>
          </div>
          <div className="lg:col-span-7">
            <Window title="Finance / This month">
              <PlayOnce className="s-sort grid gap-5 p-5 sm:grid-cols-2 sm:p-6">
                <div>
                  <p className="s-small">Counts toward your result</p>
                  <ul className="mt-3 grid gap-2">
                    {counts.map((r, i) => (
                      <li key={r.label} className="s-sort__item" style={{ "--i": i } as React.CSSProperties}>
                        <span>{r.label}</span>
                        <span className="s-num" style={{ color: r.amount < 0 ? "var(--s-loss)" : "var(--s-emerald)" }}>
                          {money(r.amount)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
                <div>
                  <p className="s-small">Kept apart</p>
                  <ul className="mt-3 grid gap-2">
                    {apart.map((r, i) => (
                      <li key={r.label} className="s-sort__item s-sort__item--apart" style={{ "--i": i + counts.length } as React.CSSProperties}>
                        <span>{r.label}</span>
                        <span className="s-num s-muted">{money(r.amount)}</span>
                      </li>
                    ))}
                  </ul>
                  <p className="s-small mt-3">Money moved, not money made.</p>
                </div>
              </PlayOnce>
            </Window>
          </div>
        </div>
      </section>

      {/* ───────────────────────────────────────── the payout plan */}
      <section className="s-rule">
        <div className="s-wrap s-section grid items-center gap-14 lg:grid-cols-12 lg:gap-16">
          <div className="lg:order-2 lg:col-span-5 lg:col-start-8">
            <h2 className="s-h2">
              A plan for every payout.
              <span className="s-muted block">Yours to keep, not ours to hold.</span>
            </h2>
            <p className="s-body mt-6">{area.body[1]}</p>
          </div>
          <div className="lg:order-1 lg:col-span-7 lg:row-start-1">
            <Window title="Finance / Payout, Funded 50K">
              <PlayOnce className="s-plan p-5 sm:p-6">
                <div className="flex items-baseline justify-between gap-4">
                  <span className="s-small">Payout recorded</span>
                  <span className="s-num text-[1.5rem] font-medium tracking-[-0.02em] text-[var(--s-emerald)]">
                    {money(PAYOUT)}
                  </span>
                </div>
                <div className="s-plan__bar mt-5" aria-hidden="true">
                  {PLAN.map((p, i) => (
                    <i key={p.label} style={{ "--w": `${p.share}%`, "--i": i } as React.CSSProperties} />
                  ))}
                </div>
                <ul className="mt-5 grid gap-2.5">
                  {PLAN.map((p, i) => (
                    <li key={p.label} className="s-plan__row" style={{ "--i": i } as React.CSSProperties}>
                      <span className="s-plan__swatch" aria-hidden="true" />
                      <span>{p.label}</span>
                      <span className="s-small">{p.share}%</span>
                      <span className="s-num ml-auto">{usd((PAYOUT * p.share) / 100)}</span>
                    </li>
                  ))}
                </ul>
                <p className="s-small mt-5">Your default plan, applied when the payout was recorded.</p>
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
