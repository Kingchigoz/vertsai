import { CtaBand } from "@/components/marketing/CtaBand";
import {
  EditorialSection,
  Statement,
} from "@/components/marketing/EditorialSection";
import { PageHero } from "@/components/marketing/PageHero";
import { ProductHeroMark } from "@/components/marketing/ProductHeroMark";
import { ProductAreaCard } from "@/components/marketing/ProductAreaCard";
import { SectionLabel } from "@/components/ui/SectionLabel";
import {
  PRODUCT_AREAS,
  PRODUCT_GROUPS,
  areaGridColumns,
  areasInGroup,
} from "@/lib/product-content";
import { cn } from "@/lib/cn";

export const metadata = {
  title: "Product",
  description:
    "Vertsai is a trader-development system: trades become evidence, evidence becomes patterns, patterns become one deliberate improvement at a time.",
};

const LOOP = [
  { step: "Trade", body: "Capture what you did, and what you were working from." },
  { step: "Reflect", body: "Record what the data cannot know — intent, doubt, pressure." },
  { step: "Discover", body: "Find the behaviour that repeats across enough history to matter." },
  { step: "Develop", body: "Turn one recurring pattern into a deliberate focus." },
  { step: "Measure", body: "Track whether the behaviour changed, separately from P&L." },
  { step: "Trade again", body: "Return to the market with something specific to practise." },
];

/**
 * The Product hub. It answers "what does Vertsai do?" and hands off — each area now
 * has a page of its own rather than being stacked here.
 */
export default function ProductPage() {
  return (
    <div className="relative overflow-hidden">
      <div className="relative mx-auto w-full max-w-[1600px] px-6 lg:px-14">
        <PageHero
          eyebrow="Product"
          title={
            <>
              A system for
              <br />
              developing
            </>
          }
          accent="the trader."
          lead="Vertsai is not a nicer trading journal. It is a loop: your trades become evidence, the evidence reveals how you behave, and that behaviour becomes something you can deliberately work on — then measure."
          media={<ProductHeroMark />}
        />

        {/* ------------------------------------------------------------- the loop */}
        <section className="border-line border-t py-16 lg:py-24">
          <SectionLabel as="h2" className="block">
            The loop
          </SectionLabel>

          <ol className="mt-12 grid gap-x-10 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
            {LOOP.map((item, i) => (
              <li key={item.step} className="border-line border-t pt-6">
                <span className="text-faint font-mono text-small">
                  {String(i + 1).padStart(2, "0")}
                </span>
                <h3 className="label mt-4">{item.step}</h3>
                <p className="text-muted text-small mt-3">{item.body}</p>
              </li>
            ))}
          </ol>
        </section>

        {/* ------------------------------------------------------------ the areas */}
        <section className="border-line border-t py-16 lg:py-24">
          <SectionLabel as="h2" className="block">
            The product
          </SectionLabel>
          <p className="text-title mt-8 max-w-2xl">
            Seven parts, in the order a trader meets them.
          </p>

          <div className="mt-14 space-y-12">
            {PRODUCT_GROUPS.map((group) => (
              <div key={group.slug}>
                <SectionLabel tone="faint" className="block">
                  {group.label}
                </SectionLabel>
                <div className={cn("mt-5 grid gap-4", areaGridColumns(group.slug))}>
                  {areasInGroup(group.slug).map((area) => (
                    <ProductAreaCard key={area.slug} area={area} />
                  ))}
                </div>
              </div>
            ))}
          </div>

          <p className="text-faint text-small mt-10">
            {PRODUCT_AREAS.length} areas across {PRODUCT_GROUPS.length} groups.
          </p>
        </section>

        {/* --------------------------------------------- execution over P&L */}
        <EditorialSection index="—" label="Execution over P&amp;L">
          <Statement>
            A profitable trade can be badly executed. A losing trade can be executed
            perfectly.
          </Statement>
          <p className="text-muted mt-8 max-w-3xl">
            Vertsai records the financial outcome and the quality of the execution as
            two separate facts, because collapsing them into one verdict is how
            traders end up reinforcing the habits that will eventually cost them.
          </p>

          <div className="mt-12 grid gap-4 lg:grid-cols-2">
            <div className="border-line rounded-2xl border p-8">
              <SectionLabel tone="faint" className="block">
                Made money
              </SectionLabel>
              <p className="text-title mt-6">
                Entered before the setup confirmed, then sized up mid-trade.
              </p>
              <p className="text-muted text-small mt-5">
                The result was good. The process was not, and the process is what
                repeats.
              </p>
            </div>

            <div className="bg-surface border-line rounded-2xl border p-8">
              <SectionLabel tone="accent" className="block">
                Lost money
              </SectionLabel>
              <p className="text-title mt-6">
                Waited for confirmation, sized correctly, stopped exactly at
                invalidation.
              </p>
              <p className="text-muted text-small mt-5">
                A trade you would take again. Vertsai is built to say so.
              </p>
            </div>
          </div>
        </EditorialSection>

        <CtaBand />
      </div>
    </div>
  );
}
