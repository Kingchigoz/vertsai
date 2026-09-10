import Link from "next/link";

import { areaHref, type ProductArea } from "@/lib/product-content";

/** One product area, as a link. Used on the hub and on group pages. */
export function ProductAreaCard({ area }: { area: ProductArea }) {
  const Icon = area.icon;

  return (
    <Link
      href={areaHref(area)}
      className="group bg-surface border-line hover:border-line-strong flex flex-col rounded-2xl border p-6 transition-colors duration-150 sm:p-7"
    >
      <Icon
        className="text-faint group-hover:text-accent size-5 transition-colors duration-150"
        strokeWidth={1.5}
        aria-hidden="true"
      />
      <span className="mt-5 text-title">{area.label}</span>
      <span className="text-muted text-small mt-3">{area.summary}</span>
    </Link>
  );
}
