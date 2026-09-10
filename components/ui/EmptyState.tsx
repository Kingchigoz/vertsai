import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/cn";
import { SectionLabel } from "@/components/ui/SectionLabel";

/**
 * Vertsai launches with no data, so empty states are the first impression rather
 * than an edge case. Each one names what will fill it — the interface should read
 * as unstarted, never as broken.
 */
export function EmptyState({
  icon: Icon,
  label,
  title,
  description,
  action,
  className,
}: {
  icon?: LucideIcon;
  /** Optional eyebrow, e.g. the section name. */
  label?: string;
  title: string;
  description: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-start", className)}>
      {Icon ? (
        <Icon
          className="text-faint mb-5 size-5"
          strokeWidth={1.5}
          aria-hidden="true"
        />
      ) : null}

      {label ? <SectionLabel className="mb-3 block">{label}</SectionLabel> : null}

      <p className="text-title">{title}</p>

      <p className="text-muted text-small mt-3 max-w-prose">{description}</p>

      {action ? <div className="mt-6">{action}</div> : null}
    </div>
  );
}
