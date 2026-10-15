import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";

import * as entries from "../lib/trading/calendar-entries.ts";

type Call = { operation: string; uid: string; id?: string; draft?: Record<string, unknown> };

function harness(authenticated = true) {
  const calls: Call[] = [];
  const revalidated: string[] = [];
  class MalformedCalendarEntryError extends Error {}
  const safeId = (value: unknown): value is string =>
    typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/u.test(value);

  const calendar = {
    MalformedCalendarEntryError,
    isCalendarEntryId: safeId,
    createEvent: async (uid: string, draft: Record<string, unknown>) => {
      calls.push({ operation: "create-event", uid, draft });
      return "event-1";
    },
    createNote: async (uid: string, draft: Record<string, unknown>) => {
      calls.push({ operation: "create-note", uid, draft });
      return "note-1";
    },
    updateEvent: async (uid: string, id: string, draft: Record<string, unknown>) => {
      calls.push({ operation: "update-event", uid, id, draft });
      return true;
    },
    updateNote: async (uid: string, id: string, draft: Record<string, unknown>) => {
      calls.push({ operation: "update-note", uid, id, draft });
      return true;
    },
    deleteEvent: async (uid: string, id: string) => {
      calls.push({ operation: "delete-event", uid, id });
    },
    deleteNote: async (uid: string, id: string) => {
      calls.push({ operation: "delete-note", uid, id });
    },
  };

  const modules: Record<string, unknown> = {
    "next/cache": { revalidatePath: (path: string) => revalidated.push(path) },
    "@/lib/billing/access": { paidAccessRefusal: async () => null },
    "@/lib/auth/session": {
      getSessionUser: async () => (authenticated ? { uid: "owner" } : null),
    },
    "@/lib/firestore/accounts": {
      listAccounts: async (uid: string) => (uid === "owner" ? [{ id: "account-1" }] : []),
    },
    "@/lib/firestore/calendar": calendar,
    "@/lib/trading/calendar-entries": entries,
  };

  const exports = {};
  const source = readFileSync(new URL("../app/app/calendar/actions.ts", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  runInNewContext(outputText, {
    exports,
    FormData,
    console: { error: () => {} },
    require: (name: string) => {
      if (name in modules) return modules[name];
      throw new Error(`Unexpected module: ${name}`);
    },
  });

  return {
    actions: exports as typeof import("../app/app/calendar/actions.ts"),
    calls,
    revalidated,
  };
}

function eventForm(): FormData {
  const form = new FormData();
  form.set("accountId", "account-1");
  form.set("date", "2026-03-04");
  form.set("title", "Desk review");
  form.set("category", "personal");
  form.set("importance", "medium");
  return form;
}

function noteForm(): FormData {
  const form = new FormData();
  form.set("date", "2026-03-04");
  form.set("body", "Waited for confirmation.");
  form.set("accountId", "account-1");
  return form;
}

describe("Calendar Server Action ownership", () => {
  it("derives the uid for every mutation and ignores a submitted uid", async () => {
    const h = harness();

    const addEvent = eventForm();
    addEvent.set("uid", "other");
    await h.actions.addEventAction({}, addEvent);

    const addNote = noteForm();
    addNote.set("uid", "other");
    await h.actions.addNoteAction({}, addNote);

    const editEvent = eventForm();
    editEvent.set("eventId", "event-1");
    editEvent.set("uid", "other");
    await h.actions.editEventAction({}, editEvent);

    const editNote = noteForm();
    editNote.set("noteId", "note-1");
    editNote.set("uid", "other");
    await h.actions.editNoteAction({}, editNote);

    const deleteEvent = new FormData();
    deleteEvent.set("eventId", "event-1");
    deleteEvent.set("uid", "other");
    await h.actions.deleteEventAction(deleteEvent);

    const deleteNote = new FormData();
    deleteNote.set("noteId", "note-1");
    deleteNote.set("uid", "other");
    await h.actions.deleteNoteAction(deleteNote);

    assert.deepEqual(
      h.calls.map((call) => call.operation),
      ["create-event", "create-note", "update-event", "update-note", "delete-event", "delete-note"],
    );
    assert.equal(h.calls.every((call) => call.uid === "owner"), true);
    assert.equal(h.revalidated.every((path) => path === "/app/calendar"), true);
  });

  it("performs no mutation without a verified session", async () => {
    const h = harness(false);

    assert.match((await h.actions.addEventAction({}, eventForm())).error ?? "", /Sign in/u);
    assert.match((await h.actions.addNoteAction({}, noteForm())).error ?? "", /Sign in/u);

    const deletion = new FormData();
    deletion.set("eventId", "event-1");
    await h.actions.deleteEventAction(deletion);

    assert.deepEqual(h.calls, []);
    assert.deepEqual(h.revalidated, []);
  });

  it("rejects unsafe mutation ids before a repository path is built", async () => {
    const h = harness();
    const form = eventForm();
    form.set("eventId", "../other/event");

    assert.match((await h.actions.editEventAction({}, form)).error ?? "", /could not be found/u);
    await h.actions.deleteEventAction(form);
    assert.deepEqual(h.calls, []);
  });
});

/*
 * ─── Which account a mutation lands on ─────────────────────────────────────────────
 *
 * The page's selected account arrives as a hidden field, because a Server Action cannot
 * see the URL the form was rendered from. A hidden field is a claim, so these assert the
 * two things that make the claim safe: it is checked against the accounts this uid owns,
 * and it is not read at all when editing.
 */
describe("Calendar Server Actions and the selected account", () => {
  it("files a new event and note against the account the calendar is showing", async () => {
    const h = harness();

    await h.actions.addEventAction({}, eventForm());
    await h.actions.addNoteAction({}, noteForm());

    assert.equal(h.calls[0].draft?.accountId, "account-1");
    assert.equal(h.calls[1].draft?.accountId, "account-1");
  });

  it("refuses an account the trader does not own, however the form was posted", async () => {
    const h = harness();

    const forgedEvent = eventForm();
    forgedEvent.set("accountId", "someone-elses-account");
    const event = await h.actions.addEventAction({}, forgedEvent);

    const forgedNote = noteForm();
    forgedNote.set("accountId", "someone-elses-account");
    const note = await h.actions.addNoteAction({}, forgedNote);

    assert.match(event.error ?? "", /one of your accounts/u);
    assert.match(note.error ?? "", /one of your accounts/u);
    assert.deepEqual(h.calls, [], "nothing reached storage");
  });

  it("refuses a new entry that names no account at all", async () => {
    const h = harness();

    const event = eventForm();
    event.delete("accountId");
    const note = noteForm();
    note.delete("accountId");

    assert.match((await h.actions.addEventAction({}, event)).error ?? "", /account/u);
    assert.match((await h.actions.addNoteAction({}, note)).error ?? "", /account/u);
    assert.deepEqual(h.calls, []);
  });

  /*
   * The edit actions never read accountId, so a submitted one — which the form does not
   * render, and which therefore only arrives on a forged post — reaches nothing. The
   * repository keeps the stored value; here the assertion is that nothing was even sent.
   */
  it("sends no account when editing, so an edit cannot move a record", async () => {
    const h = harness();

    const editEvent = eventForm();
    editEvent.set("eventId", "event-1");
    editEvent.set("accountId", "another-account");
    await h.actions.editEventAction({}, editEvent);

    const editNote = noteForm();
    editNote.set("noteId", "note-1");
    editNote.set("accountId", "another-account");
    await h.actions.editNoteAction({}, editNote);

    assert.equal("accountId" in (h.calls[0].draft ?? {}), false);
    assert.equal("accountId" in (h.calls[1].draft ?? {}), false);
  });
});

/*
 * ─── A note written from an event's panel ──────────────────────────────────────────
 *
 * The panel supplies the account and the event as hidden fields; the trader is never asked
 * to pick either again. Both are claims, and both are proved in the repository — what this
 * asserts is that the action passes them through intact and refuses a malformed one rather
 * than storing it.
 */
describe("adding a note from Event Details", () => {
  function eventNoteForm(): FormData {
    const form = new FormData();
    form.set("accountId", "account-1");
    form.set("eventId", "event-1");
    form.set("date", "2026-03-04");
    form.set("body", "Stood aside for the release.");
    return form;
  }

  it("carries the event and the account the panel was opened on", async () => {
    const h = harness();
    await h.actions.addNoteAction({}, eventNoteForm());

    assert.equal(h.calls[0].operation, "create-note");
    assert.equal(h.calls[0].draft?.eventId, "event-1");
    assert.equal(h.calls[0].draft?.accountId, "account-1");
  });

  it("stores no event link when the note was not written from an event", async () => {
    const h = harness();
    const form = eventNoteForm();
    form.delete("eventId");
    await h.actions.addNoteAction({}, form);

    assert.equal(h.calls[0].draft?.eventId, null);
  });

  it("drops an unsafe event id rather than passing it to a repository path", async () => {
    const h = harness();
    const form = eventNoteForm();
    form.set("eventId", "../../other/event-9");
    await h.actions.addNoteAction({}, form);

    assert.equal(h.calls[0].draft?.eventId, null);
  });
});
