import Link from "next/link";

import { HomeHero } from "@/components/site/HomeHero";
import { CoachHero } from "@/components/site/CoachHero";
import { HeroStage } from "@/components/site/HeroStage";
import { Closing, SectionHead } from "@/components/site/Parts";
import { LoopLine, Questions } from "@/components/site/Sections";
import { TwoResults } from "@/components/site/TwoResults";

export const metadata = {
  title: { absolute: "Vertsai: develop the trader behind the trade" },
};

/**
 * The homepage.
 *
 * Vertsai's thesis is a distance: the plan a trader writes while calm against the trade
 * they take under pressure. The opening shows the whole product rather than describing
 * it: the app itself, touring its own areas, under one plain line about what it does.
 * The coach, which visitors most want to try, gets its own section further down. Price
 * is not the first thing a visitor meets; it waits for the close and the pricing page.
 *
 * Then the product, running end to end; the one idea that makes it different (execution
 * scored apart from the result), to try; what it is made of; how it loops; where it
 * stops. The only figures on the page are the survey rating and the trader count
 * (TraderProof), both confirmed by the owner; every product picture is labelled as an
 * example.
 */
export default function HomePage() {
  return (
    <>
      <HomeHero />

      {/* ───────────────────────────────────────────── one trade, end to end */}
      <section className="s-rule scroll-mt-20" id="see-it-work">
        <div className="s-wrap s-section">
          <SectionHead
            title="One trade, from the plan to the lesson."
            lead="Record the trade, keep the plan you wrote, see the day, and ask a coach that has read both."
            className="mb-12 lg:mb-16"
          />
          <HeroStage />
        </div>
      </section>

      {/* ─────────────────────────────────────────────── two results, one trade */}
      <section className="s-light">
        <div className="s-wrap s-section">
          <SectionHead
            title="A profitable trade can be badly executed. A losing trade can be executed perfectly."
            lead="Vertsai records the result and the execution as two separate facts. Judge yourself on P&L and you learn the market's lesson; judge yourself on execution and the lesson is repeatable. Try it."
            className="mb-14 max-w-4xl lg:mb-20"
          />
          <TwoResults />
        </div>
      </section>

      {/* ───────────────────────────────────────────────────────────── the coach */}
      <section className="s-rule">
        <div className="s-wrap s-section grid items-center gap-14 lg:grid-cols-12 lg:gap-16">
          <div className="lg:col-span-5">
            <h2 className="s-h2">
              Your coach reads your trades.
              <span className="s-muted block">Ask it what it noticed.</span>
            </h2>
            <p className="s-body mt-5">
              It answers from your own trades, reflections and playbook. Pick Nora or Theo, and
              choose how they talk to you: supportive, direct, analytical or challenging.
            </p>
            <Link href="/product/intelligence/coach" className="s-btn s-btn--ghost mt-8">
              Meet Vertsai Coach
            </Link>
          </div>
          <div className="lg:col-span-7">
            <CoachHero />
          </div>
        </div>
      </section>

      {/* ──────────────────────────────────────────────────────────── questions */}
      <section className="s-light">
        <div className="s-wrap s-section grid gap-12 lg:grid-cols-12 lg:gap-16">
          <div className="lg:col-span-4">
            <h2 className="s-h2 lg:sticky lg:top-32">Questions your journal cannot answer.</h2>
          </div>
          <div className="lg:col-span-8">
            <Questions />
          </div>
        </div>
      </section>

      {/* ──────────────────────────────────────────────────────────── the loop */}
      <section className="s-light">
        <div className="s-wrap s-section">
          <SectionHead title="A loop built around the trader, not the trade." className="mb-14 lg:mb-20" />
          <LoopLine />
        </div>
      </section>

      {/* ──────────────────────────────────────────────────────────── the limit */}
      <section className="s-rule">
        <div className="s-wrap s-section grid gap-10 lg:grid-cols-12 lg:gap-16">
          <p className="s-statement lg:col-span-8">
            Trading behaviour can reveal a pattern.{" "}
            <span className="s-muted">It never proves who someone is.</span>
          </p>
          <div className="lg:col-span-4 lg:pt-2">
            <p className="s-body">
              Vertsai shows the evidence and asks whether it resonates. You decide whether the
              connection is meaningful. It helps you investigate. It does not tell you who you
              are.
            </p>
            <Link href="/principles" className="s-link mt-6 inline-block text-[0.9375rem]">
              Read the eight principles
            </Link>
          </div>
        </div>
      </section>

      <Closing />
    </>
  );
}
