import "server-only";
import {financialV2WritesEnabled} from "./import-financial-policy.ts";
/** Explicit operator intent for this separate financial mutation; no client enablement. */
export function financialEnrichmentEnabled():boolean {return financialV2WritesEnabled()&&process.env.IMPORT_FINANCIAL_ENRICHMENT_ENABLED==="1";}
