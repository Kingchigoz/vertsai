"use server";

import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { getSessionUser } from "@/lib/auth/session";
import { getAccount } from "@/lib/firestore/accounts";
import { commitImport, knownFingerprints } from "@/lib/firestore/imports";
import { getImportTimezone, setImportTimezone } from "@/lib/firestore/preferences";
import { detectSource } from "@/lib/trading/import/registry";
import { reconstruct } from "@/lib/trading/import/reconstruct";
import {
  EMPTY_IMPORT_STATE,
  buildPreview,
  isImportable,
  type ImportState,
} from "@/lib/trading/import/preview";
import { tradeIdForImportedTrade } from "@/lib/trading/trade-request";
import type { SourceFile } from "@/lib/trading/import/source";
import type { Instrument } from "@/lib/trading/instruments";

/**
 * Reading a file, and then writing what the trader confirmed.
 *
 * ─── Nothing survives between the two ──────────────────────────────────────────────
 *
 * The preview persists nothing at all — no upload, no draft, no session document. The
 * confirm step is handed the same file again and reads it from scratch, so every figure
 * that reaches Firestore was derived on the server from the source, not posted back by
 * a browser. What the client contributes to the second pass is a list of trades to leave
 * out, which is the only thing a trader actually decided.
 *
 * That also answers the storage question: an import needs no bucket, because the file is
 * never stored. Its SHA-256 goes on the import record, which is enough to say which file
 * a set of trades came from without keeping a copy of the trader's positions anywhere
 * new.
 *
 * ─── Everything this file exports is an endpoint ───────────────────────────────────
 *
 * A "use server" module turns each of its exports into something a browser can call, so
 * it may export async functions and nothing else — a plain object among them is a build
 * error, not a style preference. The state shape and its empty value therefore live in
 * lib/trading/import/preview.ts with the rest of the import's pure types, which is where
 * every other form state in this product already keeps them.
 */
const MAX_FILE_BYTES = 2 * 1024 * 1024;

async function requireUid(): Promise<string> {
  const user = await getSessionUser();
  if (!user) redirect("/login?next=%2Fapp%2Ftrades%2Fimport");
  return user.uid;
}

function fail(message: string, keep: Partial<ImportState> = {}): ImportState {
  return { ...EMPTY_IMPORT_STATE, ...keep, message };
}

async function readUpload(formData: FormData): Promise<SourceFile | string> {
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return "Choose a file to import.";
  if (file.size > MAX_FILE_BYTES) return "That file is larger than Vertsai can read in one go.";

  const text = await file.text();
  return {
    name: file.name,
    text,
    bytes: file.size,
    sha256: createHash("sha256").update(text).digest("hex"),
  };
}

/** Stocks, settled in the account's own currency. The only instrument Phase A reads. */
function instrumentFor(currency: string): Instrument {
  return { market: "stocks", settlementCurrency: currency } as Instrument;
}

export async function previewImportAction(
  _previous: ImportState,
  formData: FormData,
): Promise<ImportState> {
  const uid = await requireUid();

  const accountId = String(formData.get("accountId") ?? "");
  if (accountId === "") return fail("Choose which account these trades belong to.");

  const account = await getAccount(uid, accountId);
  if (!account) return fail("That account no longer exists.", { accountId });

  const source = await readUpload(formData);
  if (typeof source === "string") return fail(source, { accountId });

  const detected = detectSource(source);
  if (!detected) {
    return fail(
      "Vertsai does not recognise that file's format yet. Trade The Pool's Filled orders export is the one it can read today.",
      { accountId },
    );
  }

  const { adapter } = detected;

  /*
   * Never guessed. A stored answer is reused, the form's answer is used when it has
   * one, and with neither the import stops and asks rather than picking a clock.
   */
  const submitted = String(formData.get("timezone") ?? "").trim();
  const timezone = submitted !== "" ? submitted : await getImportTimezone(uid, adapter.provider);
  if (!timezone) {
    return fail(
      `Vertsai needs to know which clock ${adapter.label} writes its times in before it can read this file.`,
      { accountId },
    );
  }
  if (!isKnownTimezone(timezone)) {
    return fail(`"${timezone}" is not a timezone Vertsai recognises.`, { accountId });
  }

  if (!account.markets.includes(adapter.market)) {
    return fail(
      `${account.name} does not have ${adapter.market} enabled. Add it to the account before importing.`,
      { accountId },
    );
  }

  const parsed = adapter.parse(source, { timezone, currency: account.currency });
  if (!parsed.ok) {
    const message =
      parsed.reason === "unreadable"
        ? parsed.message
        : `None of the ${parsed.errors.length} rows in that file could be read.`;
    return fail(message, { accountId });
  }

  const { trades, failures } = reconstruct(
    parsed.executions,
    account.id,
    adapter.market,
    adapter.capabilities,
  );

  const preview = buildPreview(trades, {
    account,
    provider: adapter.provider,
    providerLabel: adapter.label,
    parserVersion: adapter.parserVersion,
    timezone,
    file: { name: source.name, bytes: source.bytes, sha256: source.sha256 },
    instrument: instrumentFor(account.currency),
    /* Straight from the adapter's declaration. The action decides nothing about money. */
    precision: {
      pricesAreExact: adapter.capabilities.pricesAreExact,
      priceScale: adapter.capabilities.priceScale ?? 0,
    },
    known: await knownRange(uid, account.id, trades),
    warnings: parsed.warnings,
    rowErrors: [
      ...parsed.errors,
      ...failures.flatMap((failure) =>
        failure.issues.map((issue) => ({
          line: 0,
          field: issue.field,
          message: `${failure.symbol}: ${issue.message}`,
          raw: {},
        })),
      ),
    ],
    fills: parsed.executions.length,
  });

  return { stage: "preview", message: null, preview, timezone, accountId };
}

/**
 * The one endpoint the screen posts to.
 *
 * ─── Why there is only one ─────────────────────────────────────────────────────────
 *
 * There were two, each with its own state, and a selector in the component decided which
 * to render. Once a preview existed it always won — so every way the import could fail
 * returned a message into a state nothing was reading, and clicking Import did visibly
 * nothing at all. A screen with two sources of truth for "what just happened" will
 * eventually show the wrong one; the fix is not a better selector, it is one state.
 *
 * Which step to run is a field on the form, so both buttons submit the same form and the
 * result of whichever ran is the only state there is.
 */
export async function importAction(
  previous: ImportState,
  formData: FormData,
): Promise<ImportState> {
  return formData.get("intent") === "commit"
    ? commitImportAction(previous, formData)
    : previewImportAction(previous, formData);
}

export async function commitImportAction(
  _previous: ImportState,
  formData: FormData,
): Promise<ImportState> {
  const uid = await requireUid();

  /*
   * The whole preview is produced again from the file rather than trusted from the
   * browser. Only the exclusions are the trader's to send.
   */
  const rebuilt = await previewImportAction(EMPTY_IMPORT_STATE, formData);
  if (rebuilt.stage !== "preview" || !rebuilt.preview) return rebuilt;

  const preview = rebuilt.preview;
  const excluded = new Set(formData.getAll("exclude").map(String));

  const chosen = preview.trades.filter(
    (trade) => isImportable(trade) && !excluded.has(trade.key),
  );

  /*
   * Nothing to do is a result, not a non-event. Said in the terms that made it true, so a
   * trader who imported the same file twice is told that rather than left wondering
   * whether the button worked.
   */
  if (chosen.length === 0) {
    const { importable, alreadyImported, overlapping, total } = preview.counts;
    const why =
      total === 0
        ? "There were no trades in that file to import."
        : importable === 0 && alreadyImported > 0 && alreadyImported === total
          ? `Every trade in that file is already in ${preview.accountName}. Nothing was imported, and nothing was duplicated.`
          : importable === 0 && overlapping > 0
            ? "The only trades left continue positions already in Vertsai, so importing them would duplicate fills. Nothing was imported."
            : importable === 0
              ? "None of the trades in that file could be imported. Nothing was changed."
              : "Every trade was excluded, so nothing was imported.";
    return { ...rebuilt, message: why };
  }

  /*
   * Anything thrown below reaches the trader as words. A failure that only exists in a
   * server log is, from where they are sitting, the button not working.
   */
  let outcome;
  try {
    outcome = await commitImport(uid, {
    trades: chosen.map((trade) => ({
      input: trade.input,
      tradeId: tradeIdForImportedTrade(trade.input.executions.map((e) => e.fingerprint ?? "")),
    })),
    record: {
      accountId: preview.accountId,
      provider: preview.provider,
      parserVersion: preview.parserVersion,
      timezone: preview.timezone,
      file: preview.file,
      startedAt: new Date().toISOString(),
      rows: preview.fills + preview.rowErrors.length,
      fills: preview.fills,
      tradesProposed: preview.counts.total,
      alreadyImported: preview.counts.alreadyImported,
      overlapping: preview.counts.overlapping,
      excluded: preview.counts.importable - chosen.length,
      refused: preview.counts.refused,
      warnings: preview.warnings.map(({ line, code, message }) => ({ line, code, message })),
      rowErrors: preview.rowErrors,
    },
    });
  } catch (error) {
    console.error("[import] commit failed", error);
    return {
      ...rebuilt,
      message:
        `Vertsai could not finish the import: ${error instanceof Error ? error.message : String(error)}. ` +
        `Any trades it had already written are there and will not be written twice if you try again.`,
    };
  }

  /* Confirmed by using it. Remembered so the next import does not ask again. */
  await setImportTimezone(uid, preview.provider, preview.timezone);

  revalidatePath("/app/trades");
  revalidatePath(`/app/accounts/${preview.accountId}`);

  return {
    stage: "done",
    message: null,
    preview,
    timezone: preview.timezone,
    accountId: preview.accountId,
    created: outcome.created.length,
    /* Already there, so nothing was written for them. Worth saying rather than hiding. */
    skipped: outcome.alreadyPresent.length,
    importId: outcome.importId,
  };
}

/** Cheap validity check; Intl is the authority on what a zone name is. */
function isKnownTimezone(value: string): boolean {
  try {
    new Intl.DateTimeFormat("en-GB", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

async function knownRange(
  uid: string,
  accountId: string,
  trades: readonly { executions: { at: string }[] }[],
): Promise<Map<string, string>> {
  const days = trades
    .flatMap((trade) => trade.executions.map((execution) => execution.at.slice(0, 10)))
    .sort();
  if (days.length === 0) return new Map();
  return knownFingerprints(uid, accountId, days[0]!, days[days.length - 1]!);
}
