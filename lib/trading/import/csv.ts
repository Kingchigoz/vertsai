/**
 * Delimited text, read the way a broker actually writes it.
 *
 * ─── Why not "a CSV parser" ────────────────────────────────────────────────────────
 *
 * The first real export this product met is semicolon-separated, CRLF-terminated, and
 * ends every line with a trailing delimiter and an unnamed empty column. Assuming a
 * comma would have failed on the only file we had. So the delimiter is detected rather
 * than assumed, and an adapter that knows better may say so.
 *
 * ─── What it does not do ───────────────────────────────────────────────────────────
 *
 * It does not interpret. Every value comes back as the string that was in the file,
 * untrimmed of meaning: "-2.50 USD" stays "-2.50 USD" until an adapter that knows what
 * that means looks at it. A reader that started guessing at numbers would be a second
 * place where financial truth could be decided, and there is only ever one.
 */

/** Delimiters worth sniffing for, in the order a tie is broken. */
const CANDIDATES = [",", ";", "\t", "|"] as const;
export type Delimiter = (typeof CANDIDATES)[number];

export interface CsvTable {
  delimiter: Delimiter;
  header: string[];
  /** One entry per data row, in file order. */
  rows: CsvRow[];
}

export interface CsvRow {
  /** 1-based line in the file, counting the header, so it matches what a trader sees. */
  line: number;
  cells: string[];
  /** Header name → value, for the columns the header names. */
  fields: Record<string, string>;
}

export type CsvFailure =
  | { reason: "empty" }
  | { reason: "no-data-rows" }
  | { reason: "no-delimiter" };

export type CsvResult = { ok: true; table: CsvTable } | { ok: false } & CsvFailure;

/**
 * Which delimiter this text is using.
 *
 * Decided on consistency rather than frequency: the right delimiter is the one that
 * gives every line the same number of fields, which is a much stronger signal than
 * whichever character appears most. A comma inside a quoted description would win a
 * popularity contest and split the file into nonsense.
 */
export function detectDelimiter(text: string): Delimiter | null {
  const lines = splitLines(text).slice(0, 20);
  if (lines.length === 0) return null;

  let best: { delimiter: Delimiter; columns: number } | null = null;

  for (const delimiter of CANDIDATES) {
    const counts = lines.map((line) => splitLine(line, delimiter).length);
    const columns = counts[0]!;
    if (columns < 2) continue;
    if (!counts.every((count) => count === columns)) continue;
    if (best === null || columns > best.columns) best = { delimiter, columns };
  }

  return best?.delimiter ?? null;
}

export function readCsv(text: string, delimiter?: Delimiter): CsvResult {
  const body = text.replace(/^﻿/, "");
  if (body.trim() === "") return { ok: false, reason: "empty" };

  const chosen = delimiter ?? detectDelimiter(body);
  if (chosen === null) return { ok: false, reason: "no-delimiter" };

  const lines = splitLines(body);
  if (lines.length === 0) return { ok: false, reason: "empty" };

  const header = splitLine(lines[0]!, chosen).map((cell) => cell.trim());
  const rows: CsvRow[] = [];

  for (let index = 1; index < lines.length; index += 1) {
    const cells = splitLine(lines[index]!, chosen);
    const fields: Record<string, string> = {};
    header.forEach((name, column) => {
      if (name !== "") fields[name] = (cells[column] ?? "").trim();
    });
    rows.push({ line: index + 1, cells, fields });
  }

  if (rows.length === 0) return { ok: false, reason: "no-data-rows" };

  return { ok: true, table: { delimiter: chosen, header, rows } };
}

/** Lines, with CRLF and lone CR both treated as breaks and blank lines dropped. */
function splitLines(text: string): string[] {
  return text.split(/\r\n|\n|\r/).filter((line) => line.trim() !== "");
}

/**
 * One line into fields, honouring quotes.
 *
 * RFC 4180 doubling: a quote inside a quoted field is written twice. Nothing else is
 * special, and an unterminated quote runs to the end of the line rather than swallowing
 * the rest of the file — a malformed row should spoil its own row and no other.
 */
function splitLine(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let current = "";
  let quoted = false;

  for (let index = 0; index < line.length; index += 1) {
    const char = line[index]!;

    if (quoted) {
      if (char !== '"') { current += char; continue; }
      if (line[index + 1] === '"') { current += '"'; index += 1; continue; }
      quoted = false;
      continue;
    }

    if (char === '"' && current === "") { quoted = true; continue; }
    if (char === delimiter) { cells.push(current); current = ""; continue; }
    current += char;
  }

  cells.push(current);
  return cells;
}
