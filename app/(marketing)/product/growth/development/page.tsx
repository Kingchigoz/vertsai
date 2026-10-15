import { FocusRatio } from "@/components/marketing/diagrams/FocusRatio";
import { AreaNav, AreaWillDo } from "@/components/site/AreaParts";
import { DevelopmentHero } from "@/components/site/intelligence/IntelHeroes";
import { Closing } from "@/components/site/Parts";
import { PlayOnce } from "@/components/site/PlayOnce";
import { Window } from "@/components/site/Window";
import { getArea } from "@/lib/product-content";

export const metadata = { title: "Development" };

/**
 * Development, staged like the Trading pages and kept light (every motion plays once):
 * one focus with its weeks beside the headline; why only one (the focus diagram); the
 * question asked before anything extends beyond trading; then what it will do.
 */
export default function Page() {
  const area = getArea("development")!;

  return (
    <>
      <AreaNav area={area} />
      <DevelopmentHero />

      <section className="s-light scroll-mt-20" id="noise">
        <div className="s-wrap s-section grid items-center gap-14 lg:grid-cols-12 lg:gap-16">
          <div className="lg:col-span-5">
            <h2 className="s-h2">{area.statement}</h2>
            <p className="s-body mt-6">{area.body[0]}</p>
          </div>
          <div className="lg:col-span-7">
            <div className="s-figure">
              <FocusRatio />
            </div>
          </div>
        </div>
      </section>

      <section className="s-rule">
        <div className="s-wrap s-section grid items-center gap-14 lg:grid-cols-12 lg:gap-16">
          <div className="lg:order-2 lg:col-span-5 lg:col-start-8">
            <h2 className="s-h2">
              You decide what it means.
              <span className="s-muted block">It asks before it reaches further.</span>
            </h2>
            <p className="s-body mt-6">{area.body[1]}</p>
          </div>
          <div className="lg:order-1 lg:col-span-7 lg:row-start-1">
            <Window title="Development / Patience">
              <PlayOnce className="s-ask p-5 sm:p-6">
                <p className="s-small">A possible connection</p>
                <p className="mt-2 text-[1.0625rem] leading-relaxed">
                  Waiting for confirmation has been hardest on days you traded right after a
                  loss. That can connect to how waiting feels elsewhere. Does that resonate?
                </p>
                <div className="s-ask__answers mt-5 flex flex-wrap gap-2">
                  {["Yes", "Not really", "Not sure"].map((a, i) => (
                    <span key={a} className="s-cx__answer s-ask__answer" style={{ "--i": i } as React.CSSProperties}>
                      {a}
                    </span>
                  ))}
                </div>
                <p className="s-small mt-5">Nothing goes further until you answer. &ldquo;Not really&rdquo; ends it.</p>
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
