import { suggestImportDatePatterns, suggestImportSideWords } from "../../../lib/trading/import/format-questions.ts";

/** Private proposals from the shared local helpers. Server whole-file validation still decides. */
export interface DateReading { format: string; order: "ymd" | "dmy" | "mdy"; example: string; raw: string; timezoneRequired: boolean }
export function readDates(samples: readonly string[]): DateReading[] {
  const cells = samples.map(value => value.trim());
  return suggestImportDatePatterns(cells).map(candidate => ({...candidate, order: candidate.format.startsWith("yyyy") ? "ymd" as const : candidate.format.startsWith("dd") ? "dmy" as const : "mdy" as const, raw: cells[0]!})).sort((a,b) => ["ymd","mdy","dmy"].indexOf(a.order) - ["ymd","mdy","dmy"].indexOf(b.order));
}
export function recognizeSide(word: string): "buy" | "sell" | null {
  const meaning = suggestImportSideWords([word])[0]?.meaning;
  return meaning === "buy" || meaning === "sell" ? meaning : null;
}
const norm = (word: string) => word.normalize("NFKC").trim().toLocaleLowerCase("en-US");
/** The distinct Buy/Sell words in sampled cells, compared the way the importer compares them. */
export function distinctWords(cells: readonly string[]): string[] {
  const seen = new Map<string, string>();
  for (const cell of cells) { const key = norm(cell); if (key && !seen.has(key)) seen.set(key, cell.trim()); }
  return [...seen.values()];
}

export type NumberStyle = { decimalSeparator: "." | ","; groupingSeparator: "," | "." | " " | null };
/**
 * How the sampled numbers are written, only when the samples settle it. "1,234" alone could be
 * one thousand two hundred thirty-four or 1.234, so it returns null and the trader is asked.
 */
export function numberStyleOf(samples: readonly string[]): NumberStyle | null {
  const cells = samples.map(s => s.trim().replace(/^[-+$(]+|[)]+$/g, "")).filter(Boolean);
  let decimal: "." | "," | null = null, grouping: "," | "." | " " | null = null, ambiguous = false;
  for (const cell of cells) {
    const both = /^\d{1,3}(?:([,. ])\d{3})+([.,])\d+$/.exec(cell);
    if (both && both[1] !== both[2]) { decimal = both[2] as "." | ","; grouping = both[1] as "," | "." | " "; continue; }
    const one = /^\d+([.,])(\d+)$/.exec(cell);
    if (one) { if (one[2]!.length === 3) ambiguous = true; else decimal = one[1] as "." | ","; continue; }
    const groups = /^\d{1,3}(?:([,. ])\d{3}){2,}$/.exec(cell);
    if (groups) grouping = groups[1] as "," | "." | " ";
  }
  if (decimal && grouping === decimal) return null;
  if (!decimal && ambiguous) return null;
  return { decimalSeparator: decimal ?? (grouping === "." ? "," : "."), groupingSeparator: grouping ?? (ambiguous ? (decimal === "." ? "," : ".") : null) };
}

/** The most decimal places among the sampled prices: shown as a hint, never declared as the file's precision. */
export function decimalsSeen(samples: readonly string[]): number {
  return samples.reduce((most, s) => { const m = /[.,](\d+)\s*$/.exec(s.trim()); return Math.max(most, m ? m[1]!.length : 0); }, 0);
}
