"use server";

import {getSessionUser} from "@/lib/auth/session";
import {requirePaidAccess} from "@/lib/billing/access";
import {financialEnrichmentEnabled} from "@/lib/server/import-enrichment-policy";
import * as enrichment from "@/lib/firestore/import-enrichment";

export async function listEnrichmentUnitsAction(input:unknown){const user=await getSessionUser();return user?enrichment.listEnrichmentUnits(user.uid,input):{ok:false as const,code:"unauthenticated" as const};}
export async function previewEnrichmentUnitAction(input:unknown){const user=await getSessionUser();if(user)await requirePaidAccess(user.uid);if(!user)return {ok:false as const,code:"unauthenticated" as const};if(!financialEnrichmentEnabled())return {ok:false as const,code:"enrichment-disabled" as const};return enrichment.previewEnrichmentUnit(user.uid,input);}
export async function readEnrichmentPreviewAction(input:unknown){const user=await getSessionUser();return user?enrichment.readEnrichmentPreview(user.uid,input):{ok:false as const,code:"unauthenticated" as const};}
export async function applyEnrichmentUnitAction(input:unknown){const user=await getSessionUser();if(user)await requirePaidAccess(user.uid);if(!user)return {ok:false as const,code:"unauthenticated" as const};
  // The repository first checks an exact immutable retry receipt. Disabled writes do
  // not hide an already committed result after a lost response.
  return enrichment.applyEnrichmentUnit(user.uid,input,financialEnrichmentEnabled());
}
export async function readEnrichmentReceiptAction(input:unknown){const user=await getSessionUser();return user?enrichment.readEnrichmentReceipt(user.uid,input):{ok:false as const,code:"unauthenticated" as const};}
