import "server-only";
import { FINANCIAL_READER_SCHEMA_VERSION } from "../trading/financial-knowledge.ts";
/** Reader deployment and explicit operator intent are both required. No client switch. */
export function financialV2WritesEnabled(): boolean {
  return (FINANCIAL_READER_SCHEMA_VERSION===2 || FINANCIAL_READER_SCHEMA_VERSION===3) && process.env.IMPORT_FINANCIAL_V2_WRITES_ENABLED==="1";
}
