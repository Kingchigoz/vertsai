import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import {
  checkScreenshotFile,
  createFormIntent,
  finishNewSetup,
  uploadSetupScreenshot,
  type ScreenshotUploadSteps,
} from "../lib/trading/playbook.ts";

type FakeFile = { name: string; type: string; size: number };
const png: FakeFile = { name: "setup.png", type: "image/png", size: 1200 };

/** A deferred promise, so a test decides exactly when each step finishes. */
function later<T = void>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Steps that record every call, in order, and succeed unless told otherwise. */
function recordingSteps(overrides: Partial<ScreenshotUploadSteps<FakeFile>> = {}) {
  const calls: string[] = [];
  let next = 0;
  const steps: ScreenshotUploadSteps<FakeFile> = {
    reserve: async (setupId) => {
      calls.push(`reserve:${setupId}`);
      next += 1;
      return { ok: true, screenshotId: `shot-${next}`, uploadUrl: "https://upload.example/signed", headers: { "Content-Type": "image/png" } };
    },
    put: async () => {
      calls.push("put");
    },
    finalize: async (setupId, id) => {
      calls.push(`finalize:${setupId}:${id}`);
      return { ok: true };
    },
    abandon: async (setupId, id) => {
      calls.push(`abandon:${setupId}:${id}`);
    },
    ...overrides,
  };
  return { steps, calls };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

/*
 * A setup's screenshot is reserved, sent, then confirmed, and is only shown once
 * confirmed. The create form and the edit gallery share this one sequence.
 */
describe("uploading a setup screenshot", () => {
  it("reserves, sends, then confirms, in that order", async () => {
    const { steps, calls } = recordingSteps();
    const result = await uploadSetupScreenshot("s1", png, steps);
    assert.deepEqual(result, { ok: true, screenshotId: "shot-1" });
    assert.deepEqual(calls, ["reserve:s1", "put", "finalize:s1:shot-1"]);
  });

  it("releases the reservation and never confirms when the bytes do not reach storage", async () => {
    const { steps, calls } = recordingSteps({
      put: async () => {
        throw new Error("Network error during upload");
      },
    });
    const result = await uploadSetupScreenshot("s1", png, steps);
    assert.equal(result.ok, false);
    assert.equal(!result.ok && result.stage, "upload");
    assert.deepEqual(calls, ["reserve:s1", "abandon:s1:shot-1"]);
  });

  it("reports a refused reservation without sending anything", async () => {
    const { steps, calls } = recordingSteps({
      reserve: async () => ({ ok: false, message: "That setup no longer exists." }),
    });
    const result = await uploadSetupScreenshot("s1", png, steps);
    assert.deepEqual(result, { ok: false, stage: "reserve", screenshotId: null, message: "That setup no longer exists." });
    assert.deepEqual(calls, []);
  });

  it("does not call a refused confirmation a success", async () => {
    const { steps } = recordingSteps({ finalize: async () => ({ ok: false, message: "That file is not a PNG, JPEG or WEBP image." }) });
    const result = await uploadSetupScreenshot("s1", png, steps);
    assert.equal(result.ok, false);
    assert.equal(!result.ok && result.stage, "confirm");
  });

  it("checks type and size before anything is reserved", () => {
    assert.deepEqual(checkScreenshotFile({ type: "image/png", size: 10 }), { ok: true });
    assert.equal(checkScreenshotFile({ type: "image/gif", size: 10 }).ok, false);
    assert.equal(checkScreenshotFile({ type: "image/jpeg", size: 16 * 1024 * 1024 }).ok, false);
  });
});

describe("creating a setup with a screenshot", () => {
  it("opens a setup with no screenshot straight away, without touching storage", async () => {
    const { steps, calls } = recordingSteps();
    const opened: string[] = [];
    await finishNewSetup("s1", null, steps, { uploading: () => calls.push("uploading"), open: (id) => opened.push(id) });
    assert.deepEqual(opened, ["s1"]);
    assert.deepEqual(calls, []);
  });

  it("does not open the setup until its screenshot is stored and confirmed", async () => {
    const sent = later();
    const confirmed = later<{ ok: true }>();
    const { steps, calls } = recordingSteps({
      put: async () => {
        calls.push("put");
        await sent.promise;
      },
      finalize: async () => {
        calls.push("finalize");
        return confirmed.promise;
      },
    });
    const opened: string[] = [];
    const done = finishNewSetup("s1", png, steps, { uploading: () => calls.push("uploading"), open: (id) => opened.push(id) });

    await flush();
    assert.deepEqual(calls, ["uploading", "reserve:s1", "put"]);
    assert.deepEqual(opened, [], "still sending");

    sent.resolve();
    await flush();
    assert.deepEqual(opened, [], "sent but not yet confirmed");

    confirmed.resolve({ ok: true });
    await done;
    assert.deepEqual(opened, ["s1"]);
  });

  it("never opens the setup when the screenshot fails, and retries against the same setup", async () => {
    let attempts = 0;
    const { steps, calls } = recordingSteps({
      put: async () => {
        attempts += 1;
        calls.push("put");
        if (attempts === 1) throw new Error("Network error during upload");
      },
    });
    const opened: string[] = [];
    const on = { uploading: () => {}, open: (id: string) => opened.push(id) };

    const first = await finishNewSetup("saved-1", png, steps, on);
    assert.equal(first.ok, false);
    assert.deepEqual(opened, []);

    // The form now retries rather than creating: the saved id is reused.
    assert.equal(createFormIntent("saved-1"), "retry-screenshot");
    const second = await finishNewSetup("saved-1", png, steps, on);
    assert.equal(second.ok, true);
    assert.deepEqual(opened, ["saved-1"]);
    assert.deepEqual(
      calls.filter((call) => call.startsWith("reserve")),
      ["reserve:saved-1", "reserve:saved-1"],
      "both attempts target the one saved setup",
    );
  });

  it("creates only while no setup has been saved", () => {
    assert.equal(createFormIntent(null), "create");
    assert.equal(createFormIntent("abc"), "retry-screenshot");
  });
});

/*
 * The gallery is on the Edit page. A Server Action's revalidation refreshes the page the
 * trader is on only if that path is revalidated, so every screenshot change must name it.
 */
describe("where a stored screenshot appears", () => {
  const actions = readFileSync(new URL("../app/app/playbook/actions.ts", import.meta.url), "utf8");

  it("refreshes the setup, its edit form and the library after every screenshot change", () => {
    const helper = actions.slice(actions.indexOf("function revalidateScreenshots"), actions.indexOf("export async function reserveExampleAction"));
    assert.match(helper, /revalidatePath\(`\/app\/playbook\/\$\{setupId\}`\)/);
    assert.match(helper, /revalidatePath\(`\/app\/playbook\/\$\{setupId\}\/edit`\)/);
    assert.match(helper, /revalidatePath\("\/app\/playbook"\)/);
    for (const name of ["finalizeExampleAction", "updateExampleAction", "deleteExampleAction"]) {
      const start = actions.indexOf(`export async function ${name}`);
      const body = actions.slice(start, actions.indexOf("\n}\n", start));
      assert.match(body, /revalidateScreenshots\(setupId\)/, name);
    }
  });
});
