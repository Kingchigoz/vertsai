import { SOPHIA_AI_LABEL } from "@/lib/support/copy";

/** SUP-001: the "AI assistant" label that sits next to Sophia's name everywhere she appears. */
export function SophiaBadge() {
  return (
    <span className="border-line-strong text-muted inline-flex h-5 items-center rounded-full border px-2 text-[0.6875rem] font-medium tracking-wide uppercase">
      {SOPHIA_AI_LABEL}
    </span>
  );
}
