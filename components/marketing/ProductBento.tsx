import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";

import { PRODUCT_AREAS, areaHref, type ProductArea } from "@/lib/product-content";

/**
 * All six product areas in three rows, as one composed object rather than six equal
 * cards. Unequal cells are what make a grid look designed instead of generated, and
 * the sizes are not arbitrary: Trades is the widest because everything else in the
 * product reads from it, and Trading Memory runs the full width because it is the one
 * area that spans your whole history.
 *
 * Photography carries this section — it is the only place on the page where the
 * product is shown rather than argued.
 */
interface Layout {
  /** Column span at each breakpoint, plus the fixed height of its row. */
  span: string;
  /** Rendered width at each breakpoint, so the browser never fetches a 4x image. */
  sizes: string;
}

/*
 * The tablet composition mirrors the desktop one at half the columns — wide, a pair, a
 * pair, wide — so the rhythm survives the breakpoint instead of collapsing into six
 * identical stacked cards.
 */
const LAYOUT: Record<string, Layout> = {
  trades: {
    span: "sm:col-span-2 lg:col-span-4 lg:h-[21rem]",
    sizes: "(min-width: 1024px) 64vw, 100vw",
  },
  playbook: {
    span: "lg:col-span-2 lg:h-[21rem]",
    sizes: "(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw",
  },
  insights: {
    span: "lg:col-span-2 lg:h-[18rem]",
    sizes: "(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw",
  },
  coach: {
    span: "lg:col-span-2 lg:h-[18rem]",
    sizes: "(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw",
  },
  development: {
    span: "lg:col-span-2 lg:h-[18rem]",
    sizes: "(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw",
  },
  "trading-memory": {
    span: "sm:col-span-2 lg:col-span-6 lg:h-[15rem]",
    sizes: "(min-width: 1024px) 92vw, 100vw",
  },
};

function Cell({ area }: { area: ProductArea }) {
  const Icon = area.icon;

  return (
    <Link
      href={areaHref(area)}
      className={`group ring-line hover:ring-accent/40 relative block h-64 overflow-hidden rounded-2xl ring-1 transition-[box-shadow] duration-300 ${LAYOUT[area.slug].span}`}
    >
      <Image
        src={area.image}
        alt=""
        fill
        sizes={LAYOUT[area.slug].sizes}
        className="ease-out-soft object-cover object-center transition-transform duration-700 group-hover:scale-[1.05]"
      />

      {/* Legibility for the caption, and a seat for the image inside the page. */}
      <div
        aria-hidden="true"
        className="from-hero-ground via-hero-ground/55 absolute inset-0 bg-linear-to-t to-transparent to-72%"
      />

      <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-4 p-6 lg:p-7">
        <div className="min-w-0">
          <span className="text-faint group-hover:text-accent flex items-center gap-2.5 transition-colors duration-200">
            <Icon className="size-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
            <span className="label">{area.group}</span>
          </span>
          <h3 className="mt-3 text-[clamp(1.125rem,1.5vw,1.375rem)] leading-tight font-medium tracking-[-0.02em]">
            {area.label}
          </h3>
          <p className="text-muted mt-1.5 max-w-sm text-small">{area.summary}</p>
        </div>

        <ArrowUpRight
          className="text-faint group-hover:text-accent size-5 shrink-0 translate-y-1 transition-all duration-300 group-hover:translate-y-0"
          strokeWidth={1.5}
          aria-hidden="true"
        />
      </div>
    </Link>
  );
}

/** LAYOUT is declared in grid order, so there is no second list to keep in step. */
export function ProductBento() {
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6 lg:gap-4">
      {Object.keys(LAYOUT).map((slug) => {
        const area = PRODUCT_AREAS.find((a) => a.slug === slug);
        return area ? <Cell key={slug} area={area} /> : null;
      })}
    </div>
  );
}
