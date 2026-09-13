/**
 * When a click on a trade row means "open this trade", and what a selection is.
 *
 * Pulled out of the table so the rules can be read and tested on their own. A row that
 * navigates is easy to write and easy to get subtly wrong — a checkbox that also opens
 * the trade, a modified click that loses its meaning, a drag to select text that ends
 * in a page change — and every one of those is a rule, not a rendering detail.
 */

/**
 * Anything a click could have meant other than "open this trade".
 *
 * Written as a description of controls rather than a list of the ones in the row today,
 * so a button added to a row later is safe because of what it is, not because somebody
 * remembered to come back here.
 */
export const ROW_INTERACTIVE_SELECTOR =
  "a, button, input, label, select, textarea, [role='button'], [role='checkbox']";

export interface RowClick {
  /** The click began inside a control — a checkbox, a link, a button. */
  startedInsideControl: boolean;
  /** Cmd, Ctrl, Shift or Alt was held: the browser's own meaning wins. */
  modifierKey: boolean;
  /** Text is selected, so the click was the end of a drag, not a tap. */
  hasTextSelection: boolean;
}

export function shouldOpenRow(click: RowClick): boolean {
  if (click.startedInsideControl) return false;
  if (click.modifierKey) return false;
  if (click.hasTextSelection) return false;
  return true;
}

/* ─────────────────────────────────────────────────────────────── selection ───── */

export function toggleSelection(
  current: ReadonlySet<string>,
  id: string,
  selected: boolean,
): Set<string> {
  const next = new Set(current);
  if (selected) next.add(id);
  else next.delete(id);
  return next;
}

/**
 * Select-all covers the page in front of the trader and nothing else.
 *
 * A history runs to thousands of trades across many pages; "all" meaning all of them
 * would let one checkbox arm a deletion of records nobody has looked at. It means the
 * rows on screen, which is what somebody ticking the box in the header can see.
 */
export function selectAllOnPage(pageIds: readonly string[], selected: boolean): Set<string> {
  return selected ? new Set(pageIds) : new Set();
}

/**
 * The selection, narrowed to what is actually on the page.
 *
 * Every consumer reads the selection through this, so a trade that has scrolled out of
 * the current page — or been deleted from under the selection — can never be acted on
 * invisibly. Order follows the page, not the order things were ticked.
 */
export function selectionOnPage(
  pageIds: readonly string[],
  selected: ReadonlySet<string>,
): string[] {
  return pageIds.filter((id) => selected.has(id));
}

export type HeaderCheckboxState = "none" | "some" | "all";

export function headerCheckboxState(
  pageIds: readonly string[],
  selected: ReadonlySet<string>,
): HeaderCheckboxState {
  if (pageIds.length === 0) return "none";
  const count = selectionOnPage(pageIds, selected).length;
  if (count === 0) return "none";
  return count === pageIds.length ? "all" : "some";
}

/** "1 selected", "3 selected". The count is always of what is on the page. */
export function describeSelection(count: number): string {
  return `${count} selected`;
}

/** "Delete" for one, "Delete selected" for several. */
export function deleteActionLabel(count: number): string {
  return count === 1 ? "Delete" : "Delete selected";
}
