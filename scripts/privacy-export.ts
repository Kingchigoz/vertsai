#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  assertOutsideRepository, buildPrivacyExport, countExportDocuments,
  parsePrivacyExportArgs, parseWorktreeRoots, resolveExportPath,
} from "../lib/privacy/export.ts";

export async function main(args: readonly string[] = process.argv.slice(2)): Promise<void> {
  const { uid, project, out } = parsePrivacyExportArgs(args);
  const repoRoot = realpathSync(resolve(dirname(fileURLToPath(import.meta.url)), ".."));
  const repoRoots = [repoRoot];
  try {
    repoRoots.push(realpathSync(execFileSync("git", ["rev-parse", "--show-toplevel"], { cwd: repoRoot, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim()));
  } catch {
    // The script directory still identifies the repository if git is unavailable.
  }
  let worktreeRoots: string[] = [];
  try {
    worktreeRoots = parseWorktreeRoots(execFileSync("git", ["worktree", "list", "--porcelain"], { cwd: repoRoot, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
  } catch {
    // Ancestor .git checks and known repository roots still apply without git.
  }
  const protectedRoots = [...repoRoots, ...worktreeRoots];
  const now = new Date();
  const target = resolveExportPath({ out, repoRoot, repoRoots, worktreeRoots, home: homedir(), uid, now });
  // Lazy imports make argument/path validation and importing this file offline-safe.
  const { applicationDefault, initializeApp } = await import("firebase-admin/app");
  const { getFirestore } = await import("firebase-admin/firestore");
  const db = getFirestore(initializeApp({ credential: applicationDefault(), projectId: project }));
  const result = await buildPrivacyExport(db, uid, { now });
  assertOutsideRepository(target, protectedRoots);
  mkdirSync(dirname(target), { recursive: true, mode: 0o700 });
  // Recheck after directory creation as well as before any filesystem mutation.
  const verifiedTarget = assertOutsideRepository(target, protectedRoots);
  writeFileSync(verifiedTarget, `${JSON.stringify(result, null, 2)}\n`, { mode: 0o600, flag: "wx" });
  console.log(verifiedTarget);
  console.log(`Manual download checklist: ${result.storage_files_for_manual_download.length} Cloud Storage files (see storage_files_for_manual_download)`);
  console.log(JSON.stringify({ sections: Object.fromEntries(Object.entries(result.sections).map(([section, data]) => [section, countExportDocuments(data)])), internal_notes: { notes: result.internal_notes.notes.length, audit: result.internal_notes.audit.length, issue_admin_fields: Object.keys(result.internal_notes.issue_admin_fields).length }, storage_files_for_manual_download: result.storage_files_for_manual_download.length, stripped: result.stripped.length }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error: unknown) => {
    // SDK messages can contain document contents; print only metadata and fixed validation messages.
    console.error("Privacy export failed. Required: --uid <uid> --project <id> [--confirm-production] [--out <outside-git file-or-directory>]. Output must be outside every git working tree and must not already exist.");
    if (error && typeof error === "object") {
      const { name, code, message } = error as { name?: unknown; code?: unknown; message?: unknown };
      if (typeof name === "string") console.error(`Error name: ${name}`);
      if (typeof code === "string") console.error(`Error code: ${code}`);
      if (typeof message === "string" && [
        "Privacy export output must be outside every git working tree.",
        "Expected --uid <uid> --project <id> [--confirm-production] [--out <file-or-directory>].",
        "Projects other than vertsai-dev require --confirm-production.",
        "Both --uid and --project are required; there is no default project.",
        "A valid single-segment --uid is required.",
        "Cannot resolve output path.",
      ].includes(message)) console.error(message);
    }
    process.exitCode = 1;
  });
}
