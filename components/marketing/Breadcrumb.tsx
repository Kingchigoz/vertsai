import Link from "next/link";
import { ChevronRight } from "lucide-react";

import { cn } from "@/lib/cn";

export interface Crumb {
  label: string;
  href: string;
  /** The page you are on. Marked, but still a link. */
  current?: boolean;
}

/**
 * The trail carries every sibling at the current level, not just the path down to it —
 * opening Playbook should not make Trades disappear.
 *
 * Styling comes from the explicit `current` flag rather than from position. Position
 * stopped working the moment the current page was no longer last in the row, and it
 * had the side effect of dimming the page you are on below the links around it.
 */
export function Breadcrumb({ trail }: { trail: Crumb[] }) {
  return (
    <nav aria-label="Breadcrumb" className="pt-36">
      <ol className="flex flex-wrap items-center gap-2">
        {trail.map((crumb, i) => (
          <li key={`${crumb.href}-${crumb.label}`} className="flex items-center gap-2">
            <Link
              href={crumb.href}
              aria-current={crumb.current ? "page" : undefined}
              className={cn(
                "text-small transition-colors duration-150",
                crumb.current
                  ? "text-accent"
                  : "text-muted hover:text-text",
              )}
            >
              {crumb.label}
            </Link>

            {i < trail.length - 1 ? (
              <ChevronRight
                className="text-faint size-3.5"
                strokeWidth={1.5}
                aria-hidden="true"
              />
            ) : null}
          </li>
        ))}
      </ol>
    </nav>
  );
}
