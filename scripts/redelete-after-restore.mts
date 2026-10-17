#!/usr/bin/env node
/**
 * CR-010: after ANY restore of the main Firestore database, run this before reopening traffic.
 * It reads every tombstone and hold copy in the deletion-log database and deletes that data again
 * (lib/deletion/redelete), using the same account-deletion steps as the live path. Precedence:
 * the record's own tombstone, then an active hold copy, then a lifted hold copy, then the
 * restored record's own hold fields.
 *
 * Every run against production is King's call through Nora, dry runs included.
 *
 * Usage (from the repository root, with the server's Admin credentials in the environment and
 * FIREBASE_PROJECT_ID equal to --project):
 *   node --conditions=react-server --experimental-transform-types scripts/redelete-after-restore.mts --project PROJECT_ID --dry-run
 *   node --conditions=react-server --experimental-transform-types scripts/redelete-after-restore.mts --project PROJECT_ID --delete
 * (--conditions=react-server lets the app's server-only modules load outside Next.)
 *
 * There is no default project: without --project it refuses. It prints counts only, never an id,
 * uid, email or any content.
 */

import * as nodeModule from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

/** Resolves the app's "@/..." and extension-less imports the way Next does, so the live code is reused as is. */
export function registerScriptResolution(): void {
  type Resolved = { url: string };
  type Next = (specifier: string, context: unknown) => Resolved;
  /* node:module registerHooks (Node 22.15+); not yet in this repo's @types/node. */
  const { registerHooks } = nodeModule as unknown as { registerHooks: (hooks: { resolve: (specifier: string, context: unknown, next: Next) => Resolved }) => void };
  const root = fileURLToPath(new URL("../", import.meta.url));
  registerHooks({
    resolve(specifier, context, nextResolve) {
      const base = specifier.startsWith("@/") ? pathToFileURL(root + specifier.slice(2)).href : specifier;
      if (!base.startsWith("file:") && !base.startsWith(".")) return nextResolve(specifier, context);
      for (const suffix of ["", ".ts", ".tsx", "/index.ts"]) {
        try {
          return nextResolve(base + suffix, context);
        } catch {
          /* next candidate */
        }
      }
      return nextResolve(specifier, context);
    },
  });
}

export interface RedeleteArgs {
  projectId: string;
  dryRun: boolean;
}

export function parseRedeleteArgs(argv: readonly string[], env: Record<string, string | undefined> = process.env): RedeleteArgs {
  if (argv.length !== 3 || argv[0] !== "--project" || !argv[1] || argv[1].startsWith("--") || !["--dry-run", "--delete"].includes(argv[2]!)) {
    throw new Error("Expected --project PROJECT_ID followed by --dry-run or --delete");
  }
  if (env.FIREBASE_PROJECT_ID !== argv[1]) {
    throw new Error("FIREBASE_PROJECT_ID must equal --project; refusing to run against another project");
  }
  return { projectId: argv[1], dryRun: argv[2] === "--dry-run" };
}

/** The one line the script prints: counts only. */
export function formatSummary(projectId: string, summary: object): string {
  return JSON.stringify({ projectId, ...summary });
}

async function main(): Promise<void> {
  let args: RedeleteArgs;
  try {
    args = parseRedeleteArgs(process.argv.slice(2));
  } catch (error) {
    console.error((error as Error).message);
    process.exitCode = 2;
    return;
  }
  registerScriptResolution();
  const { redeleteAfterRestore } = await import("../lib/deletion/redelete.ts");
  const { accountDeletionSteps } = await import("../lib/deletion/server.ts");
  const { firestoreTombstoneLog } = await import("../lib/deletion/tombstone-log.ts");
  const { supportContext } = await import("../lib/support/firestore-store.ts");
  const log = firestoreTombstoneLog();
  const summary = await redeleteAfterRestore(
    { log, support: supportContext(), steps: accountDeletionSteps(log) },
    { dryRun: args.dryRun },
  );
  console.log(formatSummary(args.projectId, summary));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
