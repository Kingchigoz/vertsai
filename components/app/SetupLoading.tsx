import { ArrowLeft } from "lucide-react";

import { SECTION_WIDTH } from "@/components/app/PlaybookParts";
import { glass } from "@/components/app/trades/glass";
import { AppPage } from "@/components/layout/AppPage";
import { SkeletonField, SkeletonLine } from "@/components/ui/FormSkeleton";
import { cn } from "@/lib/cn";

/*
 * A setup's page and its form while they arrive (redesign 4v, 2026-10-14): each in its page's own
 * frame (AppPage, the Playbook's column, the back link, the heading where the page has it), with
 * placeholders where its content will be and nothing that depends on the setup. Before these, all
 * three loaded behind the Playbook list's frame, whose "Playbook" heading none of them has.
 */

function Back({ label }: { label: string }) {
  return (
    <p className="text-muted inline-flex items-center gap-1.5 text-small">
      <ArrowLeft className="size-4" aria-hidden="true" />
      {label}
    </p>
  );
}

/** SetupView: the back link, the name and its actions, then the result beside the rules. */
export function SetupPageLoading() {
  return (
    <AppPage className="pb-10">
      <div className={SECTION_WIDTH}>
        <div data-route-loading="Playbook" className="pt-6 pb-16">
          <span role="status" aria-live="polite" className="sr-only">
            Loading the setup…
          </span>
          <Back label="Playbook" />
          <div aria-hidden="true" className="motion-safe:animate-pulse">
            <div className="mt-4 flex flex-wrap items-start justify-between gap-x-8 gap-y-4">
              <div className="min-w-0">
                <span className="relative block text-[clamp(1.75rem,2.8vw,2.375rem)] leading-[1.1] font-semibold">
                  <span className="invisible">Opening range breakout</span>
                  <span className="bg-surface absolute inset-y-1 left-0 w-[min(28rem,80vw)] rounded-md" />
                </span>
                <SkeletonLine className="mt-3 h-4 w-64 max-w-full" />
              </div>
              <div className="flex items-center gap-2">
                <span className="border-line-strong size-11 rounded-full border" />
                <span className="border-line-strong size-11 rounded-full border" />
                <span className="bg-surface h-11 w-32 rounded-full" />
              </div>
            </div>
            <div className="mt-8 grid gap-4 xl:grid-cols-12 xl:gap-5">
              <div className={cn(glass.tile, "h-80 xl:col-span-7")} />
              <div className={cn(glass.tile, "h-80 xl:col-span-5")} />
            </div>
          </div>
        </div>
      </div>
    </AppPage>
  );
}

/** SetupForm: the back link, its heading and line, then its first fields. */
export function SetupFormLoading({ editing }: { editing: boolean }) {
  return (
    <AppPage>
      <div data-route-loading="Playbook" className="pt-6">
        <span role="status" aria-live="polite" className="sr-only">
          Loading the setup form…
        </span>
        <Back label={editing ? "Setup" : "Playbook"} />
        <h1 className="mt-4 text-[clamp(1.75rem,2.8vw,2.375rem)] leading-[1.1] font-semibold tracking-[-0.03em]">{editing ? "Edit setup" : "New setup"}</h1>
        <p className="text-muted mt-2 text-[0.9375rem]">
          {editing ? "Change what you need. Its trades and results stay as they are." : "Name it, write down its rules, and tag trades with it to see how it does."}
        </p>
        <div aria-hidden="true" className="mt-8 grid max-w-3xl gap-6 motion-safe:animate-pulse">
          <SkeletonField label="w-16" />
          <div className="grid gap-6 sm:grid-cols-2">
            <SkeletonField label="w-20" />
            <SkeletonField label="w-24" />
          </div>
          <SkeletonField label="w-28" />
        </div>
      </div>
    </AppPage>
  );
}
