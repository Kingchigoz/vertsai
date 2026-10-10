import { AppPage } from "@/components/layout/AppPage";
import { WorkspaceLoadingBackdrop } from "@/components/app/WorkspaceLoadingBackdrop";

/*
 * Starting a focus: its own shape while the trades are read for the proposal (the choices, and the
 * proposal beside them), in the shared mountain shell, so the Development workspace or first run is
 * never drawn in front of it. Cookies only, through the backdrop; nothing else is read.
 */
export default function Loading() {
  const bar = "bg-surface-raised block rounded-md motion-safe:animate-pulse";
  const surface = "border-line bg-surface rounded-2xl border";
  return (
    <WorkspaceLoadingBackdrop>
      <AppPage className="py-6">
        <span role="status" aria-live="polite" className="sr-only">Loading…</span>
        <div aria-hidden="true" className="flex flex-col gap-6">
          <div>
            <span className={`${bar} h-4 w-24`} />
            <p className="text-text mt-3 text-[2rem] leading-tight font-semibold tracking-[-0.02em]">Start a focus</p>
            <span className={`${bar} mt-2 h-4 w-72 max-w-full`} />
          </div>
          <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,30rem)] 2xl:grid-cols-[minmax(0,52rem)_minmax(0,34rem)]">
            <div className={`${surface} p-6`}>
              <span className={`${bar} h-4 w-48`} />
              <span className={`${bar} mt-6 h-14 w-full`} />
              <span className={`${bar} mt-3 h-14 w-full`} />
            </div>
            <div className={`${surface} p-6`}>
              <span className={`${bar} h-6 w-40`} />
              <span className={`${bar} mt-3 h-4 w-full`} />
              <span className={`${bar} mt-8 h-14 w-full`} />
              <span className={`${bar} mt-8 h-24 w-full`} />
              <span className={`${bar} mt-8 h-12 w-full rounded-full`} />
            </div>
          </div>
        </div>
      </AppPage>
    </WorkspaceLoadingBackdrop>
  );
}
