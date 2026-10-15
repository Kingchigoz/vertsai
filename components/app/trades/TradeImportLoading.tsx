import { SkeletonLine } from "@/components/ui/FormSkeleton";

/*
 * Import trades while it arrives: the import page's own header (TradeImportEntry), element for
 * element, with placeholders for the source picker and the steps beneath. Drawn by Trades'
 * loading boundary, which is what shows on the way to the importer (it has no boundary of its
 * own). Presentation only: nothing here belongs to the importer.
 */
/* The importer's input box (components/app/import/ImportFields inputClass), copied: that module uses hooks, so a server frame cannot import it. */
const SOURCE_BOX = "min-h-11 w-full min-w-0 rounded-xl border border-line-strong bg-bg/60 px-3.5 py-2.5 text-small";

export function TradeImportLoading({ workerEnabled }: { workerEnabled: boolean }) {
  return (
    <div className="w-full min-w-0 max-w-[76rem] space-y-8 pt-12 pb-20 lg:pt-14">
      <span role="status" aria-live="polite" className="sr-only">
        Loading the importer…
      </span>
      <header aria-hidden="true" className="flex flex-wrap items-end justify-between gap-x-10 gap-y-4">
        <div className="min-w-0">
          <p className="label text-muted">
            Trades<span className="text-faint mx-2">›</span>Import
          </p>
          <h1 className="mt-5 text-[clamp(1.875rem,3.4vw,2.75rem)] leading-[1.04] font-semibold tracking-[-0.035em]">Import trades</h1>
          <p className="text-muted mt-4 max-w-xl text-[1rem] leading-relaxed">Save a CSV, review its meanings, then approve a current preview.</p>
        </div>
        {/* The source picker's own box and, as on the page, the note shown while background processing is not deployed: the header aligns its columns at the bottom, so the heading lands where the page puts it. */}
        <div className="w-full max-w-xs space-y-3 sm:w-72">
          <span className="block min-w-0 space-y-2">
            <span className="text-text block text-small font-medium">Source</span>
            <span className={`${SOURCE_BOX} block`} />
          </span>
          {workerEnabled ? null : (
            <p className="text-faint flex items-start gap-2 text-[0.75rem] leading-snug">
              <span className="bg-caution mt-1 size-1.5 shrink-0 rounded-full" />
              Background processing is unavailable until its worker is deployed. Explicit continuation remains available.
            </p>
          )}
        </div>
      </header>
      <div aria-hidden="true" className="space-y-4 motion-safe:animate-pulse">
        <SkeletonLine className="h-48 w-full rounded-[1.25rem]" />
        <SkeletonLine className="h-32 w-full rounded-[1.25rem]" />
      </div>
    </div>
  );
}
