/* Relative and type-only, like finance-tabs, so the node test runner can load this file. */
import type { CapitalKind } from "../../../lib/trading/accounts.ts";

/*
 * Finance's per-tab skeleton memory, as plain data: what this tab has seen of one trader's
 * accounts — their kinds, the last one shown, and whether Overview found records on each —
 * so the next loading skeleton can take the shape that is coming. Ids, kinds and true/false
 * only: no names, no figures.
 *
 * It belongs to one trader. Everything here is stamped with that trader's presence tag
 * (lib/presence-identity) and read only by the same tag, so a different trader on the same
 * tab — or a skeleton that cannot tell whose session this is — finds nothing and draws
 * nothing it would have to take back. A record of whether an account has records is also
 * believed only until the next Finance write (lib/presence's counter).
 */

export const FINANCE_MEMORY_KEY = "vertsai:finance-account-kinds";

const KINDS: readonly CapitalKind[] = ["evaluation", "funded", "cash"];

export interface FinanceMemory {
  tag: string;
  kinds: Record<string, CapitalKind>;
  last: string;
  records: Record<string, boolean>;
  writes: number;
}

/** What is stored, if it is this trader's; otherwise nothing. */
export function memoryFor(raw: string | null, tag: string | null): FinanceMemory | null {
  if (!tag || !raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<FinanceMemory>;
    if (value.tag !== tag) return null;
    return {
      tag,
      kinds: value.kinds && typeof value.kinds === "object" ? value.kinds : {},
      last: typeof value.last === "string" ? value.last : "",
      records: value.records && typeof value.records === "object" ? value.records : {},
      writes: typeof value.writes === "number" ? value.writes : -1,
    };
  } catch {
    return null;
  }
}

/** The kind of the account in the URL, or of the last one shown — this trader's only. */
export function kindFrom(memory: FinanceMemory | null, accountId: string | null): CapitalKind | null {
  const kind = memory?.kinds[accountId ?? memory.last];
  return KINDS.includes(kind as CapitalKind) ? (kind as CapitalKind) : null;
}

/**
 * Whether that account is known to have Finance records, as of the current Finance write
 * counter (`writes`, -1 when this browser holds none of this trader's); otherwise null.
 */
export function recordsFrom(memory: FinanceMemory | null, accountId: string | null, writes: number): boolean | null {
  if (!memory || writes < 0 || memory.writes !== writes) return null;
  const has = memory.records[accountId ?? memory.last];
  return typeof has === "boolean" ? has : null;
}

/** After a Finance screen: the trader's account kinds and which one it showed. */
export function withKinds(raw: string | null, tag: string, kinds: Record<string, CapitalKind>, last: string): FinanceMemory {
  const before = memoryFor(raw, tag);
  return { tag, kinds, last, records: before?.records ?? {}, writes: before?.writes ?? -1 };
}

/** After Overview has read an account's ledger: whether there was anything on it, as of `writes`. */
export function withRecords(raw: string | null, tag: string, accountId: string, hasRecords: boolean, writes: number): FinanceMemory {
  const before = memoryFor(raw, tag);
  const records = before && before.writes === writes ? { ...before.records } : {};
  records[accountId] = hasRecords;
  return { tag, kinds: before?.kinds ?? {}, last: before?.last ?? "", records, writes };
}
