import type { CanonicalImportOrigin } from "./canonical.ts";
import { hasOnlyKeys, inspectBoundedJson, isPlainRecord, positiveSafeInteger } from "./contract-runtime.ts";

/** Preset identifiers are opaque ASCII values; never normalize or coerce them. */
export function isProviderPresetId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9:._/-]{1,160}$/.test(value);
}

/** Saved mapping IDs retain their separate document-identifier contract. */
export function isSavedMappingId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(value);
}

export function isCanonicalImportOrigin(value: unknown): value is CanonicalImportOrigin {
  if (inspectBoundedJson(value) || !isPlainRecord(value) || typeof value.kind !== "string") return false;
  switch (value.kind) {
    case "generic": return hasOnlyKeys(value, ["kind"]);
    case "provider-preset": return hasOnlyKeys(value, ["kind", "presetId", "presetVersion"]) && isProviderPresetId(value.presetId) && positiveSafeInteger(value.presetVersion);
    case "saved-mapping": return hasOnlyKeys(value, ["kind", "mappingId", "mappingVersion"]) && isSavedMappingId(value.mappingId) && positiveSafeInteger(value.mappingVersion);
    default: return false;
  }
}
