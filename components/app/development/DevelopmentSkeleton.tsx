import { AppPage } from "@/components/layout/AppPage";

/**
 * The Development workspace's own shape, with nothing in it: the title, the focus (statement,
 * figures, the situation track) and the ledger beside it, so the page that arrives lands where this
 * stood. Drawn inside WorkspaceLoadingBackdrop by the loading boundary, so the mountain is there
 * from the first frame.
 */
export function DevelopmentSkeleton() {
  /* A slow breath, not a shimmer: the page is reading, and nothing here should look busy. */
  const bar = "bg-surface-raised block rounded-md motion-safe:animate-pulse";
  const surface = "border-line bg-surface rounded-2xl border";
  return (
    <AppPage className="py-6">
      <div aria-hidden="true" className="flex flex-col gap-6">
        <div className="min-w-0">
          <p className="text-text text-[2rem] leading-tight font-semibold tracking-[-0.02em]">Development</p>
          <span className={`${bar} mt-2 h-4 w-80 max-w-full`} />
        </div>
        <div className="grid items-start gap-6 2xl:grid-cols-[minmax(0,1fr)_26rem]">
          <div className={`${surface} @container overflow-hidden`}>
            <div className="grid @6xl:grid-cols-[minmax(0,34rem)_minmax(0,1fr)]">
              <div className="p-6 sm:p-8">
                <span className={`${bar} h-6 w-40 rounded-full`} />
                <span className={`${bar} mt-6 h-9 w-3/5`} />
                <span className={`${bar} mt-4 h-4 w-4/5`} />
                <span className={`${bar} mt-8 h-14 w-full max-w-[34rem]`} />
                <span className={`${bar} mt-8 h-10 w-52 rounded-full`} />
              </div>
              <div className="border-line border-t p-6 sm:p-8 @6xl:border-t-0 @6xl:border-l">
                <div className="flex gap-10">
                  <span className={`${bar} h-16 w-24`} />
                  <span className={`${bar} h-16 w-28`} />
                </div>
                <span className={`${bar} mt-4 h-16 w-full sm:h-20`} />
              </div>
            </div>
          </div>
          <div className={`${surface} p-6`}>
            <span className={`${bar} h-4 w-28`} />
            <span className={`${bar} mt-4 h-4 w-full`} />
            <span className={`${bar} mt-2 h-4 w-4/5`} />
            <span className={`${bar} mt-8 h-4 w-40`} />
            <span className={`${bar} mt-4 h-4 w-full`} />
          </div>
        </div>
      </div>
    </AppPage>
  );
}
