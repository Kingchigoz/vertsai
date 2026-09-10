import { cn } from "@/lib/cn";

/**
 * A labelled form control. The label is always a real <label> bound by id —
 * placeholders are never used as labels.
 */
export function Field({
  id,
  label,
  hint,
  children,
  className,
}: {
  id: string;
  label: string;
  hint?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <label htmlFor={id} className="text-small text-muted">
        {label}
      </label>
      {children}
      {hint ? (
        <p id={`${id}-hint`} className="text-faint text-small">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function Input({
  className,
  ...props
}: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn(
        "bg-surface border-line text-text placeholder:text-faint h-11 rounded-xl border px-4 text-body transition-colors duration-150 ease-out-soft",
        "hover:border-line-strong focus:border-line-strong",
        className,
      )}
      {...props}
    />
  );
}
