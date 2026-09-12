import Link from "next/link";

import { Logo } from "@/components/brand/Logo";
import { ProductMenu } from "@/components/marketing/ProductMenu";
import { MarketingNavLink } from "@/components/marketing/MarketingNavLink";
import { ButtonLink } from "@/components/ui/Button";
import { SectionLabel } from "@/components/ui/SectionLabel";

/** Product is rendered separately — it carries the dropdown. */
const NAV = [
  { label: "Principles", href: "/principles" },
  { label: "About", href: "/about" },
  // Pricing sits last, next to Get started — the strongest position for it.
  { label: "Pricing", href: "/pricing" },
];

/**
 * Footer link columns. Product entries point at the individual area pages rather
 * than the hub — a footer is where someone goes when they already know what they
 * are looking for.
 *
 * Written out rather than derived from lib/product-content.ts, because the order here
 * is editorial and differs from the registry's: a footer column is read top to bottom
 * by someone hunting for a word, not walked in the order a trader meets the product.
 * The cost is that a new area has to be added here too.
 */
const FOOTER_COLUMNS = [
  {
    heading: "Product",
    links: [
      { label: "Trades", href: "/product/trading/trades" },
      { label: "Accounts", href: "/product/trading/accounts" },
      { label: "Playbook", href: "/product/trading/playbook" },
      { label: "Insights", href: "/product/intelligence/insights" },
      { label: "Development", href: "/product/growth/development" },
      { label: "Coach", href: "/product/intelligence/coach" },
      { label: "Trading Memory", href: "/product/growth/trading-memory" },
    ],
  },
  {
    heading: "Company",
    links: [
      { label: "About", href: "/about" },
      { label: "Principles", href: "/principles" },
      { label: "Pricing", href: "/pricing" },
      { label: "Contact Us", href: "/contact" },
    ],
  },
  {
    heading: "Legal",
    links: [
      { label: "Privacy Policy", href: "/privacy" },
      { label: "Terms & Conditions", href: "/terms" },
    ],
  },
];

/**
 * Public site chrome. The header floats over the page rather than sitting above it,
 * so the hero image runs full-bleed to the top edge.
 */
export default function MarketingLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-screen flex-col">
      <header className="absolute inset-x-0 top-0 z-30">
        <div className="mx-auto flex h-24 w-full max-w-[1600px] items-center gap-10 px-6 lg:px-14">
          <Link href="/" aria-label="Vertsai home" className="shrink-0">
            <Logo variant="horizontal" className="h-8 w-auto" priority />
          </Link>

          <nav aria-label="Main" className="hidden lg:block">
            <ul className="flex items-center gap-10">
              <li>
                <ProductMenu />
              </li>
              {NAV.map((item) => (
                <li key={item.href}>
                  <MarketingNavLink href={item.href}>
                    {item.label}
                  </MarketingNavLink>
                </li>
              ))}
            </ul>
          </nav>

          <div className="ml-auto flex shrink-0 items-center gap-3">
            <ButtonLink
              href="/login"
              variant="secondary"
              size="md"
              className="h-11 px-5 text-[15px]"
            >
              Log in
            </ButtonLink>
            <ButtonLink
              href="/signup"
              variant="primary"
              size="md"
              className="h-11 px-5 text-[15px]"
            >
              Get started
            </ButtonLink>
          </div>
        </div>
      </header>

      <main className="flex-1">{children}</main>

      <footer className="border-line border-t">
        <div className="mx-auto w-full max-w-[1600px] px-6 py-14 lg:px-14">
          <div className="grid gap-12 lg:grid-cols-12 lg:gap-16">
            {/* Brand and disclaimer — the widest column, at roughly 40%. */}
            <div className="lg:col-span-5">
              <Logo variant="horizontal" className="h-7 w-auto" />

              <SectionLabel as="p" tone="faint" className="mt-6 block">
                Develop the trader behind the trade.
              </SectionLabel>

              <p className="text-muted mt-6 max-w-md text-small">
                Vertsai helps traders understand their behaviour, execution, and
                development through their own trading data.
              </p>

              <p className="text-faint mt-8 max-w-md text-xs leading-relaxed">
                Trading involves substantial risk and is not suitable for everyone.
                Past performance does not guarantee future results. Vertsai provides
                tools for analysis and trader development and does not provide
                financial or investment advice.
              </p>
            </div>

            {/* Three compact link columns. */}
            <nav
              aria-label="Footer"
              className="grid grid-cols-2 gap-8 sm:grid-cols-3 lg:col-span-7 lg:gap-8"
            >
              {FOOTER_COLUMNS.map((column) => (
                <div key={column.heading}>
                  <SectionLabel as="h2" tone="faint" className="block">
                    {column.heading}
                  </SectionLabel>
                  <ul className="mt-5 space-y-2.5">
                    {column.links.map((link) => (
                      <li key={link.href}>
                        <Link
                          href={link.href}
                          className="text-muted hover:text-text text-small transition-colors duration-150"
                        >
                          {link.label}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </nav>
          </div>

          <div className="border-line mt-12 border-t pt-6">
            <p className="text-faint text-xs">
              © {new Date().getFullYear()} Vertsai
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}
