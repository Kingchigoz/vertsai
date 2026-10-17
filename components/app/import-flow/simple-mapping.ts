import type { ImportMappingDraft } from "@/lib/trading/import/mapping-draft";
import type { CanonicalMappingTarget, MappingEntry, SafeTransform } from "@/lib/trading/import/mapping-spec";
import type { ImportMappingDraftEdit } from "@/lib/trading/import/mapping-workflow";

/*
 * What the simple matcher sends: the trader's explicit answers as ordinary draft edits for a
 * stock file where each row is one fill. Every meaning here is an answer the trader gave on
 * screen. Nothing is assumed: not what a fees column includes, whether profit is before or
 * after fees, the currency, how signs or numbers are written, or whether prices are rounded
 * (Astra's review, 2026-10-15). Kept apart from the screen so a test can prove that, once the
 * trader confirms what is shown, the importer accepts the draft as ready to preview.
 */
export type NumberStyle = { decimalSeparator: "." | ","; groupingSeparator: "," | "." | " " | null };
export type FeeMeaning = "commission" | "total" | "other";
export type PnlMeaning = "net" | "gross";

export interface SimpleChoices {
  columns: readonly { ordinal: number; header: string }[];
  timestamp: number; symbol: number; action: number; quantity: number; price: number;
  fees: { ordinal: number; meaning: FeeMeaning; sign: "cost-positive" | "cost-negative" } | null;
  pnl: { ordinal: number; meaning: PnlMeaning } | null;
  /** How this file writes numbers, as the trader answered (or as the file shows without doubt). */
  numbers: NumberStyle;
  /** Every Buy/Sell word in the file and what the trader said it means. */
  sides: readonly { word: string; side: "buy" | "sell" }[];
  quantitySign: "unsigned" | "signed-positive-buy" | "signed-positive-sell";
  dateFormat: string;
  timezone: string | null;
  currency: string;
  /** Whether the file's prices are the exact fill prices, or rounded to `priceScale` places. */
  precision: { pricesAreExact: boolean; priceScale: number };
  /** Targets already in the draft that these choices no longer use. */
  existingTargets: readonly CanonicalMappingTarget[];
}

const FEE_TARGET: Record<FeeMeaning, CanonicalMappingTarget> = { commission: "financial.commission", total: "financial.totalExecutionCost", other: "financial.otherFee" };
const FEE_INCLUDES = { commission: "commission", total: "total-execution-cost", other: "other-fee" } as const;
const PNL_TARGET: Record<PnlMeaning, CanonicalMappingTarget> = { net: "financial.reportedNetPnl", gross: "financial.reportedGrossPnl" };

export function simpleMappingEdits(c: SimpleChoices): ImportMappingDraftEdit[] {
  const header = (ordinal: number) => c.columns.find(x => x.ordinal === ordinal)!.header;
  const decimal: SafeTransform = { kind: "canonical-decimal", ...c.numbers };
  const entry = (target: CanonicalMappingTarget, ordinal: number, transforms: readonly SafeTransform[], optional = false): MappingEntry => ({ target, input: { kind: "column", ordinal, header: header(ordinal) }, transforms, optional });
  const constant = (target: CanonicalMappingTarget, value: string): MappingEntry => ({ target, input: { kind: "constant", value, confirmationRef: `ui:constant:${target.replaceAll(".", ":")}` }, transforms: [], optional: false });
  const entries: MappingEntry[] = [
    entry("timestamp", c.timestamp, [{ kind: "trim" }]),
    entry("instrument.symbol", c.symbol, [{ kind: "trim" }, { kind: "uppercase" }]),
    /* Buy/Sell words are compared trimmed and case-insensitively by the importer itself. */
    entry("action", c.action, []),
    entry("quantity", c.quantity, [decimal]),
    entry("price", c.price, [decimal]),
    constant("instrument.market", "stocks"),
    constant("quantityUnit", "shares"),
    constant("instrument.settlementCurrency", c.currency),
  ];
  if (c.fees) entries.push(entry(FEE_TARGET[c.fees.meaning], c.fees.ordinal, [decimal], true));
  if (c.pnl) entries.push(entry(PNL_TARGET[c.pnl.meaning], c.pnl.ordinal, [decimal], true));
  const financial = entries.filter(e => e.target.startsWith("financial."));
  return [
    ...c.existingTargets.filter(t => !entries.some(e => e.target === t)).map(target => ({ version: 1, kind: "remove-entry", target }) as const),
    ...entries.map(value => ({ version: 1, kind: "set-entry", entry: value }) as const),
    { version: 1, kind: "set-action", value: { mappings: c.sides.map(s => ({ sourceValue: s.word, side: s.side, positionEffect: "unspecified" as const })), quantitySign: c.quantitySign } },
    { version: 1, kind: "set-time", value: { format: c.dateFormat, timezone: c.timezone === null ? { kind: "from-source" } : { kind: "confirmed", value: c.timezone }, dstFold: "require-per-value" } },
    { version: 1, kind: "set-currency", value: { source: "file", value: c.currency, allowMixed: false } },
    /*
     * The importer requires a fee convention even for a file with no fee column. With no fees
     * mapped it describes nothing: no amount is read, and fees stay unknown, never zero.
     */
    { version: 1, kind: "set-fee-semantics", value: c.fees ? { sign: c.fees.sign, includes: FEE_INCLUDES[c.fees.meaning] } : { sign: "cost-positive", includes: "commission" } },
    { version: 1, kind: "set-financial-semantics", value: financial.map(e => e.target === "financial.totalExecutionCost"
      ? { target: "financial.totalExecutionCost" as const, scope: "execution" as const, basis: "user-confirmed" as const, authority: "authoritative" as const, completeness: "complete" as const, executionCostTotal: { version: 1 as const, includesComponentTargets: [] } }
      : { target: e.target as "financial.commission" | "financial.otherFee" | "financial.reportedNetPnl" | "financial.reportedGrossPnl", scope: "execution" as const, basis: "user-confirmed" as const, authority: "authoritative" as const, completeness: "unknown" as const }) },
    { version: 1, kind: "set-workflow-context", value: { version: 1, rowGranularity: "execution", sourcePrecision: c.precision, reportedPnlSplit: "unavailable" } },
  ];
}

/* Whether an edit would leave the saved draft exactly as it is (compared without key order). */
const stable = (value: unknown): string => JSON.stringify(value, (_k, v) => v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b))) : v);
export function unchangedEdit(edit: ImportMappingDraftEdit, draft: ImportMappingDraft | null): boolean {
  if (!draft) return false;
  switch (edit.kind) {
    case "set-entry": { const old = draft.entries.find(e => e.target === edit.entry.target); return !!old && stable(old) === stable(edit.entry); }
    case "remove-entry": return !draft.entries.some(e => e.target === edit.target);
    case "set-action": return stable(draft.action) === stable(edit.value);
    case "set-time": return stable(draft.time) === stable(edit.value);
    case "set-currency": return stable(draft.currency) === stable(edit.value);
    case "set-fee-semantics": return stable(draft.feeSemantics) === stable(edit.value);
    case "set-financial-semantics": return stable(draft.financialSemantics) === stable(edit.value);
    case "set-workflow-context": return stable(draft.workflowContext) === stable(edit.value);
    default: return false;
  }
}
