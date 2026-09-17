import { tradeThePool } from "./adapters/trade-the-pool.ts";
import type { Detection, ImportAdapter, SourceFile } from "./source.ts";

/**
 * Every source Vertsai can read.
 *
 * Adding one is a file and a line here. Nothing downstream — reconstruction, preview,
 * duplicate detection, persistence, the Trade domain — changes, because none of it has
 * ever known which adapter produced the fills it is working on.
 *
 * This is also where an AI-assisted mapping would arrive: a mapped-columns adapter is
 * an adapter like any other, and the arithmetic stays where it already is.
 */
export const IMPORT_ADAPTERS: readonly ImportAdapter[] = [tradeThePool];

export function adapterFor(provider: string): ImportAdapter | null {
  return IMPORT_ADAPTERS.find((adapter) => adapter.provider === provider) ?? null;
}

export interface DetectedSource {
  adapter: ImportAdapter;
  detection: Detection;
}

/**
 * Which adapter claims this file.
 *
 * A strong match wins outright. Otherwise nothing is chosen: guessing at an unrecognised
 * export is how a file gets read with the wrong column meanings and looks plausible.
 * "We do not recognise this" is the honest answer, and it is the point at which a future
 * mapping step belongs.
 */
export function detectSource(file: SourceFile): DetectedSource | null {
  const matches = IMPORT_ADAPTERS.map((adapter) => ({ adapter, detection: adapter.detect(file) }))
    .filter((candidate) => candidate.detection.matches);

  return matches.find((candidate) => candidate.detection.confidence === "strong") ?? null;
}
