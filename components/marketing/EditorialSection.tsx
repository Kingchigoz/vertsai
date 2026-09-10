import { SectionLabel } from "@/components/ui/SectionLabel";

/**
 * Editorial layout: a sticky numbered label in the left column, content in the right.
 * The label is the section's entire chrome — no card, no box, no heavy heading.
 */
export function EditorialSection({
  index,
  label,
  children,
  id,
}: {
  index: string;
  label: string;
  children: React.ReactNode;
  id?: string;
}) {
  return (
    <section
      id={id}
      className="border-line scroll-mt-28 grid gap-8 border-t py-16 lg:grid-cols-12 lg:gap-16 lg:py-24"
    >
      <div className="lg:col-span-3">
        <div className="lg:sticky lg:top-32">
          <span className="text-faint block font-mono text-small">{index}</span>
          <SectionLabel as="h2" className="mt-3 block">
            {label}
          </SectionLabel>
        </div>
      </div>
      <div className="lg:col-span-9">{children}</div>
    </section>
  );
}

/** A large statement used to break the rhythm of body copy. */
export function Statement({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <p
      className={`text-[clamp(1.375rem,2.6vw,2rem)] leading-[1.3] font-medium tracking-[-0.015em] ${className ?? ""}`}
    >
      {children}
    </p>
  );
}
