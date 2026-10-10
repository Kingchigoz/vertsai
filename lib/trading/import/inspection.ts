import { fingerprintSourceSchema } from "./schema-fingerprint.ts";
import {
  decodeRetainedImportSource,
  type RetainedImportSourceRow,
  type RetainedSourceResult,
} from "./retained-source.ts";
import { PHASE_3_WORKFLOW_LIMITS } from "./workflow-contract.ts";

export interface SourceColumnInspection {
  ordinal: number;
  emptyHeader: boolean;
  entirelyEmpty: boolean;
  sampledEmptyCells: number;
  sampledNonEmptyCells: number;
}

export interface SourceInspection {
  version: 1;
  structuralSchemaFingerprint: string;
  columnCount: number;
  rowCount: number;
  sampledRowCount: number;
  sampleComplete: boolean;
  columns: readonly SourceColumnInspection[];
  sampleRows: readonly RetainedImportSourceRow[];
}

export function inspectImportSource(
  input: unknown,
): RetainedSourceResult<SourceInspection> {
  const decoded = decodeRetainedImportSource(input);
  if (!decoded.ok) return decoded;
  const artifact = decoded.value;
  const schema = {
    version: 1 as const,
    delimiter: artifact.delimiter,
    columns: artifact.headers.map((header, ordinal) => ({ ordinal, header })),
  };
  const fingerprint = fingerprintSourceSchema(schema);
  const sampledRowCount = Math.min(artifact.rows.length, PHASE_3_WORKFLOW_LIMITS.inspectedRows);
  const sampleRows = artifact.rows.slice(0, sampledRowCount).map((row) => ({
    sourceOrdinal: row.sourceOrdinal,
    line: row.line,
    cells: [...row.cells],
  }));
  const columns = artifact.headers.map((header, ordinal) => {
    let sampledEmptyCells = 0;
    for (const row of sampleRows) {
      if (row.cells[ordinal]!.trim().length === 0) sampledEmptyCells += 1;
    }
    return {
      ordinal,
      emptyHeader: header === "",
      entirelyEmpty: artifact.rows.every((row) => row.cells[ordinal]!.trim().length === 0),
      sampledEmptyCells,
      sampledNonEmptyCells: sampledRowCount - sampledEmptyCells,
    };
  });
  return {
    ok: true,
    value: {
      version: 1,
      structuralSchemaFingerprint: fingerprint.structural,
      columnCount: artifact.headers.length,
      rowCount: artifact.rows.length,
      sampledRowCount,
      sampleComplete: sampledRowCount === artifact.rows.length,
      columns,
      sampleRows,
    },
  };
}
