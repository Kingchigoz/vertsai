import Link from "next/link";

import { LayersVisual } from "@/components/site/IntroVisuals";
import { Closing, PageIntro, SectionHead } from "@/components/site/Parts";
import { ProductExplorer } from "@/components/site/ProductExplorer";
import { LoopLine } from "@/components/site/Sections";
import { PRODUCT_GROUPS, areaHref, areasInGroup } from "@/lib/product-content";

export const metadata = {
  title: "Product",
  description:
    "Vertsai is a trader-development system: trades become evidence, evidence becomes patterns, patterns become one deliberate improvement at a time.",
};

/**
 * The product overview: what Vertsai is (a loop, not a journal), each area running in
 * the explorer, and the three layers the areas belong to.
 */
export default function ProductPage() {
  return (
    <>
      <PageIntro
        kicker="Product"
        title="A system for developing the trader."
        lead="Vertsai is not a nicer trading journal. It is a loop: your trades become evidence, the evidence reveals how you behave, and that behaviour becomes something you can deliberately work on — then measure."
        aside={<LayersVisual />}
      />

      <section className="s-wrap pb-[clamp(5rem,11vw,9.5rem)]">
        <LoopLine />
      </section>

      <section className="s-rule">
        <div className="s-wrap s-section">
          <SectionHead
            title="Every part, running."
            lead="Choose an area to see its screen. The figures are examples; the screens are the product's own."
            className="mb-14 lg:mb-20"
          />
          <ProductExplorer initial="accounts" />
        </div>
      </section>

      <section className="s-light">
        <div className="s-wrap s-section">
          <SectionHead title="Three layers, one direction." className="mb-14 lg:mb-20" />
          <div className="grid gap-14 lg:grid-cols-3 lg:gap-12">
            {PRODUCT_GROUPS.map((group) => (
              <div key={group.slug} className="border-t border-[var(--s-line)] pt-7">
                <Link href={group.href} className="s-h3 hover:text-[var(--s-emerald-light)] transition-colors">
                  {group.label}
                </Link>
                <p className="s-muted mt-2 text-[1.0625rem] leading-snug">
                  {group.title} {group.accent}
                </p>
                <p className="s-small mt-4">{group.lead}</p>
                <ul className="mt-6 grid gap-1">
                  {areasInGroup(group.slug).map((area) => (
                    <li key={area.slug}>
                      <Link href={areaHref(area)} className="s-link text-[0.9375rem]">
                        {area.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </section>

      <Closing />
    </>
  );
}
