import Link from "next/link";
import { ChevronRight } from "lucide-react";

export interface Crumb {
  label: string;
  href?: string;
}

/** Three levels of nesting needs a way back up. */
export function Breadcrumb({ trail }: { trail: Crumb[] }) {
  return (
    <nav aria-label="Breadcrumb" className="pt-36">
      <ol className="flex flex-wrap items-center gap-2">
        {trail.map((crumb, i) => {
          const last = i === trail.length - 1;

          return (
            <li key={crumb.label} className="flex items-center gap-2">
              {crumb.href && !last ? (
                <Link
                  href={crumb.href}
                  className="text-muted hover:text-text text-small transition-colors duration-150"
                >
                  {crumb.label}
                </Link>
              ) : (
                <span className="text-faint text-small" aria-current="page">
                  {crumb.label}
                </span>
              )}

              {!last ? (
                <ChevronRight
                  className="text-faint size-3.5"
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
              ) : null}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
