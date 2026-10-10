import Link from "next/link";

/**
 * A conversation that isn't there: deleted, or never this trader's.
 *
 * Laid out on a conversation's own columns (the thread, and from 1400px the context beside
 * it, here left empty), so the title stands exactly where a conversation's title would.
 */
export default function ConversationNotFound() {
  return (
    <div className="min-[1400px]:grid min-[1400px]:grid-cols-[minmax(0,1fr)_19rem] min-[1400px]:gap-x-10 2xl:grid-cols-[minmax(0,1fr)_21rem] 2xl:gap-x-14">
      <div className="mx-auto w-full max-w-[44rem] pt-10 pb-24 lg:pt-8">
        <h1 className="text-[1.5rem] font-semibold tracking-[-0.02em]">This conversation isn&apos;t here</h1>
        <p className="text-muted mt-2 text-body">It may have been deleted. Your other conversations are in the list.</p>
        <Link
          href="/app/ai-coach"
          className="bg-accent text-on-accent focus-visible:ring-accent/60 mt-6 inline-flex h-10 items-center rounded-full px-5 text-small font-medium focus-visible:ring-2 focus-visible:outline-none"
        >
          Back to Coach
        </Link>
      </div>
    </div>
  );
}
