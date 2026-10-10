/*
 * A conversation's columns: the thread, and from 1400px what the coach is looking at beside it.
 * The two stand together as one centred group rather than at opposite edges of the room, so on
 * a wide screen the context reads as part of the conversation, not a panel across the page.
 */
export const CONVERSATION_COLUMNS =
  "min-[1400px]:grid min-[1400px]:grid-cols-[minmax(0,44rem)_19rem] min-[1400px]:justify-center min-[1400px]:gap-x-12 2xl:grid-cols-[minmax(0,44rem)_21rem] 2xl:gap-x-16";

/**
 * A conversation while it opens: the header band, a few turns of a thread in their real
 * places (the coach's on the left by a face, the trader's on the right), the composer at
 * the foot and, from 1400px, the context column. Nothing in it is interactive.
 */
export function ConversationSkeleton() {
  const bar = "bg-surface-raised block rounded-md motion-safe:animate-pulse";
  return (
    <div data-route-loading="Conversation" role="status" aria-live="polite" className={CONVERSATION_COLUMNS}>
      <span className="sr-only">Loading…</span>
      <div aria-hidden="true" className="flex min-h-[calc(100dvh-4rem)] flex-col lg:min-h-dvh">
        <div className="border-line -mx-5 border-b px-5 py-3 sm:-mx-10 sm:px-10 lg:mx-0 lg:px-0 lg:pt-8 lg:pb-4">
          <div className="lg:mx-auto lg:max-w-[44rem]">
            <span className={`${bar} h-5 w-56`} />
            <span className={`${bar} mt-2 h-3 w-40`} />
          </div>
        </div>
        <div className="border-line bg-surface/60 mx-auto mt-5 h-12 w-full max-w-[44rem] rounded-2xl border min-[1400px]:hidden" />
        <div className="mx-auto grid w-full max-w-[44rem] flex-1 content-start gap-7 pt-8">
          <div className="grid grid-cols-[2.25rem_minmax(0,1fr)] gap-x-3.5">
            <span className="ring-line-strong bg-surface-raised size-9 rounded-full ring-1 motion-safe:animate-pulse" />
            <span className="grid gap-2.5">
              <span className={`${bar} h-3 w-12`} />
              <span className={`${bar} h-4 w-[92%]`} />
              <span className={`${bar} h-4 w-[64%]`} />
            </span>
          </div>
        </div>
        <div className="mx-auto w-full max-w-[44rem] pt-6 pb-10">
          <div className="border-line-strong bg-surface h-14 rounded-[1.375rem] border" />
        </div>
      </div>
      <div aria-hidden="true" className="hidden pt-8 min-[1400px]:block">
        <span className={`${bar} h-3 w-28`} />
        <span className={`${bar} mt-2 h-4 w-48`} />
        <div className="mt-6 grid gap-2.5">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <span key={i} className={`${bar} h-3.5`} style={{ width: `${90 - (i % 3) * 14}%` }} />
          ))}
        </div>
      </div>
    </div>
  );
}
