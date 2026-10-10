import {Button} from "@/components/ui/Button";
import type {ImportUiController,ImportUiState} from "@/lib/trading/import/import-ui-state";
import {sectionClass} from "./ImportFields";

export function ImportProviderPresets({controller,state,disabled}:{controller:ImportUiController;state:ImportUiState;disabled:boolean}){
  const suggestions=state.providerPresets??[],selected=state.review?.report.state.draft.providerPreset;
  if(!suggestions.length&&!selected)return null;
  return <section className={sectionClass} aria-labelledby="provider-title"><div><h2 id="provider-title" className="text-title font-medium">Use a provider starting point</h2><p className="mt-2 max-w-prose text-small text-muted">Optional editable templates for the supported export configuration. A provider name does not confirm timezone, currency, fees or financial authority.</p></div>
    {selected&&<p className="break-words text-small text-muted">Starting template: {selected.presetId} · version {selected.presetVersion}. The current draft is editable and may be customized; review its current meanings.</p>}
    <details><summary className="cursor-pointer text-small font-medium">Compatible profiles ({suggestions.length})</summary><ul className="mt-4 divide-y divide-line">{suggestions.map(preset=><li key={preset.presetId} className="space-y-3 py-4"><h3 className="text-body font-medium">{preset.label} · version {preset.presetVersion}</h3><p className="max-w-prose text-small text-muted">{preset.profileDescription}</p><div className="flex flex-wrap gap-4"><Button type="button" disabled={disabled} onClick={()=>void controller.applyProviderPreset(preset.presetId)}>Use this starting point</Button><a href={preset.documentationUrl} target="_blank" rel="noreferrer" className="self-center text-small underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-accent">Export documentation</a></div></li>)}</ul><p className="text-small text-muted">Applying a template clears every current confirmation. Generic mapping remains available below.</p></details>
  </section>;
}
