/** Provisional engineering safety ceilings, not final launch workload promises. */
export const CSV_LIMITS = { bytes: 2 * 1024 * 1024, records: 20_000, columns: 128, cellChars: 32_768, cells: 500_000 } as const;
export type CsvLimits = { [K in keyof typeof CSV_LIMITS]: number };
const CANDIDATES = [",", ";", "\t", "|"] as const;
export type Delimiter = (typeof CANDIDATES)[number];
export interface CsvRow { line: number; cells: string[]; fields: Record<string, string> }
export interface CsvTable { delimiter: Delimiter; header: string[]; rows: CsvRow[] }
export interface CsvMetrics { bytes: number; records: number; cells: number; maxColumns: number; maxCellChars: number; scannedChars: number }
export type CsvFailure = { reason: "empty" | "no-data-rows" | "no-delimiter" | "malformed-quotes" | "row-width" | "duplicate-header" | "invalid-text" | "resource-limit"; line?: number };
export type CsvResult = ({ ok: true; table: CsvTable } | ({ ok: false } & CsvFailure)) & { metrics: CsvMetrics };
class CsvError extends Error {
  readonly reason: CsvFailure["reason"];
  readonly line?: number;
  constructor(reason: CsvFailure["reason"], line?: number) { super(reason); this.reason = reason; this.line = line; }
}
/** Quoted newlines count as data; physical line numbers survive. */
function scan(text: string, delimiter: Delimiter, limits: CsvLimits, metrics: CsvMetrics, sample = false): { line: number; cells: string[] }[] {
  const rows: { line: number; cells: string[] }[] = [];
  let cells: string[] = [], cell = "", line = 1, start = 1;
  let quoted = false, closed = false, touched = false;
  const finishCell = () => {
    cells.push(cell); metrics.cells++;
    metrics.maxCellChars = Math.max(metrics.maxCellChars, cell.length);
    if (cells.length > limits.columns || metrics.cells > limits.cells) throw new CsvError("resource-limit", line);
    cell = ""; closed = false;
  };
  const finishRecord = () => {
    if (touched || cells.length || cell.trim()) {
      finishCell(); rows.push({ line: start, cells });
      metrics.records++; metrics.maxColumns = Math.max(metrics.maxColumns, cells.length);
      if (rows.length > limits.records + 1) throw new CsvError("resource-limit", line);
    }
    cells = []; cell = ""; touched = false; closed = false;
  };
  for (let i = text.charCodeAt(0) === 0xfeff ? 1 : 0; i < text.length; i++) {
    const c = text[i]!; metrics.scannedChars++;
    if (c === "\0" || c === "\ufffd") throw new CsvError("invalid-text", line);
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; metrics.scannedChars++; }
        else { quoted = false; closed = true; }
      } else {
        cell += c;
        if (c === "\n" || (c === "\r" && text[i + 1] !== "\n")) line++;
      }
    } else if (c === delimiter) { finishCell(); touched = true; }
    else if (c === "\n" || c === "\r") {
      finishRecord();
      if (c === "\r" && text[i + 1] === "\n") { i++; metrics.scannedChars++; }
      line++; start = line;
      if (sample && rows.length >= 1) break;
    } else if (c === '"') {
      if (cell !== "" || closed) throw new CsvError("malformed-quotes", line);
      quoted = true; touched = true;
    } else {
      if (closed) throw new CsvError("malformed-quotes", line);
      cell += c;
      if (c.trim()) touched = true;
    }
    if (cell.length > limits.cellChars) throw new CsvError("resource-limit", line);
  }
  if (quoted) throw new CsvError("malformed-quotes", line);
  finishRecord();
  return rows;
}
const metricsFor = (bytes: number): CsvMetrics => ({ bytes, records: 0, cells: 0, maxColumns: 0, maxCellChars: 0, scannedChars: 0 });
function sniff(text: string, limits: CsvLimits, metrics: CsvMetrics): Delimiter | null {
  let best: Delimiter | null = null, width = 1;
  for (const delimiter of CANDIDATES) {
    const measured = metricsFor(metrics.bytes);
    try {
      const rows = scan(text, delimiter, limits, measured, true);
      const count = rows[0]?.cells.length ?? 0;
      if (count > width) { width = count; best = delimiter; }
    } catch { /* A different delimiter can make quoting invalid. */ }
    metrics.scannedChars += measured.scannedChars;
  }
  return best;
}
export function detectDelimiter(text: string): Delimiter | null {
  if (text.length > CSV_LIMITS.bytes) return null;
  const bytes = new TextEncoder().encode(text).length;
  return bytes > CSV_LIMITS.bytes ? null : sniff(text, CSV_LIMITS, metricsFor(bytes));
}
export function readCsv(text: string, delimiter?: Delimiter, limits: CsvLimits = CSV_LIMITS): CsvResult {
  const metrics = metricsFor(0);
  try {
    for (const key of Object.keys(CSV_LIMITS) as (keyof CsvLimits)[]) {
      if (!Number.isSafeInteger(limits[key]) || limits[key] < 1 || limits[key] > CSV_LIMITS[key]) throw new CsvError("resource-limit");
    }
    if (text.length > limits.bytes) throw new CsvError("resource-limit");
    metrics.bytes = new TextEncoder().encode(text).length;
    if (metrics.bytes > limits.bytes) throw new CsvError("resource-limit");
    if (!text.trim()) throw new CsvError("empty");
    const chosen = delimiter ?? sniff(text, limits, metrics);
    if (!chosen) throw new CsvError("no-delimiter");
    const records = scan(text, chosen, limits, metrics);
    const header = records.shift()?.cells.map((c) => c.trim()) ?? [];
    const named = header.filter(Boolean);
    if (new Set(named).size !== named.length) throw new CsvError("duplicate-header", 1);
    if (!records.length) throw new CsvError("no-data-rows");
    const rows = records.map(({ line, cells }) => {
      if (cells.length !== header.length) throw new CsvError("row-width", line);
      const fields: Record<string, string> = Object.create(null);
      header.forEach((name, i) => { if (name) fields[name] = cells[i]!.trim(); });
      return { line, cells, fields };
    });
    return { ok: true, table: { delimiter: chosen, header, rows }, metrics };
  } catch (error) {
    if (!(error instanceof CsvError)) throw error;
    return { ok: false, reason: error.reason, line: error.line, metrics };
  }
}
