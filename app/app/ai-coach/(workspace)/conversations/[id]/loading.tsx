import { ConversationSkeleton } from "@/components/app/coach/room/ConversationSkeleton";

/** A conversation while it opens: its header, a thread and the composer, in their places. */
export default function ConversationLoading() {
  return <ConversationSkeleton />;
}
