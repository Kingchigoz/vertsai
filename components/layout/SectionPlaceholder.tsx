import { EmptyState } from "@/components/ui/EmptyState";
import { SectionLabel } from "@/components/ui/SectionLabel";
import { findNavItem } from "@/lib/navigation";

/**
 * Every section in the sidebar resolves to a real page that explains itself.
 * These are unbuilt, not broken — and they say which.
 */
export function SectionPlaceholder({ href }: { href: string }) {
  const item = findNavItem(href);

  if (!item) return null;

  return (
    <div className="mx-auto w-full max-w-3xl">
      <header className="pt-14 pb-12">
        <SectionLabel as="p">{item.label}</SectionLabel>
        <h1 className="text-display mt-5">{item.label}</h1>
      </header>

      <EmptyState
        icon={item.icon}
        title="This section isn't built yet."
        description={item.summary}
      />
    </div>
  );
}
