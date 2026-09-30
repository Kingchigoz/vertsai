import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  INITIAL_FOCUS,
  PAYOUT_TRIGGER,
  focusInitial,
  onDialogCancel,
  returnFocusToPayout,
} from "../components/app/finance/focus-return.ts";

/*
 * Keyboard focus at the end of an allocation flow. Cancelling the inline editor, or
 * closing a delete confirmation opened from a dialog that has already gone, used to leave
 * focus on <body>, so the next Tab restarted at the top of the page. These drive the real
 * helpers against a minimal stand-in document and a hand-cranked clock.
 */

type Element = { name: string; focus(): void };

function fakeDocument() {
  const body = { name: "body" };
  const triggers = new Map<string, Element>();
  const doc = {
    body,
    activeElement: body as unknown,
    focused: [] as string[],
    querySelector(selector: string): Element | null {
      const match = new RegExp(`^\\[${PAYOUT_TRIGGER}="(.*)"\\]$`).exec(selector);
      return match ? (triggers.get(match[1].replace(/\\(.)/g, "$1")) ?? null) : null;
    },
    add(payoutId: string, name: string) {
      const element: Element = {
        name,
        focus() {
          doc.activeElement = element;
          doc.focused.push(name);
        },
      };
      triggers.set(payoutId, element);
      return element;
    },
  };
  return doc;
}

function manualClock() {
  const queue: (() => void)[] = [];
  return {
    schedule: (run: () => void) => void queue.push(run),
    tick() {
      const run = queue.shift();
      run?.();
      return Boolean(run);
    },
    drain() {
      let steps = 0;
      while (this.tick()) steps += 1;
      return steps;
    },
  };
}

describe("returning focus when an allocation flow ends", () => {
  it("focuses the payout's own View control once the editor is gone", () => {
    const doc = fakeDocument();
    doc.add("p-apex", "View Apex");
    doc.add("p-other", "View Other");
    const clock = manualClock();

    returnFocusToPayout(doc, "p-apex", { schedule: clock.schedule });
    assert.deepEqual(doc.focused, [], "waits for the update to commit");
    clock.drain();

    assert.deepEqual(doc.focused, ["View Apex"]);
  });

  it("does not take focus from somewhere the user has already moved it", () => {
    const doc = fakeDocument();
    doc.add("p-apex", "View Apex");
    doc.activeElement = { name: "first allocation input" };
    const clock = manualClock();

    returnFocusToPayout(doc, "p-apex", { schedule: clock.schedule });
    clock.drain();

    assert.deepEqual(doc.focused, []);
  });

  it("waits for the control that appears only after the page refreshes, then stops", () => {
    const doc = fakeDocument();
    const clock = manualClock();

    returnFocusToPayout(doc, "p-new", { schedule: clock.schedule, attempts: 5 });
    clock.tick();
    clock.tick();
    doc.add("p-new", "Allocate p-new");
    clock.drain();
    assert.deepEqual(doc.focused, ["Allocate p-new"]);

    const gone = fakeDocument();
    const clock2 = manualClock();
    returnFocusToPayout(gone, "p-missing", { schedule: clock2.schedule, attempts: 3 });
    assert.equal(clock2.drain(), 4, "one first try plus three retries, then gives up");
    assert.deepEqual(gone.focused, []);
  });

  it("matches the payout exactly, even with quotes in its id", () => {
    const doc = fakeDocument();
    doc.add('odd"id', "View odd");
    doc.add("odd", "View near-miss");
    const clock = manualClock();

    returnFocusToPayout(doc, 'odd"id', { schedule: clock.schedule });
    clock.drain();

    assert.deepEqual(doc.focused, ["View odd"]);
  });
});

describe("a destructive confirmation opens on Cancel", () => {
  it("focuses the control marked for initial focus, not the first button", () => {
    const focused: string[] = [];
    const dialog = {
      querySelector(selector: string) {
        return selector === `[${INITIAL_FOCUS}]` ? { focus: () => focused.push("Cancel") } : { focus: () => focused.push("×") };
      },
    };
    assert.equal(focusInitial(dialog), true);
    assert.deepEqual(focused, ["Cancel"]);
  });

  it("leaves the platform's choice alone when a dialog names no initial control", () => {
    assert.equal(focusInitial({ querySelector: () => null }), false);
  });
});

describe("Escape on a Finance dialog", () => {
  it("cancels through the same close as every other way out, exactly once", () => {
    let closes = 0;
    let prevented = false;
    onDialogCancel(() => (closes += 1))({ preventDefault: () => (prevented = true) });
    assert.equal(prevented, true, "the browser does not close the dialog behind React's back");
    assert.equal(closes, 1);
  });
});
