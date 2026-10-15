import Link from "next/link";

import { PRODUCT_GROUPS, areaHref, areasInGroup } from "@/lib/product-content";

/**
 * The Product overview's opening picture: the whole product as a map. The three groups
 * are bands in the order the product works (records, then patterns, then change), with
 * each area a tile that opens its page. It replaces the group overview pages, which
 * only repeated these links.
 *
 * CSS only and light on purpose: the bands appear once, in order, on load; transform
 * and opacity only; nothing loops. Reduced motion shows the map in place.
 */
const VERBS: Record<string, string> = {
  trading: "What you did, and meant to do",
  intelligence: "What it shows about you",
  growth: "What you change, on purpose",
};

export function ProductMap() {
  return (
    <nav aria-label="The product" className="s-pbx__card s-map-x">
      {PRODUCT_GROUPS.map((group, gi) => (
        <div key={group.slug} className="s-map-x__band" style={{ "--i": gi } as React.CSSProperties}>
          {gi > 0 ? <span className="s-map-x__arrow" aria-hidden="true" /> : null}
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-[0.9375rem] font-medium">{group.label}</span>
            <span className="s-small">{VERBS[group.slug]}</span>
          </div>
          <ul className="s-map-x__tiles mt-2.5">
            {areasInGroup(group.slug).map((area) => {
              const Icon = area.icon;
              return (
                <li key={area.slug}>
                  <Link href={areaHref(area)} className="s-map-x__tile">
                    <Icon className="size-4 shrink-0 text-[var(--s-emerald)]" strokeWidth={1.75} aria-hidden="true" />
                    <span className="truncate">{area.label}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}
