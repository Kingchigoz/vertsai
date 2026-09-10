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

/** The footer lists every top-level destination, Product included. */
const FOOTER_NAV = [{ label: "Product", href: "/product" }, ...NAV];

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
        <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-10 px-6 py-14 sm:flex-row sm:items-end sm:justify-between lg:px-14">
          <div>
            <Logo variant="symbol" className="h-7 w-auto" />
            <SectionLabel as="p" tone="faint" className="mt-5 block">
              Develop the trader behind the trade.
            </SectionLabel>
          </div>

          <nav aria-label="Footer">
            <ul className="flex flex-wrap items-center gap-x-8 gap-y-3">
              {FOOTER_NAV.map((item) => (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    className="text-muted hover:text-text text-small transition-colors duration-150"
                  >
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          <p className="text-faint text-small">
            © {new Date().getFullYear()} Vertsai
          </p>
        </div>
      </footer>
    </div>
  );
}
