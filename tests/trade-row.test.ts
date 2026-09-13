import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  ROW_INTERACTIVE_SELECTOR,
  deleteActionLabel,
  describeSelection,
  headerCheckboxState,
  selectAllOnPage,
  selectionOnPage,
  shouldOpenRow,
  toggleSelection,
} from "../lib/trade-row.ts";
import { checkNote, clearsNote, MAX_NOTE_LENGTH } from "../lib/trading/trade-notes.ts";

/**
 * The rules behind the trades list: when a click means "open this", what a selection
 * is, and what a submitted note becomes.
 *
 * These live outside the components so they can be exercised as decisions rather than
 * as rendering. The failure they exist to catch is the quiet one — a checkbox that also
 * navigates, a select-all that reaches past the page, a cleared note that refuses to
 * clear.
 */
const plainClick = {
  startedInsideControl: false,
  modifierKey: false,
  hasTextSelection: false,
};

describe("when a row click opens a trade", () => {
  it("opens on an ordinary click anywhere in the row", () => {
    assert.equal(shouldOpenRow(plainClick), true);
  });

  /* The whole reason selection can live in the row without fighting navigation. */
  it("never opens when the click began inside a control", () => {
    assert.equal(shouldOpenRow({ ...plainClick, startedInsideControl: true }), false);
  });

  it("leaves a modified click to the browser", () => {
    assert.equal(shouldOpenRow({ ...plainClick, modifierKey: true }), false);
  });

  it("does not navigate out from under a text selection", () => {
    assert.equal(shouldOpenRow({ ...plainClick, hasTextSelection: true }), false);
  });

  it("refuses if any one reason applies, not only all of them", () => {
    assert.equal(
      shouldOpenRow({ startedInsideControl: true, modifierKey: true, hasTextSelection: true }),
      false,
    );
  });

  /*
   * Described by what a control is rather than by listing the ones in the row today, so
   * something added later is excluded because of what it is.
   */
  it("treats every kind of control as a control", () => {
    for (const tag of ["a", "button", "input", "label", "select", "textarea"]) {
      assert.ok(ROW_INTERACTIVE_SELECTOR.includes(tag), tag);
    }
    assert.ok(ROW_INTERACTIVE_SELECTOR.includes("[role='button']"));
    assert.ok(ROW_INTERACTIVE_SELECTOR.includes("[role='checkbox']"));
  });
});

describe("selecting trades", () => {
  const page = ["t1", "t2", "t3"];

  it("selects one", () => {
    const selected = toggleSelection(new Set(), "t1", true);
    assert.deepEqual([...selected], ["t1"]);
  });

  it("deselects one", () => {
    const selected = toggleSelection(new Set(["t1", "t2"]), "t1", false);
    assert.deepEqual([...selected], ["t2"]);
  });

  it("selects several", () => {
    let selected: ReadonlySet<string> = new Set();
    for (const id of ["t1", "t3"]) selected = toggleSelection(selected, id, true);
    assert.deepEqual(selectionOnPage(page, selected), ["t1", "t3"]);
  });

  it("does not mutate the set it was given", () => {
    const original = new Set(["t1"]);
    toggleSelection(original, "t2", true);
    assert.deepEqual([...original], ["t1"]);
  });

  it("selecting the same trade twice is still one selection", () => {
    let selected: ReadonlySet<string> = new Set();
    selected = toggleSelection(selected, "t1", true);
    selected = toggleSelection(selected, "t1", true);
    assert.equal(selected.size, 1);
  });

  it("selects every trade on the page, and clears them all", () => {
    assert.deepEqual([...selectAllOnPage(page, true)], page);
    assert.deepEqual([...selectAllOnPage(page, false)], []);
  });

  /*
   * The safety property behind bulk deletion: a selection can only ever name trades the
   * trader is looking at. A stale id from a previous page is not actionable.
   */
  it("never reaches a trade that is not on the page", () => {
    const stale = new Set(["t1", "from-another-page"]);
    assert.deepEqual(selectionOnPage(page, stale), ["t1"]);
  });

  it("reports the selection in page order, not tick order", () => {
    const selected = new Set(["t3", "t1"]);
    assert.deepEqual(selectionOnPage(page, selected), ["t1", "t3"]);
  });

  it("counts only what is on the page", () => {
    assert.equal(selectionOnPage(page, new Set(["t1", "ghost"])).length, 1);
  });
});

describe("the header checkbox", () => {
  const page = ["t1", "t2", "t3"];

  it("is empty when nothing is selected", () => {
    assert.equal(headerCheckboxState(page, new Set()), "none");
  });

  it("is partial when some are", () => {
    assert.equal(headerCheckboxState(page, new Set(["t2"])), "some");
  });

  it("is full only when every trade on the page is selected", () => {
    assert.equal(headerCheckboxState(page, new Set(["t1", "t2", "t3"])), "all");
  });

  it("is not full because of a trade from somewhere else", () => {
    assert.equal(headerCheckboxState(page, new Set(["t1", "t2", "elsewhere"])), "some");
  });

  it("is empty on an empty page rather than claiming everything is selected", () => {
    assert.equal(headerCheckboxState([], new Set()), "none");
    assert.equal(headerCheckboxState([], new Set(["ghost"])), "none");
  });
});

describe("what the action bar says", () => {
  it("counts the selection", () => {
    assert.equal(describeSelection(1), "1 selected");
    assert.equal(describeSelection(3), "3 selected");
  });

  it("names the action for one trade and for several", () => {
    assert.equal(deleteActionLabel(1), "Delete");
    assert.equal(deleteActionLabel(3), "Delete selected");
  });
});

describe("what a submitted note becomes", () => {
  it("keeps what was written", () => {
    const result = checkNote("Waited for the retest.");
    assert.ok(result.ok);
    assert.equal(result.note, "Waited for the retest.");
  });

  it("trims, because trailing whitespace is never meant", () => {
    const result = checkNote("  held the runner  ");
    assert.ok(result.ok);
    assert.equal(result.note, "held the runner");
  });

  it("keeps the line breaks inside a note", () => {
    const result = checkNote("first line\nsecond line");
    assert.ok(result.ok);
    assert.equal(result.note, "first line\nsecond line");
  });

  /* Clearing the box is how a trader removes a note, not a mistake to be corrected. */
  it("treats an emptied note as no note", () => {
    for (const value of ["", "   ", "\n\t "]) {
      const result = checkNote(value);
      assert.ok(result.ok);
      assert.equal(result.note, null, JSON.stringify(value));
    }
  });

  it("accepts exactly the limit and refuses one character more", () => {
    const atLimit = checkNote("x".repeat(MAX_NOTE_LENGTH));
    assert.ok(atLimit.ok);

    const over = checkNote("x".repeat(MAX_NOTE_LENGTH + 1));
    assert.equal(over.ok, false);
    assert.ok(!over.ok && over.message.includes(String(MAX_NOTE_LENGTH)));
  });

  it("refuses anything that is not text", () => {
    for (const value of [null, undefined, 42, {}, ["note"]]) {
      assert.equal(checkNote(value).ok, false, String(value));
    }
  });

  it("knows when saving would remove an existing note", () => {
    assert.equal(clearsNote("an existing note", ""), true);
    assert.equal(clearsNote("an existing note", "   "), true);
    assert.equal(clearsNote("an existing note", "replacement"), false);
    // Nothing to clear when there was never a note.
    assert.equal(clearsNote(null, ""), false);
  });
});
