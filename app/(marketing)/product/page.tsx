import Link from "next/link";

import { Closing, SectionHead } from "@/components/site/Parts";
import { ProductExplorer } from "@/components/site/ProductExplorer";
import { ProductMap } from "@/components/site/ProductMap";
import { LoopLine } from "@/components/site/Sections";

export const metadata = {
  title: "Product",
  description:
    "Vertsai is a system for developing traders: trades become evidence, evidence becomes patterns, patterns become one deliberate improvement at a time.",
};

/**
 * The product overview, in the same compact layout as the area pages and kept light on
 * the browser: the headline beside a map of the whole product (the one place the three
 * groups are shown, now that their own pages are gone); the loop the areas make
 * together; then every area running in the explorer.
 */
export default function ProductPage() {
  return (
    <>
      <section className="s-acx s-pbx s-pbx--top">
        <div className="s-acx__spot s-pbx__spot" aria-hidden="true" />
        <div className="s-wrap relative z-[2] grid items-center gap-12 lg:grid-cols-12 lg:gap-16">
          <div className="lg:col-span-6">
            <h1 className="s-h1 s-hx__lead max-w-[16ch]">A system for developing the trader.</h1>
            <p className="s-lead s-hx__lead mt-6">
              Vertsai is not a nicer trading journal. Your trades become evidence, the evidence
              shows how you behave, and that behaviour becomes something you deliberately work
              on, and then measure.
            </p>
            <div className="s-hx__cta mt-8 flex flex-wrap items-center gap-x-6 gap-y-3">
              <Link href="/signup" className="s-btn s-btn--primary">
                Get started
              </Link>
              <Link href="#running" className="s-link text-[0.9375rem]">
                See every part running
              </Link>
            </div>
          </div>
          <div className="lg:col-span-5 lg:col-start-8">
            <ProductMap />
          </div>
        </div>
      </section>

      <section className="s-light">
        <div className="s-wrap s-section">
          <SectionHead
            title="From a trade to a change you can measure."
            lead="Six steps, and the last one sends you back to the market with something specific to practise."
            className="mb-14 lg:mb-20"
          />
          <LoopLine />
        </div>
      </section>

      <section className="s-rule scroll-mt-20" id="running">
        <div className="s-wrap s-section">
          <SectionHead
            title="Every part, running."
            lead="Choose an area to see what it does. Everything shown is an illustrative example."
            className="mb-14 lg:mb-20"
          />
          <ProductExplorer initial="accounts" />
        </div>
      </section>

      <Closing />
    </>
  );
}
