import { cn } from "@/lib/cn";

/**
 * The brand's wide-tracked uppercase micro-label.
 * Used as the eyebrow above a section rather than a heavy heading — hierarchy
 * here comes from type, not from size or weight.
 */
export function SectionLabel({
  children,
  tone = "muted",
  className,
  as: Tag = "span",
}: {
  children: React.ReactNode;
  tone?: "muted" | "accent" | "faint";
  className?: string;
  as?: "span" | "h2" | "p";
}) {
  const tones = {
    muted: "text-muted",
    accent: "text-accent",
    faint: "text-faint",
  } as const;

  return <Tag className={cn("label", tones[tone], className)}>{children}</Tag>;
}
