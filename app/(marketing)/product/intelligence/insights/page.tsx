import { AreaNav, AreaWillDo } from "@/components/site/AreaParts";
import { InsightsHero } from "@/components/site/intelligence/IntelHeroes";
import { Closing } from "@/components/site/Parts";
import { PlayOnce } from "@/components/site/PlayOnce";
import { Window } from "@/components/site/Window";
import { getArea } from "@/lib/product-content";

export const metadata = { title: "Insights" };

/**
 * Insights, staged like the Trading pages and kept light (every motion plays once): one
 * insight with its trades beside the headline; a label set against the evidence it
 * should have been; then what the area will do.
 */
export default function Page() {
  const area = getArea("insights")!;

  return (
    <>
      <AreaNav area={area} />
      <InsightsHero />

      <section className="s-light scroll-mt-20" id="guess">
        <div className="s-wrap s-section grid items-center gap-14 lg:grid-cols-12 lg:gap-16">
          <div className="lg:col-span-5">
            <h2 className="s-h2">{area.statement}</h2>
            <p className="s-body mt-6">{area.body[0]}</p>
            <p className="s-body mt-4">{area.body[1]}</p>
          </div>
          <div className="lg:col-span-7">
            <Window title="Insights / This week">
              <PlayOnce className="s-lbl grid gap-4 p-5 sm:p-6">
                <div className="s-lbl__item s-lbl__item--label">
                  <p className="s-small">A label</p>
                  <p className="s-lbl__strike mt-1.5 text-[1.125rem]">You are impatient.</p>
                </div>
                <div className="s-lbl__item s-lbl__item--evidence">
                  <p className="s-small">What Vertsai says instead</p>
                  <p className="mt-1.5 text-[1.125rem] leading-snug">
                    You closed 4 of your 6 winners before your target this week.
                  </p>
                  <ul className="s-ins__trades mt-3">
                    <li>Mon 29 Sep, ES</li>
                    <li>Tue 30 Sep, NQ</li>
                    <li>Thu 2 Oct, ES</li>
                    <li className="s-faint">and 1 more</li>
                  </ul>
                  <p className="s-small mt-3">What it means is yours to decide.</p>
                </div>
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
