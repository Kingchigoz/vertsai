import { SectionLabel } from "@/components/ui/SectionLabel";
import { cn } from "@/lib/cn";

/**
 * The shared frame for every concept diagram on the public site.
 *
 * One wrapper is what makes six different diagrams read as one system: same
 * surface, same hairline, same padding, same caption treatment. Diagrams supply
 * structure only — never numbers.
 */
export function Figure({
  label,
  caption,
  children,
  className,
}: {
  /** Tracked micro-label above the diagram. */
  label: string;
  /** One line beneath it, explaining what is being shown. */
  caption?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <figure
      className={cn(
        "bg-surface border-line rounded-2xl border p-6 sm:p-8",
        className,
      )}
    >
      <SectionLabel className="block">{label}</SectionLabel>

      <div className="mt-7">{children}</div>

      {caption ? (
        <figcaption className="text-muted border-line mt-7 border-t pt-5 text-small">
          {caption}
        </figcaption>
      ) : null}
    </figure>
  );
}
