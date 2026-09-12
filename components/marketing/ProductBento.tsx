import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";

import { PRODUCT_AREAS, areaHref, type ProductArea } from "@/lib/product-content";

/**
 * The homepage's product composition: seven cells in three rows, as one composed object
 * rather than seven equal cards.
 *
 * Deliberately a chosen subset in a deliberate order, not a render of the registry.
 * LAYOUT decides what appears, at what size and in what sequence, so a new product area
 * joins this composition only when somebody has decided where it goes and what it
 * displaces — adding one to the registry does not silently break the grid.
 *
 * That is why Trades leads here while the registry, the app rail and the navigation all
 * put Accounts first. Those are ordered lists, and their order teaches the dependency.
 * This is a composition: its sequence is driven by the size and weight of each cell,
 * and it was reviewed and approved as it stands. Reordering it to match a list would
 * break a composed thing to satisfy a rule that does not apply to it.
 *
 * Unequal cells are what make a grid look designed instead of generated, and the sizes
 * are not arbitrary. Trades is the widest and the tallest because everything else in
 * the product reads from it. Accounts sits immediately beside it in the same row, at
 * the same height, because a trade is meaningless until you know whose money took it —
 * that is a position, not a leftover slot. Trading Memory keeps the broad closing cell
 * because it is the one area that spans your whole history.
 *
 * Photography carries this section — it is the only place on the page where the
 * product is shown rather than argued.
 */
interface Layout {
  /** Column span at each breakpoint, plus the fixed height of its row. */
  span: string;
  /** Rendered width at each breakpoint, so the browser never fetches a 4x image. */
  sizes: string;
  /**
   * Where the crop holds, when object-center would not.
   *
   * Six of the seven sources are square and sit centred in any cell. The Accounts
   * artwork is 16:9 and its subject — the three account slabs — sits right of centre,
   * so a centred crop shaves the outermost one. Biasing right keeps all three intact
   * at every breakpoint and spends the loss on empty sky instead.
   */
  position?: string;
}

/*
 * Desktop reads as wide-left, a run of three, then wide-right: the composition opens
 * and closes on a broad cell with an even rhythm between them.
 *
 * The tablet composition keeps the same idea at half the columns — wide, wide, a pair,
 * a pair, wide — so nothing is left as a half-width orphan at the end of a row.
 */
const LAYOUT: Record<string, Layout> = {
  trades: {
    span: "sm:col-span-2 lg:col-span-4 lg:h-[21rem]",
    sizes: "(min-width: 1024px) 64vw, 100vw",
  },
  accounts: {
    span: "sm:col-span-2 lg:col-span-2 lg:h-[21rem]",
    sizes: "(min-width: 1024px) 33vw, 100vw",
    position: "object-[72%_center]",
  },
  playbook: {
    span: "lg:col-span-2 lg:h-[18rem]",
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
    span: "lg:col-span-2 lg:h-[15rem]",
    sizes: "(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw",
  },
  "trading-memory": {
    span: "sm:col-span-2 lg:col-span-4 lg:h-[15rem]",
    sizes: "(min-width: 1024px) 62vw, 100vw",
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
        className={`ease-out-soft object-cover transition-transform duration-700 group-hover:scale-[1.05] ${LAYOUT[area.slug].position ?? "object-center"}`}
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
