import assert from "node:assert/strict";
import {test} from "node:test";
import {IMPORT_PROVIDER_PRESETS,listImportProviderPresets,buildImportProviderPresetDraft} from "../lib/trading/import/provider-presets.ts";
import {evaluateImportMappingDraft} from "../lib/trading/import/mapping-workflow.ts";
import {ok} from "./helpers/import-phase-5.ts";
import {phase6SuccessorPresetSource} from "./helpers/import-phase-6-successor.ts";
/* Successor to F6-01.01 (superseded as phase 6 evidence: .agent/import-integration-successor/history/superseded-v4.json). */
test("F6-01.01-S1 successor closed immutable catalog of exactly 4 presets (adds tradovate/fills) recognizes supported actual structure only and leaves every acknowledgment blank",()=>{
 assert.deepEqual(IMPORT_PROVIDER_PRESETS.map(preset=>preset.presetId).sort(),["ibkr/flex-stock-executions","tradovate/fills","ttp/desktop-executions","ttp/web-executions"]);
 assert.ok(Object.isFrozen(IMPORT_PROVIDER_PRESETS));for(const preset of IMPORT_PROVIDER_PRESETS)assert.ok(Object.isFrozen(preset.draftTemplate));
 for(const preset of IMPORT_PROVIDER_PRESETS){const source=phase6SuccessorPresetSource(preset.presetId);const suggestions=listImportProviderPresets(source);assert.equal(suggestions.length,1,preset.presetId);assert.equal(suggestions[0]!.presetId,preset.presetId);const draft=buildImportProviderPresetDraft(source,preset.presetId,1);assert.ok(draft);const review=ok(evaluateImportMappingDraft({version:1,source,draft,confirmations:[]}));assert.notEqual(review.readiness,"executable-mapping");assert.equal(draft.time!.timezone,null);assert.equal(draft.workflowContext,null);assert.equal(draft.providerPreset!.structuralSchemaFingerprint,suggestions[0]!.structuralSchemaFingerprint);assert.equal(buildImportProviderPresetDraft(source,preset.presetId,2),null);assert.equal(buildImportProviderPresetDraft(source,"unknown",1),null);}
});
