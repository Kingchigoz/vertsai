/*
 * Keyboard focus at the end of a Finance flow.
 *
 * A flow that ends by removing the element holding focus — the inline allocation editor,
 * or a confirmation opened from a dialog that has already closed — leaves focus on <body>,
 * and the next Tab starts again from the top of the page. These helpers hand it back to a
 * control that survives the flow instead. They depend on nothing but the few DOM members
 * they use, so they can be exercised without a browser.
 */

/** Carried by every control that starts a flow on one payout: its Allocate or View button. */
export const PAYOUT_TRIGGER = "data-payout-trigger";

/** Carried by the control a dialog should focus when it opens, e.g. Cancel on a confirmation. */
export const INITIAL_FOCUS = "data-initial-focus";

type Focusable = { focus(options?: FocusOptions): void };
type FocusRoot = {
  readonly activeElement: unknown;
  readonly body: unknown;
  querySelector(selector: string): Focusable | null;
};
type Schedule = (run: () => void, ms: number) => void;

const defaultSchedule: Schedule = (run, ms) => {
  window.setTimeout(run, ms);
};

/**
 * Return focus to the control standing for `payoutId` once the flow has ended.
 *
 * Runs after the current update has committed, and only if focus was actually lost: a
 * flow that moved focus on deliberately (View, then Edit) keeps it. Retries briefly,
 * because after a save or a delete the payout's control only appears — in Allocation
 * history or back under Unallocated — once the page's data has refreshed.
 */
export function returnFocusToPayout(
  root: FocusRoot,
  payoutId: string,
  { schedule = defaultSchedule, attempts = 20, interval = 100 }: { schedule?: Schedule; attempts?: number; interval?: number } = {},
): void {
  const selector = `[${PAYOUT_TRIGGER}="${payoutId.replace(/["\\]/g, "\\$&")}"]`;
  const attempt = (left: number) => {
    const lost = !root.activeElement || root.activeElement === root.body;
    if (!lost) return;
    const target = root.querySelector(selector);
    if (target) {
      target.focus();
      return;
    }
    if (left > 0) schedule(() => attempt(left - 1), interval);
  };
  schedule(() => attempt(attempts), 0);
}

/**
 * Escape on a Finance dialog. The browser would close the <dialog> itself; the close goes
 * through React instead, so the dialog and its state leave together, and every way out —
 * Escape, ×, Cancel, the backdrop — is the same close.
 */
export function onDialogCancel(onClose: () => void) {
  return (event: { preventDefault(): void }) => {
    event.preventDefault();
    onClose();
  };
}

/**
 * Focus a dialog's chosen initial control, if it names one.
 *
 * `showModal()` runs the platform's own focusing steps, which honour only a real
 * `autofocus` attribute (React's `autoFocus` does not write one) and otherwise pick the
 * first focusable element — the × button. Called straight after `showModal()`.
 */
export function focusInitial(dialog: { querySelector(selector: string): Focusable | null }): boolean {
  const target = dialog.querySelector(`[${INITIAL_FOCUS}]`);
  if (!target) return false;
  target.focus();
  return true;
}
