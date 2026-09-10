import Link from "next/link";
import { cn } from "@/lib/cn";

type Variant = "primary" | "secondary" | "ghost";
type Size = "sm" | "md" | "lg";

const BASE =
  "inline-flex items-center justify-center gap-2 rounded-full font-medium whitespace-nowrap transition-colors duration-150 ease-out-soft disabled:cursor-not-allowed disabled:opacity-45";

const VARIANTS: Record<Variant, string> = {
  /* The one emerald action per screen. Gradient sampled from the logo's own stops. */
  primary:
    "bg-linear-to-r from-accent to-accent-deep text-bg hover:from-accent-light hover:to-accent",
  secondary: "border border-line-strong text-text hover:bg-surface",
  ghost: "text-muted hover:text-text",
};

const SIZES: Record<Size, string> = {
  sm: "h-8 px-3.5 text-small",
  md: "h-10 px-5 text-small",
  lg: "h-12 px-7 text-body",
};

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
      className={cn(BASE, VARIANTS[variant], SIZES[size], className)}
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
      className={cn(BASE, VARIANTS[variant], SIZES[size], className)}
    >
      {children}
    </Link>
  );
}
