import { Plus } from "lucide-react";

import { ButtonLink } from "@/components/ui/Button";
import { SectionLabel } from "@/components/ui/SectionLabel";

/**
 * The top of the Playbook: what it is, and the one way to add to it. Nothing in it depends on
 * which setups the trader has — the Playbook is the trader's own, never an account's — so the
 * loading screen draws this same header and the page that arrives lands on it unmoved.
 */
export function PlaybookHeader() {
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-8 gap-y-5 pt-10 pb-7 lg:pt-12">
      <div className="min-w-0">
        <SectionLabel as="p">Playbook</SectionLabel>
        <h1 className="mt-4 text-[clamp(2rem,3.4vw,2.75rem)] leading-[1.05] font-semibold tracking-[-0.03em]">
          Your <span className="text-accent in-[[data-environment=depth][data-theme=light]]:text-accent-deep">playbook</span>
        </h1>
        <p className="text-muted mt-3 text-body">
          Your trading setups, rules and notes — all in one place.
        </p>
      </div>
      <ButtonLink href="/app/playbook/new" variant="primary" size="md" className="max-sm:h-11">
        <Plus className="size-4" strokeWidth={2} aria-hidden="true" />
        Create setup
      </ButtonLink>
    </header>
  );
}
