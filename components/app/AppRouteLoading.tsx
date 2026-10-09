import { AppPage } from "@/components/layout/AppPage";
import { SectionLabel } from "@/components/ui/SectionLabel";
import { SkeletonLine } from "@/components/ui/FormSkeleton";
import { cn } from "@/lib/cn";

/**
 * Static loading compositions for the primary authenticated destinations.
 *
 * These deliberately contain no account, user, trade, or preference data. A route may
 * therefore prefetch its composition without doing authenticated work, while the real page
 * remains responsible for session verification, ownership checks, and every Firestore read.
 * Each composition follows the current page's footprint so the resolved content replaces it
 * instead of arriving as a second, unrelated layout.
 */

function LoadingRegion({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div data-route-loading={label} role="status" aria-live="polite" className={className}>
      <span className="sr-only">Loading {label}…</span>
      <div aria-hidden="true" className="motion-safe:animate-pulse">
        {children}
      </div>
    </div>
  );
}

function PageHeading({
  label,
  title = label,
  width = "max-w-xl",
  action,
}: {
  label: string;
  title?: string;
  width?: string;
  action?: boolean;
}) {
  return (
    <header className="pt-12 pb-8 lg:pt-14">
      <SectionLabel as="p">{label}</SectionLabel>
      <div className="mt-5 flex flex-wrap items-start justify-between gap-x-8 gap-y-5">
        <div className={width}>
          <h1 className="text-[clamp(1.75rem,3.2vw,2.5rem)] leading-[1.05] font-semibold tracking-[-0.03em]">
            {title}
          </h1>
          <SkeletonLine className="mt-4 h-3 w-full" />
          <SkeletonLine className="mt-2 h-3 w-4/5" />
        </div>
        {action ? <SkeletonLine className="h-11 w-36 rounded-xl" /> : null}
      </div>
    </header>
  );
}

function Panel({ className, children }: { className?: string; children?: React.ReactNode }) {
  return (
    <div className={cn("border-line bg-surface/40 rounded-2xl border p-6", className)}>
      {children}
    </div>
  );
}

function PanelHeading({ width = "w-32" }: { width?: string }) {
  return (
    <>
      <SkeletonLine className="h-3 w-16" />
      <SkeletonLine className={cn("mt-5 h-5", width)} />
    </>
  );
}

export function HomeLoading() {
  /* In Home's own AppPage frame, so a large monitor does not watch the page widen when it arrives. */
  return (
    <AppPage>
    <LoadingRegion label="Home" className="pb-4">
      <header className="bg-hero-ground border-line relative mt-6 overflow-hidden rounded-2xl border px-6 py-10 sm:px-10 sm:py-12">
        <SectionLabel as="p" tone="accent">
          Discipline today. A better tomorrow.
        </SectionLabel>
        <SkeletonLine className="mt-6 h-9 w-full max-w-sm" />
        <SkeletonLine className="mt-5 h-3 w-full max-w-lg" />
        <SkeletonLine className="mt-2 h-3 w-full max-w-md" />
        <div className="mt-8 flex gap-3">
          <SkeletonLine className="h-12 w-36 rounded-xl" />
          <SkeletonLine className="h-12 w-28 rounded-xl" />
        </div>
      </header>

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="flex flex-col gap-4 lg:col-span-8">
          <Panel className="min-h-64">
            <PanelHeading width="w-36" />
            <div className="border-line mt-8 grid grid-cols-4 gap-4 border-b pb-3">
              {["w-16", "w-20", "w-14", "w-12"].map((width) => (
                <SkeletonLine key={width} className={cn("h-3", width)} />
              ))}
            </div>
            {[0, 1, 2].map((row) => (
              <div key={row} className="border-line grid grid-cols-4 gap-4 border-b py-4">
                <SkeletonLine className="h-3 w-20" />
                <SkeletonLine className="h-3 w-16" />
                <SkeletonLine className="h-3 w-12" />
                <SkeletonLine className="h-3 w-14" />
              </div>
            ))}
          </Panel>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Panel className="min-h-56"><PanelHeading /></Panel>
            <Panel className="min-h-56"><PanelHeading /></Panel>
          </div>
        </div>
        <div className="flex flex-col gap-4 lg:col-span-4">
          {["w-28", "w-40", "w-32"].map((width) => (
            <Panel key={width} className="min-h-40"><PanelHeading width={width} /></Panel>
          ))}
        </div>
      </div>
    </LoadingRegion>
    </AppPage>
  );
}

export function AccountsLoading() {
  return (
    <LoadingRegion label="Accounts" className="mx-auto w-full max-w-4xl">
      <PageHeading label="Accounts" action />
      <div className="border-line mb-8 flex flex-wrap gap-3 border-y py-4">
        <SkeletonLine className="h-10 w-40 rounded-xl" />
        <SkeletonLine className="h-10 w-36 rounded-xl" />
      </div>
      <div className="space-y-3">
        {[0, 1, 2].map((row) => (
          <Panel key={row} className="flex items-center justify-between gap-6 px-5 py-5 sm:px-6">
            <div className="min-w-0 flex-1">
              <SkeletonLine className="h-5 w-44" />
              <SkeletonLine className="mt-3 h-3 w-56 max-w-full" />
            </div>
            <div className="hidden gap-8 sm:flex">
              <SkeletonLine className="h-7 w-20" />
              <SkeletonLine className="h-7 w-16" />
            </div>
          </Panel>
        ))}
      </div>
    </LoadingRegion>
  );
}

export function TradesLoading() {
  return (
    <LoadingRegion label="Trades" className="mx-auto w-full max-w-[1200px] pb-4">
      <PageHeading label="Trades" action />
      <div className="border-line flex flex-wrap gap-3 border-y py-4">
        {["w-44", "w-36", "w-32", "w-36"].map((width, index) => (
          <SkeletonLine key={`${width}-${index}`} className={cn("h-10 rounded-xl", width)} />
        ))}
      </div>
      <div className="border-line bg-surface/30 mt-8 overflow-hidden rounded-2xl border">
        <div className="border-line grid grid-cols-[1.2fr_1fr_0.8fr_0.8fr] gap-5 border-b px-5 py-4 sm:grid-cols-[1.2fr_1fr_1fr_0.8fr_0.8fr]">
          {["w-16", "w-20", "w-14", "w-12", "w-14"].map((width, index) => (
            <SkeletonLine
              key={`${width}-${index}`}
              className={cn("h-3", width, index === 2 && "hidden sm:block")}
            />
          ))}
        </div>
        {[0, 1, 2, 3, 4].map((row) => (
          <div key={row} className="border-line grid grid-cols-[1.2fr_1fr_0.8fr_0.8fr] gap-5 border-b px-5 py-5 last:border-b-0 sm:grid-cols-[1.2fr_1fr_1fr_0.8fr_0.8fr]">
            <SkeletonLine className="h-4 w-20" />
            <SkeletonLine className="h-4 w-24" />
            <SkeletonLine className="hidden h-4 w-20 sm:block" />
            <SkeletonLine className="h-4 w-14" />
            <SkeletonLine className="h-4 w-16" />
          </div>
        ))}
      </div>
    </LoadingRegion>
  );
}

/**
 * A setup, a new setup or a setup's edit form, while it is being read.
 *
 * The Playbook list itself draws its own header or first-run while it loads
 * (PlaybookEntryLoading); these three keep this quieter frame: a heading and the line under
 * it, nothing more. No account chooser — the Playbook is the trader's own, never an
 * account's — and nothing below, because what is below depends on the setup.
 */
export function PlaybookLoading() {
  return (
    <LoadingRegion label="Playbook" className="flex flex-col gap-6 pt-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-text text-[2rem] leading-tight font-semibold tracking-[-0.02em]">
            Playbook
          </h1>
          <SkeletonLine className="mt-3 h-3 w-64 max-w-full" />
        </div>
      </header>
    </LoadingRegion>
  );
}

export function CoachLoading() {
  return (
    <LoadingRegion label="Vertsai Coach" className="relative xl:-mb-24 xl:h-dvh">
      <div className="relative mx-auto grid w-full max-w-[1340px] gap-8 pt-6 pb-10 xl:h-full xl:grid-cols-[minmax(0,1fr)_13rem] xl:gap-14 xl:pb-4">
        <div className="flex min-h-0 min-w-0 flex-col">
          <header className="shrink-0 text-center">
            <p className="label text-faint">Welcome to</p>
            <h1 className="mt-2 text-[clamp(2rem,3.6vw+0.5rem,3.75rem)] leading-[1.02] font-bold tracking-[-0.035em]">
              Vertsai <span className="text-accent">Coach</span>
            </h1>
            <SkeletonLine className="mx-auto mt-4 h-3 w-full max-w-sm" />
            <SkeletonLine className="mx-auto mt-2 h-3 w-full max-w-md" />
          </header>
          <div className="mx-auto mt-6 flex min-h-0 w-full max-w-[58rem] flex-1 flex-col">
            <div className="flex flex-col items-center justify-center gap-6 sm:flex-row sm:items-stretch xl:min-h-0 xl:flex-1">
              {[0, 1].map((card) => (
                <div key={card} className="border-line-strong bg-surface/50 aspect-[454/525] w-full rounded-3xl border sm:max-w-[28rem] sm:flex-1" />
              ))}
            </div>
            <SkeletonLine className="mx-auto mt-6 h-12 w-full max-w-[42rem] rounded-xl" />
            <SkeletonLine className="mx-auto mt-5 h-14 w-full max-w-[21rem] rounded-xl" />
          </div>
        </div>
        <aside className="hidden min-w-0 xl:block xl:pt-4">
          <SkeletonLine className="h-8 w-40" />
          <SkeletonLine className="mt-3 h-8 w-32" />
          <SkeletonLine className="mt-3 h-8 w-36" />
          <div className="mt-12 space-y-6">
            {[0, 1, 2, 3, 4, 5].map((line) => (
              <SkeletonLine key={line} className="h-4 w-full" />
            ))}
          </div>
        </aside>
      </div>
    </LoadingRegion>
  );
}
