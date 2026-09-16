import { SectionLabel } from "@/components/ui/SectionLabel";
import { SkeletonActions, SkeletonLine } from "@/components/ui/FormSkeleton";

/**
 * Starting something, while the accounts are still arriving.
 *
 * The header is real, word for word, because every word of it is fixed on this route — the
 * trader sees the page they asked for rather than a grey approximation of it. What is stood
 * in for is only the part that genuinely depends on a read: which accounts they may scope to.
 */
export default function LoadingStartDevelopment() {
  return (
    <div className="mx-auto w-full max-w-[72rem] pb-24" role="status" aria-live="polite">
      <span className="sr-only">Opening…</span>

      <header className="pt-12 lg:pt-14">
        <SectionLabel as="p">Development</SectionLabel>
        <h1 className="mt-5 max-w-[20ch] text-[clamp(1.75rem,3.2vw,2.5rem)] leading-[1.05] font-light tracking-[-0.032em] text-balance">
          Start something.
        </h1>
        <p className="text-muted mt-6 max-w-[54ch] text-body">
          One thing, chosen by you, from today. Vertsai will mark the day so what happens
          afterwards can be weighed against what came before.
        </p>
      </header>

      <div
        className="border-line mt-12 max-w-[46rem] border-t pt-12 motion-safe:animate-pulse"
        aria-hidden="true"
      >
        <SkeletonLine className="h-6 w-56" />
        <SkeletonLine className="mt-4 h-3 w-full max-w-[28rem]" />
        <div className="border-line bg-surface/40 mt-6 h-[5.5rem] w-full rounded-xl border" />

        <div className="border-line mt-12 border-t pt-12">
          <SkeletonLine className="h-6 w-72" />
          <SkeletonLine className="mt-4 h-3 w-full max-w-[30rem]" />
          <div className="mt-8 grid gap-2 sm:grid-cols-2">
            {[0, 1, 2, 3, 4, 5].map((cell) => (
              <div key={cell} className="border-line h-[3.75rem] rounded-xl border" />
            ))}
          </div>
        </div>

        <SkeletonActions />
      </div>
    </div>
  );
}
