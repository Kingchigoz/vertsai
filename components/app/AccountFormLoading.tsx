import { ArrowLeft } from "lucide-react";

import { SkeletonField, SkeletonLine } from "@/components/ui/FormSkeleton";
import { AppPage } from "@/components/layout/AppPage";

/*
 * Add account and Edit account while they arrive: the same frame as the form (AppPage, the
 * back link, the heading, the form column beside its summary from xl), with placeholders
 * where the groups will be, and no mountain, like the page. The heading is passed in because
 * both routes know it before anything is read.
 */
export function AccountFormLoading({ title, back }: { title: string; back: string }) {
  return (
    <AppPage className="py-6">
      <section data-route-loading="Account form" className="relative pt-2" role="status" aria-live="polite">
        <span className="sr-only">Loading the account form…</span>
        {/* The form's own back link and heading, element for element (AccountForm), so the heading lands where it already is. */}
        <span className="text-muted inline-flex items-center gap-1.5 text-small" aria-hidden="true">
          <ArrowLeft className="size-4 shrink-0" />
          {back}
        </span>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <h1 className="text-[clamp(1.75rem,2.8vw,2.375rem)] leading-[1.1] font-semibold tracking-[-0.03em]">{title}</h1>
        </div>
        <SkeletonLine className="mt-3 h-4 w-full max-w-[28rem]" />

        <div className="mt-8 grid gap-10 motion-safe:animate-pulse xl:grid-cols-[minmax(0,46rem)_minmax(18rem,22rem)] xl:justify-start xl:gap-x-16">
          <div className="flex min-w-0 flex-col gap-10">
            {[
              ["w-40", 2],
              ["w-32", 2],
              ["w-24", 1],
            ].map(([heading, fields], i) => (
              <div key={i} className="border-line border-t pt-6">
                <SkeletonLine className={`h-4 ${heading}`} />
                <div className="mt-5 grid gap-5 sm:grid-cols-2">
                  {Array.from({ length: fields as number }, (_, j) => (
                    <SkeletonField key={j} label={j ? "w-20" : "w-24"} />
                  ))}
                </div>
              </div>
            ))}
          </div>
          <div aria-hidden="true" className="border-line bg-surface/40 hidden h-64 rounded-2xl border xl:block" />
        </div>
      </section>
    </AppPage>
  );
}
