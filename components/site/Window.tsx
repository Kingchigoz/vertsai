import { cn } from "@/lib/cn";

/**
 * An app window, drawn after the product's own surfaces. Every product picture on the
 * public site sits in one, and every one of those pictures is illustrative — the tag
 * says so on the window itself rather than in a footnote.
 */
export function Window({
  title,
  status,
  tag = "Illustrative",
  className,
  bare = false,
  children,
}: {
  title: string;
  /** A live status at the right of the bar, e.g. "imported". */
  status?: string;
  tag?: string | null;
  className?: string;
  /** Content only, no frame — when the demo already sits inside the app frame. */
  bare?: boolean;
  children: React.ReactNode;
}) {
  if (bare) return <div className={className}>{children}</div>;
  return (
    <div className={cn("s-window", className)}>
      <div className="s-window__bar">
        <span className="s-dots" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        <b>{title}</b>
        {status ? <span className="s-live-dot ml-auto">{status}</span> : null}
        {tag ? <span className={cn("s-tag", status && "ml-3")}>{tag}</span> : null}
      </div>
      {children}
    </div>
  );
}
