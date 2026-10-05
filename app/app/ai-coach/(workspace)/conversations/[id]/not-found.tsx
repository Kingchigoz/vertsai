import Link from "next/link";

/** A conversation that isn't there: deleted, or never this trader's. */
export default function ConversationNotFound() {
  return (
    <div className="mx-auto max-w-[44rem] pt-16 pb-24">
      <h1 className="text-[1.5rem] font-semibold tracking-[-0.02em]">This conversation isn&apos;t here</h1>
      <p className="text-muted mt-2 text-body">It may have been deleted. Your other conversations are in the list.</p>
      <Link
        href="/app/ai-coach"
        className="bg-accent text-on-accent focus-visible:ring-accent/60 mt-6 inline-flex h-10 items-center rounded-full px-5 text-small font-medium focus-visible:ring-2 focus-visible:outline-none"
      >
        Back to Coach
      </Link>
    </div>
  );
}
