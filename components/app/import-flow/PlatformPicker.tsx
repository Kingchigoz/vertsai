"use client";
import { useId, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { glass } from "@/components/app/import/import-glass";
import { GROUP_LABEL, PLATFORMS, POPULAR, isKnown, platformById, searchPlatforms, type Platform } from "./platforms";

/*
 * Step 1: where the file is from. Search first, so the page looks the same with 24 platforms or
 * 900: one search box, a short dropdown of matches, and only six popular platforms as tiles.
 * Picking one shows how to export it on the right. "Not sure" goes straight to upload.
 */
export function PlatformPicker({ selected, onSelect, onContinue, onUnsure }: { selected: string | null; onSelect(id: string): void; onContinue(id: string): void; onUnsure(): void }) {
  const [query, setQuery] = useState(""), [open, setOpen] = useState(false), [active, setActive] = useState(0);
  const listId = useId(), how = useRef<HTMLElement>(null);
  const results = searchPlatforms(query);
  const current = platformById(selected) ?? platformById(POPULAR[0])!;
  const choose = (id: string, fromSearch: boolean) => {
    onSelect(id);
    if (fromSearch) { setQuery(platformById(id)?.name ?? ""); setOpen(false); }
    if (window.matchMedia("(max-width: 1023px)").matches) how.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  return <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
    <div className="min-w-0">
      <h2 className="text-[1.375rem] leading-tight font-semibold tracking-[-0.02em]">Where is this file from?</h2>
      <p className="text-muted mt-1.5 max-w-[60ch] text-[0.9375rem] leading-relaxed">Pick the platform you export from. With a prop firm, pick the platform the firm gives you, like Rithmic or Tradovate.</p>
      <div className="relative mt-5" onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(false); }}>
        <div className="bg-surface border-line-strong focus-within:border-accent flex h-14 items-center gap-3 rounded-2xl border px-4 transition-colors duration-150">
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="text-faint shrink-0"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          <input type="search" role="combobox" aria-expanded={open && !!query} aria-controls={listId} aria-autocomplete="list" autoComplete="off" value={query} placeholder="Search platforms and brokers" className="min-w-0 flex-1 bg-transparent text-[1rem] outline-none placeholder:text-faint"
            onChange={event => { setQuery(event.target.value); setActive(0); setOpen(true); }}
            onFocus={() => setOpen(true)}
            onKeyDown={event => {
              if (event.key === "ArrowDown") { setActive(i => Math.min(i + 1, results.length - 1)); event.preventDefault(); }
              if (event.key === "ArrowUp") { setActive(i => Math.max(i - 1, 0)); event.preventDefault(); }
              if (event.key === "Enter" && results[active]) { choose(results[active]!.id, true); event.preventDefault(); }
              if (event.key === "Escape") { setQuery(""); setOpen(false); }
            }} />
        </div>
        {open && query.trim() && <div id={listId} role="listbox" className="bg-surface border-line-strong absolute inset-x-0 top-[calc(100%+0.375rem)] z-20 rounded-2xl border p-1.5 shadow-[0_24px_48px_-20px_rgb(0_0_0/0.7)]">
          {results.length ? results.map((platform, i) => <button key={platform.id} type="button" role="option" aria-selected={i === active} onMouseDown={event => event.preventDefault()} onClick={() => choose(platform.id, true)} className={`flex w-full min-w-0 items-center gap-3 rounded-xl px-2.5 py-2 text-left ${i === active ? "bg-surface-raised" : "hover:bg-surface-raised"}`}>
            <Mono platform={platform} /><span className="min-w-0 flex-1 text-[0.875rem] font-medium break-words">{platform.name}</span><span className="text-faint shrink-0 text-[0.75rem]">{GROUP_LABEL[platform.group]}</span>
          </button>) : <p className="text-muted px-3 py-3 text-[0.875rem]">No platform called “{query.trim()}”. Try “Not sure where your file is from?” below.</p>}
        </div>}
      </div>
      <p className="text-faint mt-6 text-[0.8125rem] font-medium">Popular</p>
      <div className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-3">
        {POPULAR.map(id => platformById(id)!).map(platform => <button key={platform.id} type="button" aria-pressed={platform.id === current.id} onClick={() => choose(platform.id, false)}
          className={`relative flex min-h-[4.875rem] min-w-0 flex-col items-start gap-2 rounded-xl border p-3 text-left transition-colors duration-150 sm:min-h-[5.75rem] sm:p-3.5 ${platform.id === current.id ? "bg-selected border-accent/45" : "border-line hover:bg-surface"}`}>
          <Mono platform={platform} />
          <span className="text-[0.875rem] leading-snug font-medium break-words">{platform.name}</span>
          {isKnown(platform) && <span aria-label="Vertsai knows this file" className="bg-accent absolute top-3.5 right-3.5 size-[7px] rounded-full" />}
        </button>)}
      </div>
      <p className="text-faint mt-3 flex items-center gap-2 text-[0.75rem]"><span aria-hidden="true" className="bg-accent size-[7px] rounded-full" />Vertsai already knows this file, so you skip matching columns.</p>
      <button type="button" onClick={onUnsure} className="border-line-strong hover:bg-surface mt-4 flex w-full items-center gap-3.5 rounded-2xl border px-4 py-4 text-left transition-colors duration-150">
        <span aria-hidden="true" className="border-line-strong text-muted grid size-[2.125rem] shrink-0 place-items-center rounded-full border font-semibold">?</span>
        <span className="min-w-0"><span className="block font-semibold">Not sure where your file is from?</span><span className="text-muted block text-[0.8125rem]">Upload it anyway. We’ll look at its columns and tell you if we recognize it.</span></span>
        <span aria-hidden="true" className="border-muted ml-auto size-2 shrink-0 rotate-45 border-t-[1.5px] border-r-[1.5px]" />
      </button>
    </div>
    <aside ref={how} aria-live="polite" className={`${glass.tile} scroll-mt-6 p-6 lg:sticky lg:top-6`}><HowToExport platform={current} onContinue={() => onContinue(current.id)} /></aside>
  </div>;
}

function Mono({ platform }: { platform: Platform }) {
  return <span aria-hidden="true" className={`${glass.mono} text-muted grid size-[2.125rem] shrink-0 place-items-center rounded-[0.5625rem] text-[0.75rem] font-semibold`}>{platform.mono}</span>;
}

function HowToExport({ platform, onContinue }: { platform: Platform; onContinue(): void }) {
  const soon = platform.kind === "trades-only", none = platform.kind === "no-export";
  return <>
    <div className="flex items-center gap-3.5"><span aria-hidden="true" className={`${glass.mono} text-muted grid size-11 shrink-0 place-items-center rounded-xl text-[0.875rem] font-semibold`}>{platform.mono}</span><div className="min-w-0"><h2 className="text-[1.375rem] leading-tight font-semibold tracking-[-0.02em] break-words">{platform.name}</h2>{isKnown(platform) && <p className="text-muted text-[0.8125rem]">Vertsai knows this file</p>}</div></div>
    {soon ? <p className="text-muted mt-5 text-[0.9375rem] leading-relaxed">{platform.name} only exports completed trades. Vertsai can’t read those files yet. It’s coming soon.</p>
      : none ? <p className="text-caution mt-5 text-[0.9375rem] leading-relaxed">{platform.note}</p>
      : <>
        {platform.rows && <p className="bg-bg border-line text-muted mt-5 rounded-xl border px-3.5 py-3 text-[0.8125rem]"><span className="text-text font-medium">What’s in the file.</span> {platform.rows}</p>}
        <h3 className="mt-5 text-[0.9375rem] font-semibold">How to export it</h3>
        <ol className="mt-3 space-y-3">{platform.steps.map((step, i) => <li key={i} className="grid grid-cols-[1.625rem_1fr] gap-3 text-[0.9375rem]"><span aria-hidden="true" className="border-line-strong text-muted grid size-[1.625rem] place-items-center rounded-full border text-[0.75rem]">{i + 1}</span><span className="pt-0.5">{step}</span></li>)}</ol>
        {!platform.verified && <p className="text-faint mt-3 text-[0.75rem]">Steps may differ in your version.</p>}
        {platform.note && <p className="text-muted mt-3 text-[0.8125rem] leading-relaxed">{platform.note}</p>}
        <div className="mt-6"><Button type="button" variant="primary" onClick={onContinue}>I have my file</Button></div>
      </>}
  </>;
}

export { PLATFORMS };
