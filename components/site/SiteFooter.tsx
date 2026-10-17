import Link from "next/link";

import { Logo } from "@/components/brand/Logo";
import { PRODUCT_AREAS, areaHref } from "@/lib/product-content";

const COLUMNS = [
  {
    heading: "Product",
    links: [
      { label: "Overview", href: "/product" },
      ...PRODUCT_AREAS.map((area) => ({ label: area.label, href: areaHref(area) })),
    ],
  },
  {
    heading: "Company",
    links: [
      { label: "About", href: "/about" },
      { label: "Principles", href: "/principles" },
      { label: "Pricing", href: "/pricing" },
      { label: "Contact", href: "/contact" },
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

export function SiteFooter() {
  return (
    <footer className="border-t border-[var(--s-line)]">
      <div className="s-wrap grid gap-14 py-16 lg:grid-cols-12 lg:gap-10 lg:py-20">
        <div className="lg:col-span-5">
          <Logo variant="horizontal" className="h-7 w-auto" />
          <p className="s-body mt-6 max-w-sm">
            Vertsai helps traders understand their behaviour, execution and development
            through their own trading data.
          </p>
          <p className="s-faint mt-8 max-w-md text-[0.8125rem] leading-relaxed">
            Trading involves substantial risk and is not suitable for everyone. Past
            performance does not guarantee future results. Vertsai provides tools for
            analysis and trader development and does not provide financial or investment
            advice.
          </p>
          <p className="s-faint mt-3 max-w-md text-[0.8125rem] leading-relaxed">
            Not signals. Not financial advice.
          </p>
        </div>

        <nav aria-label="Footer" className="grid grid-cols-2 gap-10 sm:grid-cols-3 lg:col-span-6 lg:col-start-7">
          {COLUMNS.map((column) => (
            <div key={column.heading}>
              <h2 className="s-faint text-[0.875rem]">{column.heading}</h2>
              <ul className="mt-4 grid gap-2.5">
                {column.links.map((link) => (
                  <li key={link.href}>
                    <Link
                      href={link.href}
                      className="s-nav-link"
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
      <div className="s-wrap border-t border-[var(--s-line)] py-6">
        <p className="s-faint text-[0.8125rem]">© {new Date().getFullYear()} Vertsai</p>
      </div>
    </footer>
  );
}
