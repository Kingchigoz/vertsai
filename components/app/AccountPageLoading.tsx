import { ChevronRight } from "lucide-react";

import { WorkspaceBackdrop } from "@/components/app/WorkspaceMountain";
import { AppPage } from "@/components/layout/AppPage";
import { cn } from "@/lib/cn";
import type { Theme } from "@/lib/theme";

import styles from "./AccountPro.module.css";

/*
 * An account while it arrives: the account page's own frame (AccountPro), element for element
 * where it matters (the breadcrumb, the cockpit's two columns and its cards), with placeholders
 * where the name, the balance, the chart and the standing will be. Nothing here is the trader's:
 * no name, no figure. Under the workspace mountain like the page (none without a readable theme
 * cookie, rather than a guessed one).
 */
export function AccountPageLoading({ theme }: { theme: Theme | null }) {
  const bar = "bg-surface-raised block rounded-md";
  return (
    <WorkspaceBackdrop theme={theme}>
      <div data-route-loading="Account" className="-mx-5 -mb-24 px-5 sm:-mx-10 sm:px-6">
        <AppPage className="flex flex-col gap-5 pt-6 pb-28 lg:pt-8">
          <span role="status" aria-live="polite" className="sr-only">
            Loading the account…
          </span>
          <header aria-hidden="true" className="flex items-center justify-between gap-4">
            <p className="text-faint flex min-w-0 items-center gap-1.5 text-small leading-none">
              Accounts
              <ChevronRight className="size-3.5 max-sm:hidden" strokeWidth={2} />
              <span className={cn(bar, "h-3 w-40 max-sm:hidden")} />
            </p>
            <span className="border-line block size-8 shrink-0 rounded-lg border" />
          </header>

          <div aria-hidden="true" className="grid gap-5 motion-safe:animate-pulse xl:grid-cols-[minmax(0,1.65fr)_minmax(21rem,1fr)]">
            <section className={cn(styles.card, "flex flex-col p-6 sm:p-8")}>
              <span className={cn(bar, "h-7 w-64 max-w-full sm:h-8")} />
              <span className={cn(bar, "mt-3 h-4 w-48")} />
              <span className={cn(bar, "mt-5 h-8 w-56 rounded-lg")} />
              <span className={cn(bar, "mt-8 h-3 w-28")} />
              <span className={cn(bar, "mt-3 h-12 w-80 max-w-full")} />
              <span className={cn(bar, "mt-3 h-4 w-60 max-w-full")} />
              <span className={cn(bar, "mt-6 min-h-[16rem] flex-1 rounded-xl xl:min-h-[19rem]")} />
            </section>
            <div className="grid content-start gap-5 md:grid-cols-2 xl:grid-cols-1">
              <section className={cn(styles.card, "h-[25rem]")} />
              <section className={cn(styles.card, "h-28")} />
            </div>
          </div>
        </AppPage>
      </div>
    </WorkspaceBackdrop>
  );
}
