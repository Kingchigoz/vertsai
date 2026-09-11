import {
  CAPITAL_KIND_LABELS,
  PROP_PHASE_LABELS,
  type CapitalKind,
  type PropPhase,
} from "@/lib/trading/accounts";
import { cn } from "@/lib/cn";

/**
 * What kind of money this is, stated on the account itself.
 *
 * Only funded and cash carry the emerald; evaluation is deliberately neutral. The
 * colour is doing real work here rather than decorating — a trader glancing at a list
 * should be able to see which rows represent money without reading a word, and
 * evaluation rows must never look like the others.
 */
const TONES: Record<CapitalKind, string> = {
  cash: "border-accent/35 text-accent bg-accent/10",
  funded: "border-accent/35 text-accent bg-accent/10",
  evaluation: "border-line-strong text-faint bg-surface-raised",
};

export function CapitalKindBadge({
  capitalKind,
  className,
}: {
  capitalKind: CapitalKind;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "label inline-flex shrink-0 items-center rounded-full border px-2.5 py-1",
        TONES[capitalKind],
        className,
      )}
    >
      {CAPITAL_KIND_LABELS[capitalKind]}
    </span>
  );
}

export function PhaseBadge({ phase }: { phase: PropPhase }) {
  return (
    <span className="border-line text-muted inline-flex shrink-0 items-center rounded-full border px-2.5 py-1 text-xs">
      {PROP_PHASE_LABELS[phase]}
    </span>
  );
}
