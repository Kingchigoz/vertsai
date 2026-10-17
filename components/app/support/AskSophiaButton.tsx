import Link from "next/link";
import { LifeBuoy } from "lucide-react";

import { ASK_SOPHIA } from "@/lib/support/copy";

/** SUP-001: the small support button. Rendered only inside the signed-in /app shell. */
export function AskSophiaButton() {
  return (
    <Link
      href="/app/support"
      className="bg-surface border-line-strong text-text hover:bg-surface-raised fixed right-4 bottom-20 z-40 inline-flex h-10 items-center gap-2 rounded-full border px-4 text-small font-medium shadow-sm transition-colors lg:bottom-6"
    >
      <LifeBuoy className="size-4" aria-hidden="true" />
      {ASK_SOPHIA}
    </Link>
  );
}
