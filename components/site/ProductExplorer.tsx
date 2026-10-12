"use client";

import { useState } from "react";
import Link from "next/link";

import { AREA_DEMOS } from "@/components/site/AreaDemo";
import { Live } from "@/components/site/Live";
import { PRODUCT_GROUPS, areaHref, areasInGroup } from "@/lib/product-content";

/**
 * The product, one area at a time.
 *
 * Instead of a grid of equal cards, the areas are a list grouped the way the product is,
 * and choosing one shows that area's own screen in a single window beside it. The visitor
 * sets the pace; the demo inside the window is the only thing that moves on its own.
 * Below lg the list becomes a row of chips above the window.
 */
const ORDER = PRODUCT_GROUPS.flatMap((group) => areasInGroup(group.slug));

export function ProductExplorer({ initial = "trades" }: { initial?: string }) {
  const [selected, setSelected] = useState(initial);
  const area = ORDER.find((a) => a.slug === selected) ?? ORDER[0];
  const Demo = AREA_DEMOS[area.slug];

  return (
    <div className="grid gap-8 lg:grid-cols-12 lg:gap-14">
      {/* Phones and tablets: chips. */}
      <div
        className="-mx-[var(--s-gutter)] flex gap-2 overflow-x-auto px-[var(--s-gutter)] pb-1 lg:hidden"
        role="tablist"
        aria-label="Product areas"
      >
        {ORDER.map((a) => (
          <button
            key={a.slug}
            type="button"
            role="tab"
            className="s-chip"
            aria-selected={a.slug === area.slug}
            onClick={() => setSelected(a.slug)}
          >
            {a.label}
          </button>
        ))}
      </div>

      {/* Desktop: the grouped list. */}
      <div className="hidden lg:col-span-4 lg:block" role="tablist" aria-label="Product areas" aria-orientation="vertical">
        {PRODUCT_GROUPS.map((group) => (
          <div key={group.slug} className="mb-6 last:mb-0">
            <p className="s-faint mb-1.5 pl-5 text-[0.8125rem]">{group.label}</p>
            {areasInGroup(group.slug).map((a) => (
              <button
                key={a.slug}
                type="button"
                role="tab"
                className="s-area-btn"
                aria-selected={a.slug === area.slug}
                onClick={() => setSelected(a.slug)}
              >
                <span className="block text-[1.0625rem] font-medium tracking-[-0.015em]">{a.label}</span>
                <span className="s-small mt-0.5 block">{a.summary}</span>
              </button>
            ))}
          </div>
        ))}
      </div>

      <div className="lg:col-span-8" role="tabpanel" aria-label={area.label}>
        <Live key={area.slug} className="s-swap">
          {Demo ? <Demo /> : null}
          <div className="mt-8 grid gap-6 sm:grid-cols-[1fr_auto] sm:items-end">
            <div>
              <h3 className="s-h3">
                {area.title} {area.accent}
              </h3>
              <p className="s-body mt-3">{area.lead}</p>
            </div>
            <Link href={areaHref(area)} className="s-btn s-btn--ghost justify-self-start">
              More on {area.label}
            </Link>
          </div>
        </Live>
      </div>
    </div>
  );
}
