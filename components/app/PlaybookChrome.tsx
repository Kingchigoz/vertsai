import Link from "next/link";
import { Plus } from "lucide-react";

/**
 * The top of the Playbook: what it is, and the one way to add to it (approved redesign,
 * King 2026-10-14: no eyebrow label, no coloured word). Nothing in it depends on which setups
 * the trader has, so the loading screen draws this same header and the page lands on it unmoved.
 */
export function PlaybookHeader() {
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4 pt-8">
      <div className="min-w-0">
        <h1 className="text-[clamp(1.875rem,3vw,2.5rem)] leading-[1.05] font-semibold tracking-[-0.03em]">Playbook</h1>
        <p className="text-muted mt-2 text-[0.9375rem]">Your setups, ranked by what they have made.</p>
      </div>
      <Link
        href="/app/playbook/new"
        className="bg-text text-bg inline-flex h-11 shrink-0 items-center gap-2 rounded-full pr-5 pl-4 text-small font-semibold transition-opacity duration-150 hover:opacity-90"
      >
        <Plus className="size-4" strokeWidth={2.5} aria-hidden="true" />
        Create setup
      </Link>
    </header>
  );
}
