import assert from "node:assert/strict";
import * as crypto from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";

import * as registry from "../lib/trading/import/registry.ts";
import * as reconstruction from "../lib/trading/import/reconstruct.ts";
import * as preview from "../lib/trading/import/preview.ts";
import * as tradeRequest from "../lib/trading/trade-request.ts";

/**
 * The import Server Action, run end to end with the real importer inside it.
 *
 * ─── Why the action and not only the adapter ───────────────────────────────────────
 *
 * The adapter refusing a file is necessary and not sufficient. What protects a trader's
 * figures is that the file never reaches reconstruction or a write, and that the reason
 * it did not is what they are actually shown — neither of which the adapter can promise
 * on the action's behalf. So this runs the action the screen posts to, with the real
 * registry, adapter, reconstruction and preview, and stubs only what touches the outside
 * world: the session, the account read, the preference store and the write itself.
 *
 * The same harness shape as the Calendar actions test: the module is transpiled and run
 * in its own context, and anything it asks for that is not listed below is an error.
 */

const ACCOUNT = {
  id: "account-1",
  name: "Prop 50K",
  markets: ["stocks"],
  currency: "USD",
};

function harness() {
  const calls = { reconstruct: 0, commit: 0, knownFingerprints: 0 };

  const modules: Record<string, unknown> = {
    "node:crypto": crypto,
    "next/cache": { revalidatePath: () => {} },
    "next/navigation": {
      redirect: () => {
        throw new Error("redirected");
      },
    },
    "@/lib/auth/session": { getSessionUser: async () => ({ uid: "owner" }) },
    "@/lib/firestore/accounts": {
      getAccount: async (uid: string, id: string) =>
        uid === "owner" && id === ACCOUNT.id ? ACCOUNT : null,
    },
    "@/lib/firestore/imports": {
      knownFingerprints: async () => {
        calls.knownFingerprints += 1;
        return new Map();
      },
      commitImport: async (_uid: string, request: { trades: unknown[] }) => {
        calls.commit += 1;
        return { created: request.trades, alreadyPresent: [], importId: "import-1" };
      },
    },
    "@/lib/firestore/preferences": {
      getImportTimezone: async () => "America/Edmonton",
      setImportTimezone: async () => {},
    },
    "@/lib/trading/import/registry": registry,
    "@/lib/trading/import/reconstruct": {
      ...reconstruction,
      reconstruct: (...args: Parameters<typeof reconstruction.reconstruct>) => {
        calls.reconstruct += 1;
        return reconstruction.reconstruct(...args);
      },
    },
    "@/lib/trading/import/preview": preview,
    "@/lib/trading/trade-request": tradeRequest,
  };

  const exports = {};
  const source = readFileSync(new URL("../app/app/trades/import/actions.ts", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  runInNewContext(outputText, {
    exports,
    FormData,
    File,
    console: { error: () => {} },
    require: (name: string) => {
      if (name in modules) return modules[name];
      throw new Error(`Unexpected module: ${name}`);
    },
  });

  return { actions: exports as typeof import("../app/app/trades/import/actions.ts"), calls };
}

function form(intent: "preview" | "commit", text: string): FormData {
  const data = new FormData();
  data.set("intent", intent);
  data.set("accountId", ACCOUNT.id);
  data.set("timezone", "America/Edmonton");
  data.set("file", new File([text], "Filled orders.csv", { type: "text/csv" }));
  return data;
}

/*
 * Synthetic, in the desktop export's verified shape: a byte-order mark, its column order,
 * a thousands separator, a twelve-hour clock — and no Execution fee column.
 */
const DESKTOP_WITHOUT_FEES =
  [
    "﻿Date/Time;Symbol;Side;Quantity;Net P/L;Price;",
    "2026-09-18 9:31:00 AM;AAA;Buy;1,100;120.00 USD;4.00;",
    "2026-09-18 9:30:00 AM;AAA;Sell;1,100;-5.50 USD;4.11;",
  ].join("\r\n") + "\r\n\r\n";

/* The same two fills as the web export writes them, fees and all. */
const WEB_WITH_FEES =
  [
    "Date/Time;Symbol;Side;Quantity;Price;Execution fee;Net P/L;",
    "18.09.2026  09:31:00;AAA;Buy;1100;4.00;-5.50 USD;115.50 USD;",
    "18.09.2026  09:30:00;AAA;Sell;1100;4.11;-5.50 USD;-5.50 USD;",
  ].join("\r\n") + "\r\n";

const MISSING_FEES =
  "This Trade The Pool export has no Execution fee column, so it doesn't say what each fill cost. " +
  "Vertsai won't import trades with unknown fees as if they were free. " +
  "Export your Filled orders from Trade The Pool's web platform instead — that export includes fees.";

describe("importing a Trade The Pool export that carries no fees", () => {
  it("stops at the preview with the real reason, before anything is reconstructed", async () => {
    const h = harness();
    const state = await h.actions.importAction(preview.EMPTY_IMPORT_STATE, form("preview", DESKTOP_WITHOUT_FEES));

    assert.equal(state.stage, "start", "no preview was produced");
    assert.equal(state.preview, null);
    assert.equal(state.message, MISSING_FEES, "not 'format not recognised'");
    assert.equal(h.calls.reconstruct, 0, "never reconstructed");
    assert.equal(h.calls.knownFingerprints, 0, "never compared with the account");
    assert.equal(h.calls.commit, 0);
  });

  /* The commit step rebuilds its own preview, so a forged commit cannot skip the check. */
  it("stops a commit the same way, and writes nothing", async () => {
    const h = harness();
    const state = await h.actions.importAction(preview.EMPTY_IMPORT_STATE, form("commit", DESKTOP_WITHOUT_FEES));

    assert.equal(state.stage, "start");
    assert.equal(state.message, MISSING_FEES);
    assert.equal(h.calls.reconstruct, 0);
    assert.equal(h.calls.commit, 0, "nothing was written");
  });

  /*
   * The control: the same harness does reach reconstruction and the write for a file that
   * carries its fees — so the refusals above are the action refusing, not a harness that
   * never could have got there.
   */
  it("still previews and commits the same fills when the export carries its fees", async () => {
    const previewing = harness();
    const shown = await previewing.actions.importAction(preview.EMPTY_IMPORT_STATE, form("preview", WEB_WITH_FEES));
    assert.equal(shown.stage, "preview");
    assert.equal(shown.message, null);
    assert.equal(previewing.calls.reconstruct, 1);
    assert.equal(shown.preview?.counts.importable, 1);
    assert.equal(shown.preview?.parserVersion, 2);

    const committing = harness();
    const done = await committing.actions.importAction(preview.EMPTY_IMPORT_STATE, form("commit", WEB_WITH_FEES));
    assert.equal(done.stage, "done");
    assert.equal(done.created, 1);
    assert.equal(committing.calls.commit, 1);
  });
});
