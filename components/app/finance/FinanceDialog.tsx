"use client";

import { useActionState, useCallback, useEffect, useId, useRef } from "react";
import { X } from "lucide-react";

import { cn } from "@/lib/cn";
import { INITIAL_ACTION_STATE, type FinanceActionState } from "@/app/app/finance/finance-action-state";

import { INITIAL_FOCUS, focusInitial, onDialogCancel } from "./focus-return";

/**
 * A modal, on the platform's own <dialog>.
 *
 * showModal() makes everything behind it inert, so focus cannot leave it; Escape closes it
 * natively; and when it closes the browser returns focus to whatever opened it. A press on
 * the backdrop (the dialog element itself, outside its panel) closes it too. It is only in
 * the document while open, so a closed form never keeps stale state.
 */
export function FinanceDialog({
  open,
  onClose,
  title,
  description,
  children,
  wide = false,
  variant = "panel",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  wide?: boolean;
  /**
   * "panel": a side panel from the right (30rem; a bottom sheet under 640px), for adding and
   * editing (approved redesign, King 2026-10-14). "dialog": a small centred dialog, for confirming.
   */
  variant?: "panel" | "dialog";
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  // Opened when the element attaches, not from an effect, so a node React replaces during
  // hydration is still shown as a modal.
  const opener = useRef<HTMLElement | null>(null);
  const attach = useCallback((node: HTMLDialogElement | null) => {
    ref.current = node;
    if (node && !node.open && node.isConnected) {
      opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      node.showModal();
      focusInitial(node);
    }
  }, []);

  /*
   * The browser returns focus to the opener only when a dialog is closed, not when React
   * removes it, so focus is handed back here: on close, and if the dialog unmounts open.
   */
  const restore = useCallback(() => {
    const target = opener.current;
    opener.current = null;
    // Only when focus was actually lost; a flow that moved it on (View, then Edit) keeps it.
    window.setTimeout(() => {
      const lost = !document.activeElement || document.activeElement === document.body;
      if (lost && target?.isConnected) target.focus({ preventScroll: true });
    }, 0);
  }, []);
  useEffect(() => {
    if (!open) restore();
  }, [open, restore]);
  useEffect(() => restore, [restore]);

  if (!open) return null;

  return (
    <dialog
      ref={attach}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onClose={onClose}
      onCancel={onDialogCancel(onClose)}
      onPointerDown={(event) => {
        if (event.target === ref.current) onClose();
      }}
      className={cn(
        "bg-surface-raised border-line-strong text-text overflow-hidden border p-0 shadow-2xl backdrop:bg-black/55",
        variant === "dialog"
          ? cn("fn-confirm m-auto max-h-[min(92dvh,56rem)] w-[calc(100vw-2rem)] rounded-2xl", wide ? "max-w-[56rem]" : "max-w-sm")
          : cn(
              "fn-panel fixed m-0 ml-auto h-dvh max-h-dvh w-[min(30rem,100vw)] rounded-l-2xl border-r-0",
              wide && "w-[min(44rem,100vw)]",
              "max-sm:mt-auto max-sm:ml-0 max-sm:h-auto max-sm:max-h-[92dvh] max-sm:w-full max-sm:max-w-full max-sm:rounded-t-2xl max-sm:rounded-l-none max-sm:border-r max-sm:border-b-0",
            ),
      )}
    >
      <style>{PANEL_MOTION}</style>
      <div className={cn("flex flex-col", variant === "panel" ? "h-full max-h-[inherit]" : "max-h-[inherit]")}>
        <div className="border-line flex items-start justify-between gap-4 border-b px-5 py-4 sm:px-6">
          <div className="min-w-0">
            <h2 id={titleId} className="text-[1.125rem] font-semibold tracking-[-0.01em]">{title}</h2>
            {description ? <p id={descriptionId} className="text-muted mt-0.5 text-[0.8125rem]">{description}</p> : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="text-muted hover:text-text hover:bg-surface-raised focus-visible:outline-accent -mr-2 inline-flex size-10 shrink-0 items-center justify-center rounded-lg transition-colors focus-visible:outline-2"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
        <div className="min-h-0 overflow-y-auto overscroll-contain">{children}</div>
      </div>
    </dialog>
  );
}

/* Panels slide in on the drawer curve (320ms); the confirm dialog fades in (150ms). Reduced motion: no movement. */
const PANEL_MOTION = `
.fn-panel[open] { animation: fn-panel-in 320ms cubic-bezier(0.32,0.72,0,1) both; }
@keyframes fn-panel-in { from { transform: translateX(100%); } }
@media (max-width: 639px) { .fn-panel[open] { animation-name: fn-sheet-in; } }
@keyframes fn-sheet-in { from { transform: translateY(100%); } }
.fn-confirm[open] { animation: fn-confirm-in 150ms cubic-bezier(0.23,1,0.32,1) both; }
@keyframes fn-confirm-in { from { opacity: 0; transform: scale(0.97); } }
@media (prefers-reduced-motion: reduce) { .fn-panel[open], .fn-confirm[open] { animation: none; } }
`;

/** Closes the caller once a save has succeeded, once per success. */
export function useCloseOnSuccess(state: FinanceActionState, onDone: (message: string | null) => void) {
  const seen = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (state.ok && state.at && state.at !== seen.current) {
      seen.current = state.at;
      onDone(state.message);
    }
  }, [state, onDone]);
}

export function FormMessage({ state }: { state: FinanceActionState }) {
  if (state.ok || !state.message) return null;
  return (
    <p role="alert" className="border-error/40 bg-error/10 text-text rounded-lg border px-3 py-2 text-[0.8125rem]">
      {state.message}
    </p>
  );
}

/**
 * A destructive action, confirmed in words that say exactly what goes and what stays.
 * Cancel holds the initial focus, so Enter on arrival never deletes anything; Escape,
 * the backdrop and × all close it the same way Cancel does.
 */
export function ConfirmDialog({
  open,
  onClose,
  onDone,
  title,
  body,
  action,
  fields,
  confirmLabel,
}: {
  open: boolean;
  onClose: () => void;
  onDone: (message: string | null) => void;
  title: string;
  body: React.ReactNode;
  action: (state: FinanceActionState, form: FormData) => Promise<FinanceActionState>;
  fields: Record<string, string>;
  confirmLabel: string;
}) {
  const [state, formAction, pending] = useActionState(action, INITIAL_ACTION_STATE);
  useCloseOnSuccess(state, onDone);

  return (
    <FinanceDialog open={open} onClose={onClose} title={title} variant="dialog">
      <form action={formAction} className="flex flex-col gap-4 px-5 py-5 sm:px-6">
        {Object.entries(fields).map(([name, value]) => (
          <input key={name} type="hidden" name={name} value={value} />
        ))}
        <div className="text-muted text-[0.875rem] leading-relaxed">{body}</div>
        <FormMessage state={state} />
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button {...{ [INITIAL_FOCUS]: "" }} type="button" onClick={onClose} className={SECONDARY_BUTTON}>
            Cancel
          </button>
          <button
            type="submit"
            disabled={pending}
            className="bg-error text-white hover:opacity-90 focus-visible:outline-accent inline-flex h-10 items-center justify-center rounded-full px-5 text-small font-medium transition-opacity focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50"
          >
            {pending ? "Deleting…" : confirmLabel}
          </button>
        </div>
      </form>
    </FinanceDialog>
  );
}

export const SECONDARY_BUTTON =
  "border-line-strong text-text hover:bg-surface-raised focus-visible:outline-accent inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-full border px-5 text-small font-medium whitespace-nowrap transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50";

export const PRIMARY_BUTTON =
  "bg-text text-bg hover:opacity-90 focus-visible:outline-accent inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-full px-5 text-small font-semibold whitespace-nowrap transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50";

const CONTROL =
  "bg-surface border-line text-text placeholder:text-faint w-full rounded-xl border px-3.5 text-[0.9375rem] transition-colors duration-150 hover:border-line-strong focus:border-line-strong focus-visible:outline-accent focus-visible:outline-2 aria-invalid:border-error disabled:opacity-55";

export function Control({ className, ...props }: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cn(CONTROL, "h-11", className)} {...props} />;
}

export function Select({ className, children, ...props }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={cn(CONTROL, "h-11 cursor-pointer pr-8", className)} {...props}>
      {children}
    </select>
  );
}

export function TextArea({ className, ...props }: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cn(CONTROL, "min-h-20 py-2.5 leading-relaxed", className)} {...props} />;
}

/** A labelled control with its hint or error beneath, bound by id. */
export function FormField({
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
  children: React.ReactElement<{ id?: string; "aria-describedby"?: string; "aria-invalid"?: boolean }>;
  className?: string;
}) {
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <label htmlFor={id} className="text-muted text-[0.8125rem]">{label}</label>
      <Described id={id} describedBy={describedBy} invalid={Boolean(error)}>{children}</Described>
      {error ? (
        <p id={`${id}-error`} className="text-error text-[0.8125rem]">{error}</p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-faint text-[0.75rem]">{hint}</p>
      ) : null}
    </div>
  );
}

function Described({
  id,
  describedBy,
  invalid,
  children,
}: {
  id: string;
  describedBy?: string;
  invalid: boolean;
  children: React.ReactElement<{ id?: string; "aria-describedby"?: string; "aria-invalid"?: boolean }>;
}) {
  const Element = children.type as React.ElementType;
  return <Element {...children.props} id={id} aria-describedby={describedBy} aria-invalid={invalid || undefined} />;
}

/** A request id per form opening, so a double submit cannot write twice. */
export function newRequestId(): string {
  return crypto.randomUUID().replace(/-/g, "");
}
