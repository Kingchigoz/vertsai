import { Breadcrumb } from "@/components/marketing/Breadcrumb";
import { CtaBand } from "@/components/marketing/CtaBand";
import { PageHero } from "@/components/marketing/PageHero";
import { ProductAreaCard } from "@/components/marketing/ProductAreaCard";
import { SectionLabel } from "@/components/ui/SectionLabel";
import {
  areaGridColumns,
  areaHref,
  areasInGroup,
  getGroup,
  type GroupSlug,
} from "@/lib/product-content";
import { cn } from "@/lib/cn";

/** A group overview: what this part of Vertsai is for, then its areas. */
export function ProductGroupPage({ slug }: { slug: GroupSlug }) {
  const group = getGroup(slug);
  if (!group) return null;

  const areas = areasInGroup(slug);

  return (
    <div className="relative overflow-hidden">
      <div className="relative mx-auto w-full max-w-[1600px] px-6 lg:px-14">
        <Breadcrumb
          trail={[
            { label: "Product", href: "/product" },
            { label: group.label, href: group.href, current: true },
            ...areas.map((area) => ({
              label: area.label,
              href: areaHref(area),
            })),
          ]}
        />

        <PageHero
          flush
          eyebrow={group.label}
          title={group.title}
          accent={group.accent}
          lead={group.lead}
        />

        <section className="border-line border-t py-16 lg:py-24">
          <SectionLabel as="h2" className="block">
            In {group.label}
          </SectionLabel>

          <div className={cn("mt-10 grid gap-4", areaGridColumns(slug))}>
            {areas.map((area) => (
              <ProductAreaCard key={area.slug} area={area} />
            ))}
          </div>
        </section>

        <CtaBand />
      </div>
    </div>
  );
}
