import Link from "next/link";

import { PRODUCT_GROUPS, areaHref, areasInGroup, getGroup, type ProductArea } from "@/lib/product-content";

/**
 * Every area of the product, above each product page's opening, so any area is one
 * click from any other. The groups are labels, not links: everything under them is
 * already here.
 */
export function AreaNav({ area }: { area: ProductArea }) {
  return (
    <nav aria-label="Product areas" className="s-acx-nav s-wrap pt-28 lg:pt-32">
      <div className="s-area-row -mx-[var(--s-gutter)] flex items-center gap-2 overflow-x-auto px-[var(--s-gutter)] pb-1">
        <Link href="/product" className="s-faint mr-1 shrink-0 text-[0.875rem] hover:text-[var(--s-text)]">
          Product
        </Link>
        {PRODUCT_GROUPS.map((group) => (
          <span key={group.slug} className="flex shrink-0 items-center gap-2">
            <span className="s-faint ml-2 shrink-0 text-[0.8125rem]">{group.label}</span>
            {areasInGroup(group.slug).map((a) => (
              <Link
                key={a.slug}
                href={areaHref(a)}
                className="s-chip inline-flex shrink-0 items-center"
                aria-current={a.slug === area.slug ? "page" : undefined}
              >
                {a.label}
              </Link>
            ))}
          </span>
        ))}
      </div>
    </nav>
  );
}

/**
 * The close of every product page: what the area does (or will do), from
 * lib/product-content.ts, and the group it belongs to.
 */
export function AreaWillDo({ area }: { area: ProductArea }) {
  const group = getGroup(area.group);
  return (
    <section className="s-rule">
      <div className="s-wrap s-section">
        <h2 className="s-h2 max-w-3xl">{area.willDoHeading ?? "What it will do"}</h2>
        <ul className="mt-12 grid gap-x-10 sm:grid-cols-2 lg:grid-cols-3">
          {area.willDo.map((item) => (
            <li key={item} className="flex gap-4 border-t border-[var(--s-line)] py-6 text-[1.0625rem] leading-snug">
              <span className="mt-[0.55em] size-1.5 shrink-0 rounded-full bg-[var(--s-emerald)]" aria-hidden="true" />
              {item}
            </li>
          ))}
        </ul>
        {group ? (
          <p className="s-small mt-14">
            Part of {group.label}: {group.title} {group.accent}
          </p>
        ) : null}
      </div>
    </section>
  );
}
