import { cn } from "@/lib/cn";

/**
 * A surface. One background step up from the ground, one hairline — never
 * background + border + shadow together.
 */
export function Card({
  children,
  className,
  as: Tag = "section",
}: {
  children: React.ReactNode;
  className?: string;
  as?: "section" | "article" | "div";
}) {
  return (
    <Tag
      className={cn(
        "bg-surface border-line flex flex-col rounded-2xl border p-6 sm:p-8",
        className,
      )}
    >
      {children}
    </Tag>
  );
}
