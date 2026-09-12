import Link from "next/link";
import { ArrowRight } from "lucide-react";

import { Breadcrumb } from "@/components/marketing/Breadcrumb";
import { CtaBand } from "@/components/marketing/CtaBand";
import { HeroImage } from "@/components/marketing/HeroImage";
import { PageHero } from "@/components/marketing/PageHero";
import { ScreenshotSlot } from "@/components/marketing/ScreenshotSlot";
import { Statement } from "@/components/marketing/EditorialSection";
import { SectionLabel } from "@/components/ui/SectionLabel";
import {
  areaHref,
  areasInGroup,
  getArea,
  getGroup,
} from "@/lib/product-content";

/**
 * One product area, rendered from lib/product-content.ts.
 *
 * Every area page has the same spine — breadcrumb, hero, statement, body, a look at
 * the interface, what it will do, and where to go next — so the section reads as one
 * product rather than six pages written on six different days.
 */
export function ProductAreaPage({ slug }: { slug: string }) {
  const area = getArea(slug);
  if (!area) return null;

  const group = getGroup(area.group);
  const siblingTrail = areasInGroup(area.group);
  const siblings = siblingTrail.filter((a) => a.slug !== area.slug);

  return (
    <div className="relative overflow-hidden">
      <div className="relative mx-auto w-full max-w-[1600px] px-6 lg:px-14">
        {/*
         * Siblings stay in the trail rather than being replaced by whichever one is
         * open, so moving between Trades and Playbook never means going back up to
         * the header. The current page is marked but still a link.
         */}
        <Breadcrumb
          trail={[
            { label: "Product", href: "/product" },
            ...(group ? [{ label: group.label, href: group.href }] : []),
            ...siblingTrail.map((sibling) => ({
              label: sibling.label,
              href: areaHref(sibling),
              current: sibling.slug === area.slug,
            })),
          ]}
        />

        <PageHero
          flush
          eyebrow={group ? group.label : "Product"}
          title={area.title}
          accent={area.accent}
          lead={area.lead}
          media={<HeroImage src={area.image} size={area.imageSize ?? "tall"} />}
        />

        {/* ------------------------------------------------------------ narrative */}
        <section className="border-line border-t py-16 lg:py-24">
          <Statement className="max-w-4xl">{area.statement}</Statement>

          <div className="mt-10 grid max-w-4xl gap-6 sm:grid-cols-2">
            {area.body.map((paragraph) => (
              <p key={paragraph} className="text-muted">
                {paragraph}
              </p>
            ))}
          </div>

          <div className="mt-14">
            <ScreenshotSlot caption={area.slot} status={area.slotStatus} />
          </div>
        </section>

        {/* --------------------------------------------------------- what it will do */}
        <section className="border-line grid gap-8 border-t py-16 lg:grid-cols-12 lg:gap-16 lg:py-24">
          <div className="lg:col-span-3">
            <SectionLabel as="h2" className="lg:sticky lg:top-32 block">
              {area.willDoHeading ?? "What it will do"}
            </SectionLabel>
          </div>

          <div className="lg:col-span-9">
            <ul className="grid gap-x-16 sm:grid-cols-2">
              {area.willDo.map((item, i) => (
                <li
                  key={item}
                  className="border-line flex items-baseline gap-5 border-b py-5"
                >
                  <span className="text-faint shrink-0 font-mono text-small">
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <span className="text-muted">{item}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* ------------------------------------------------------------- siblings */}
        {siblings.length > 0 && group ? (
          <section className="border-line border-t py-16 lg:py-20">
            <SectionLabel as="h2" className="block">
              Also in {group.label}
            </SectionLabel>

            <ul className="mt-8 flex flex-wrap gap-4">
              {siblings.map((sibling) => (
                <li key={sibling.slug}>
                  <Link
                    href={areaHref(sibling)}
                    className="group border-line hover:border-line-strong flex items-center gap-3 rounded-full border px-5 py-3 transition-colors duration-150"
                  >
                    <sibling.icon
                      className="text-faint group-hover:text-accent size-4 transition-colors duration-150"
                      strokeWidth={1.5}
                      aria-hidden="true"
                    />
                    <span className="text-[15px]">{sibling.label}</span>
                    <ArrowRight
                      className="text-faint size-3.5"
                      aria-hidden="true"
                    />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <CtaBand />
      </div>
    </div>
  );
}
