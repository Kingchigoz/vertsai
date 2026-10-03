import Link from "next/link";
import { cn } from "@/lib/cn";

type Variant = "primary" | "secondary" | "ghost" | "accent-subtle";
type Size = "sm" | "md" | "lg";

const BASE =
  "inline-flex cursor-pointer items-center justify-center gap-2 rounded-full font-medium whitespace-nowrap transition-colors duration-150 ease-out-soft disabled:cursor-not-allowed disabled:opacity-45";

const VARIANTS: Record<Variant, string> = {
  /* The one emerald action per screen. Gradient sampled from the logo's own stops. */
  primary:
    "bg-linear-to-r from-accent to-accent-deep text-on-accent hover:from-accent-light hover:to-accent",
  /*
   * Raised on hover, not filled to --color-surface.
   *
   * It used to hover to bg-surface, which is exactly what a DashPanel already is — so
   * every secondary button inside a panel had a hover state that changed nothing. The
   * step above the surface reads on the panel and on the page ground alike.
   */
  secondary: "border border-line-strong text-text hover:bg-surface-raised",
  ghost: "text-muted hover:text-text",
  "accent-subtle":
    "border border-accent/40 bg-accent/[0.10] text-accent hover:border-accent/60 hover:bg-accent/[0.16]",
};

const SIZES: Record<Size, string> = {
  sm: "h-8 px-3.5 text-small",
  md: "h-10 px-5 text-small",
  lg: "h-12 px-7 text-body",
};

/** A button's classes, for something that must look exactly like one without being one. */
export function buttonClassName({ variant = "secondary", size = "md", className }: { variant?: Variant; size?: Size; className?: string }) {
  return cn(BASE, VARIANTS[variant], SIZES[size], className);
}

interface StyleProps {
  variant?: Variant;
  size?: Size;
  className?: string;
  children: React.ReactNode;
}

export function Button({
  variant = "secondary",
  size = "md",
  className,
  children,
  ...props
}: StyleProps & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      className={buttonClassName({ variant, size, className })}
      {...props}
    >
      {children}
    </button>
  );
}

export function ButtonLink({
  href,
  variant = "secondary",
  size = "md",
  className,
  children,
}: StyleProps & { href: string }) {
  return (
    <Link
      href={href}
      className={buttonClassName({ variant, size, className })}
    >
      {children}
    </Link>
  );
}
