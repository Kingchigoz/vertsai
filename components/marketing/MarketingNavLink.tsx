"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { cn } from "@/lib/cn";

/**
 * A top-level header link. Brighter and heavier than body copy so the navigation
 * holds its own against the hero; emerald marks the current section and nothing else.
 */
export function MarketingNavLink({
  href,
  children,
}: {
  href: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const active = pathname.startsWith(href);

  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "text-[15px] font-medium transition-colors duration-150",
        active ? "text-accent" : "text-text/85 hover:text-text",
      )}
    >
      {children}
    </Link>
  );
}
