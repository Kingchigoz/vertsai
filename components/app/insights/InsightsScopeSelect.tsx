import Link from "next/link";
import { Check, ChevronDown } from "lucide-react";

import { cn } from "@/lib/cn";
import { Dropdown } from "@/components/ui/Dropdown";

export interface ScopeOption {
  /** The `?account=` value: "all", or an account id. */
  value: string;
  name: string;
  detail: string;
}

/**
 * Which accounts Insights is reading: All accounts, or one. Drawn as the same box and menu of
 * links as the account chooser everywhere else (components/app/CalendarAccountSelect), so the
 * choice stays in the URL. A trader with a single account sees it without a chevron.
 */
export function InsightsScopeSelect({ options, current }: { options: readonly ScopeOption[]; current: string }) {
  const active = options.find((o) => o.value === current) ?? options[0]!;
  if (options.length <= 1) {
    return (
      <div className="border-line bg-surface w-full rounded-xl border px-3.5 py-2 text-left sm:w-60">
        <Identity option={active} />
      </div>
    );
  }
  return (
    <Dropdown
      className="w-full sm:w-60"
      label={`Insights for: ${active.name}. Choose different accounts`}
      trigger={
        <>
          <Identity option={active} />
          <ChevronDown className="text-muted size-4 shrink-0" aria-hidden="true" />
        </>
      }
      triggerClassName={cn(
        "flex w-full cursor-pointer items-center gap-3 text-left",
        "border-line bg-surface hover:border-line-strong rounded-xl border px-3.5 py-2",
        "ease-out-soft transition-colors duration-150",
        "focus-visible:outline-accent focus-visible:outline-2",
      )}
      panelClassName="border-line bg-surface absolute right-0 z-20 mt-1.5 w-full min-w-[15rem] rounded-xl border p-1 shadow-lg"
    >
      {options.map((option) => {
        const selected = option.value === active.value;
        return (
          <Link
            key={option.value}
            href={`/app/insights?account=${encodeURIComponent(option.value)}`}
            data-dismiss
            aria-current={selected ? "true" : undefined}
            className={cn(
              "ease-out-soft flex items-center gap-3 rounded-lg px-2.5 py-2 transition-colors duration-150",
              selected ? "bg-selected" : "hover:bg-surface-raised",
            )}
          >
            <Identity option={option} />
            {selected ? <Check className="text-accent size-4 shrink-0" aria-hidden="true" /> : null}
          </Link>
        );
      })}
    </Dropdown>
  );
}

function Identity({ option }: { option: ScopeOption }) {
  return (
    <span className="min-w-0 flex-1">
      <span className="text-text block truncate text-[0.875rem] leading-tight font-medium">{option.name}</span>
      <span className="text-faint block truncate text-[0.75rem] leading-tight">{option.detail}</span>
    </span>
  );
}
