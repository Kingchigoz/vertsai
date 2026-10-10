import type { CanonicalMappingTarget } from "./mapping-spec.ts";
import type { ImportMappingDraft } from "./mapping-draft.ts";
import type { ImportMappingConfirmationRequest } from "./mapping-workflow.ts";
export const MAPPING_TARGET_LABELS: Record<CanonicalMappingTarget, string> = {
  timestamp: "Execution timestamp", "timestamp.date": "Execution date", "timestamp.time": "Execution time",
  "instrument.symbol": "Symbol", "instrument.market": "Market", "instrument.venue": "Venue / exchange", "instrument.securityId": "Security ID", "instrument.settlementCurrency": "Settlement currency",
  "instrument.underlying": "Underlying", "instrument.expiry": "Expiry", "instrument.strike": "Strike", "instrument.optionRight": "Option right", "instrument.multiplier": "Multiplier",
  "instrument.root": "Contract root", "instrument.contractMonth": "Contract month", "instrument.tickSize": "Tick size", "instrument.tickValue": "Tick value",
  "instrument.base": "Base asset", "instrument.quote": "Quote asset", "instrument.lotSize": "Lot size", "instrument.contractSize": "Contract size", "instrument.underlyingKind": "Underlying kind", "instrument.settlement": "Settlement type", "instrument.pnlModel": "P&L model",
  action: "Action / side", quantity: "Quantity", quantityUnit: "Quantity unit", price: "Execution price", "price.denomination": "Price denomination", currency: "Currency",
  "external.executionId": "External execution ID", "external.orderId": "External order ID", "external.accountRef": "Provider account reference",
  "financial.commission": "Commission", "financial.executionFee": "Execution fee", "financial.otherFee": "Other fee", "financial.totalExecutionCost": "Authoritative total execution cost", "financial.reportedGrossPnl": "Reported gross P&L", "financial.reportedNetPnl": "Reported net P&L",
};
export function errorMessage(code: string): string {
  const messages: Record<string, string> = {
    "financial-writes-disabled":"Financial imports are temporarily disabled. Your source and approved plan are retained; continue after financial processing is enabled.",
    "financial-group-invalidated":"A member trade changed, so the combined financial basis is invalidated. The approved source and plan remain available for review.",
    "worker-busy":"Another worker or continuation is processing this account. Refresh progress and wait before continuing.",
    "worker-stale-control":"Job controls changed in another tab. Current progress has been reloaded; review it before trying again.",
    "worker-account-context-changed":"The account must match its original approved settings. Restore those settings, then explicitly continue or enable background work so the server can recheck them. The approved plan stays unchanged.",
    "identity-coverage-required":"Prepare the account execution index through explicit maintenance, then continue or enable background work to request a server coverage check. These controls do not prepare the index.",
    "worker-retry-exhausted":"Automatic attempts stopped after repeated temporary failures. Review progress and explicitly retry when ready.",
    "worker-unavailable":"The response could not be confirmed. Read durable progress before retrying.",
    "source-archive-invalid":"Source and approval integrity could not be verified. The retained source and quota were preserved.",
    "source-archive-conflict":"The retained source changed or its archive conflicts. Refresh the saved import before retrying.",
    "stale-revision": "This review changed in another tab. Reload the current review before continuing.",
    "stale-preview": "The preview is no longer current. Return to review and build a fresh preview.",
    "account-context-changed": "Account settings changed. Return to review and build a fresh preview.",
    "session-quota-exceeded": "The account keeps up to 10 sessions, and your profile up to 20. Open Saved imports to remove an unlinked session or explicitly remove a linked source. Linked sessions can release source quota through explicit source removal. Approved jobs and saved mapping templates remain.",
    "mapping-quota-exceeded": "You have reached the 100 saved mapping limit. Delete an unused snapshot before saving another.",
    "account-inactive": "This account is archived. You can read its saved progress, but cannot change or run this import.",
    "mapping-schema-mismatch": "This mapping's column structure does not match the file. Choose a compatible snapshot or map this source manually.",
    "mapping-not-found": "That saved mapping was deleted. Its existing copies remain usable; refresh the list to choose another.",
    "session-storage-unavailable": "The response could not be confirmed. Refresh this session to check durable progress before retrying.",
    "handoff-incomplete": "The durable job or plan is missing. Recovery is blocked; the retained source remains saved. Do not create a replacement job.",
    "handoff-record-invalid": "The durable approval records are inconsistent. Recovery is blocked; the retained source remains saved.",
    "job-plan-conflict": "The stored job plan does not match this approval. Recovery is blocked; nothing was rebuilt.",
    "preview-approval-blocked": "This preview cannot be approved. Review its blocking diagnostics first.",
    "session-resource-limit": "This import exceeds a supported resource limit. Review the source size or reported diagnostics.",
    "source-resource-limit": "The file exceeds the accepted 2 MiB or parser resource limits.",
    "source-csv-invalid": "The CSV could not be read. Correct the reported parse problem and retry this reservation.",
    "unauthenticated": "Your session expired. Sign in again to recover the saved import.",
    "client-operation-pending": "Wait for the current operation before submitting another change.",
  };
  return messages[code] ?? `This operation could not complete (${code}). Refresh the current session before retrying.`;
}
export function confirmationMeaning(request: ImportMappingConfirmationRequest, draft: ImportMappingDraft): { title: string; value: string; exactValue: string } {
  const label = MAPPING_TARGET_LABELS[request.target as CanonicalMappingTarget] ?? request.target;
  const entry = draft.entries.find(v => v.target === request.target), ref = request.confirmationRef;
  const display = (value: unknown) => value === null || value === undefined ? "Unset" : String(value);
  const financial = (item: ImportMappingDraft["financialSemantics"][number]) => `${MAPPING_TARGET_LABELS[item.target]}: scope ${display(item.scope)}; basis ${display(item.basis)}; authority ${display(item.authority)}; completeness ${display(item.completeness)}${item.target === "financial.totalExecutionCost" ? `; exactly included components: ${item.executionCostTotal.includesComponentTargets.map(target => MAPPING_TARGET_LABELS[target]).join(", ") || "none"}` : ""}.`;
  let title = `Confirm ${label}`, value = "Review the current matching context.", exact: unknown = entry;
  if (request.kind === "mapping" && entry?.input.kind === "constant") { title = `Use the constant for ${label}`; value = `${label}: ${entry.input.value}`; exact = entry.input; }
  else if (ref.includes("execution-cost-total")) { title = "Confirm total-cost authority and its included components"; const item = draft.financialSemantics.find(v => v.target === "financial.totalExecutionCost"); value = item ? financial(item) : "No total-cost declaration is set."; exact = item; }
  else if (request.kind === "financial-allocation") { title = `Confirm financial scope for ${label}`; const items = draft.financialSemantics.filter(v => v.target === request.target); value = items.map(financial).join(" ") || "No financial declaration is set."; exact = items; }
  else if (request.kind === "action-semantics") { title = "Confirm action and quantity-sign meanings"; value = `${draft.action?.mappings.map(item => `${item.sourceValue} → ${item.side}, position effect ${display(item.positionEffect)}`).join("; ") || "No action meanings set"}. Quantity-sign policy: ${display(draft.action?.quantitySign)}.`; exact = draft.action; }
  else if (request.kind === "date-format" || request.kind === "timezone" || ref.includes("dst")) { title = request.kind === "date-format" ? "Confirm the source date format" : "Confirm source timezone and daylight-saving handling"; value = `Format: ${display(draft.time?.format)}. Timezone: ${draft.time?.timezone?.kind === "confirmed" ? draft.time.timezone.value : display(draft.time?.timezone?.kind)}. DST-fold handling: ${display(draft.time?.dstFold)}.`; exact = draft.time; }
  else if (request.kind === "currency") { title = "Confirm file currency and mixed-currency policy"; value = `Currency source: ${display(draft.currency?.source)}. File currency: ${display(draft.currency?.value)}. Allow mixed currencies: ${display(draft.currency?.allowMixed)}.`; exact = draft.currency; }
  else if (request.kind === "fee-semantics") { title = "Confirm the fee sign and included cost kind"; value = `Fee sign: ${display(draft.feeSemantics?.sign)}. Included cost kind: ${display(draft.feeSemantics?.includes)}.`; exact = draft.feeSemantics; }
  else if (request.kind === "external-identifier") { title = `Confirm the external namespace for ${label}`; value = Object.entries(draft.externalIdentifiers).map(([kind,item]) => `${kind}: issuer ${display(item?.issuer)}, scope ${display(item?.scope)}`).join("; "); exact = draft.externalIdentifiers; }
  return { title, value, exactValue: JSON.stringify(exact ?? null, null, 2) };
}

/** Display helper only; server mapping validation remains the authority. */
export function dateTimeSeparatorDescription(format:string|null|undefined):string|null{
 if(typeof format!=="string"||format.length>512||!/^(?:yyyy([-/.])MM\1dd|dd([-/.])MM\2yyyy|MM([-/.])dd\3yyyy)(?:T| {1,2})(?:HH:mm:ss(?:\.S{1,9})?|hh:mm:ss(?:\.S{1,9})? a)(?:XXX|xxx|X|Z)?$/.test(format))return null;
 return format.slice(10).startsWith("T")?"T":format.slice(10).startsWith("  ")?"two spaces":"one space";
}
