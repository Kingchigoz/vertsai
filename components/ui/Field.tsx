import { cloneElement, isValidElement, type ReactNode } from "react";

import { cn } from "@/lib/cn";

type DescribedControlProps = {
  "aria-describedby"?: string;
  "aria-invalid"?: boolean | "false" | "true";
  className?: string;
};

function descriptionIds(existing: string | undefined, own: string | undefined) {
  return Array.from(new Set(`${existing ?? ""} ${own ?? ""}`.trim().split(/\s+/).filter(Boolean))).join(
    " ",
  ) || undefined;
}

/**
 * A labelled form control. The label is always a real <label> bound by id —
 * placeholders are never used as labels.
 */
export function Field({
  id,
  label,
  hint,
  error,
  children,
  className,
}: {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  children: ReactNode;
  className?: string;
}) {
  const descriptionId = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  const control = isValidElement<DescribedControlProps>(children)
    ? cloneElement(children, {
        "aria-describedby": descriptionIds(
          children.props["aria-describedby"],
          descriptionId,
        ),
        "aria-invalid": error ? true : children.props["aria-invalid"],
        className: cn(
          children.props.className,
          error &&
            "aria-invalid:border-error aria-invalid:hover:border-error aria-invalid:focus:border-error",
        ),
      })
    : children;

  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <label htmlFor={id} className="text-small text-muted">
        {label}
      </label>
      {control}
      {error ? (
        <p id={`${id}-error`} className="text-error text-small">
          {error}
        </p>
      ) : hint ? (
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
