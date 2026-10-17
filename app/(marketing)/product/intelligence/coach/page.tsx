import Link from "next/link";

import { AreaNav, AreaWillDo } from "@/components/site/AreaParts";
import { CoachStyles } from "@/components/site/CoachStyles";
import { Closing } from "@/components/site/Parts";
import { CoachExchange } from "@/components/site/principles/CoachExchange";
import { getArea } from "@/lib/product-content";

export const metadata = { title: "Vertsai Coach" };

/**
 * Vertsai Coach, staged like the Trading pages and kept light (every motion plays once):
 * a question answered from the trader's own history beside the headline; a correction
 * the coach accepts; the existing "make it yours" chooser; then what it will do.
 * The coach's own design in the app is frozen and untouched; this is the public page.
 */
export default function Page() {
  const area = getArea("coach")!;

  return (
    <>
      <AreaNav area={area} />

      <section className="s-acx s-pbx">
        <div className="s-acx__spot s-pbx__spot" aria-hidden="true" />
        <div className="s-wrap relative z-[2] grid items-center gap-12 lg:grid-cols-12 lg:gap-16">
          <div className="lg:col-span-5">
            <h1 className="s-h1 s-hx__lead max-w-[16ch]">A coach that has read your history.</h1>
            <p className="s-lead s-hx__lead mt-6">{area.lead}</p>
            <div className="s-hx__cta mt-8 flex flex-wrap items-center gap-x-6 gap-y-3">
              <Link href="/signup" className="s-btn s-btn--primary">
                Ask your coach
              </Link>
              <Link href="#make-it-yours" className="s-link text-[0.9375rem]">
                Choose its voice
              </Link>
            </div>
            <p className="s-faint mt-6 text-[0.8125rem]">
              Not signals. Not financial advice.
            </p>
          </div>
          <div className="lg:col-span-7">
            <CoachExchange
              trader="Why do my Tuesdays keep going wrong?"
              reply="Four of your last five Tuesdays opened with a trade before 9:45, before the opening range your playbook waits for. On the other days you mostly wait. Want to look at those four?"
              answers={["Show me the four", "Not now"]}
            />
          </div>
        </div>
      </section>

      <section className="s-light">
        <div className="s-wrap s-section grid items-center gap-14 lg:grid-cols-12 lg:gap-16">
          <div className="lg:col-span-5">
            <h2 className="s-h2">
              A partner you can argue with.
              <span className="s-muted block">Not an oracle.</span>
            </h2>
            <p className="s-body mt-6">{area.body[0]}</p>
            <p className="s-body mt-4">{area.body[1]}</p>
          </div>
          <div className="lg:col-span-7">
            <CoachExchange
              title="Vertsai Coach / Nora, weekly review"
              before="You sat out Wednesday. That broke a five day streak of trading the open."
              trader="That was the rate decision. I sat out on purpose, it's in my playbook."
              reply="Understood. That was planned rest, not a missed day."
              answers={[]}
            />
          </div>
        </div>
      </section>

      <section className="s-rule scroll-mt-20" id="make-it-yours">
        <div className="s-wrap s-section">
          <div className="mb-14 max-w-3xl lg:mb-20">
            <h2 className="s-h2">Make it sound like your coach.</h2>
            <p className="s-lead mt-5">
              Choose who coaches you, how they talk to you, what they focus on and when they
              check in. Try the options. Every line you see here comes from the app.
            </p>
          </div>
          <CoachStyles />
        </div>
      </section>

      <AreaWillDo area={area} />
      <Closing />
    </>
  );
}
