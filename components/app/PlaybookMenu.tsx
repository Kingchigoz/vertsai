"use client";

import Link from "next/link";
import { useFormStatus } from "react-dom";
import { ChevronDown, MoreHorizontal } from "lucide-react";

import { Dropdown } from "@/components/ui/Dropdown";
import { cn } from "@/lib/cn";

const PANEL =
  "border-line bg-surface absolute right-0 z-30 mt-1.5 min-w-[12.5rem] rounded-xl border p-1 shadow-[0_16px_40px_-18px_rgb(0_0_0/0.55)]";
const ITEM =
  "text-muted hover:text-text hover:bg-surface-raised focus-visible:bg-surface-raised focus-visible:text-text flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-small transition-colors duration-150 max-sm:min-h-11";

/**
 * Arrow keys for a menu built on the shared Dropdown.
 *
 * The Dropdown already opens on Enter or Space, closes on Escape or an outside press, and
 * returns focus to its trigger. What a menu adds is movement: ArrowDown from the trigger
 * opens it and lands on the first item, ArrowUp on the last, and inside it the arrows,
 * Home and End walk the items. Kept here rather than in the shared control, so nothing
 * else that uses a Dropdown changes behaviour.
 */
function onMenuKeys(event: React.KeyboardEvent<HTMLDivElement>) {
  const keys = ["ArrowDown", "ArrowUp", "Home", "End"];
  if (!keys.includes(event.key)) return;

  const holder = event.currentTarget;
  const items = () => [...holder.querySelectorAll<HTMLElement>('[role^="menuitem"]')];
  const current = items();
  const index = current.indexOf(document.activeElement as HTMLElement);

  if (current.length === 0) {
    // Closed: open from the trigger, then land on the first or last item.
    const trigger = holder.querySelector<HTMLButtonElement>("button[aria-haspopup]");
    if (!trigger || document.activeElement !== trigger || (event.key !== "ArrowDown" && event.key !== "ArrowUp")) return;
    event.preventDefault();
    trigger.click();
    const last = event.key === "ArrowUp";
    requestAnimationFrame(() => {
      const opened = items();
      (last ? opened.at(-1) : opened[0])?.focus();
    });
    return;
  }

  event.preventDefault();
  const next =
    event.key === "Home"
      ? 0
      : event.key === "End"
        ? current.length - 1
        : index === -1
          ? event.key === "ArrowUp" ? current.length - 1 : 0
          : (index + (event.key === "ArrowDown" ? 1 : -1) + current.length) % current.length;
  current[next]?.focus();
}

/**
 * A setup's secondary actions: the ⋯ beside View.
 *
 * Mark inactive posts to the same server action the setup page uses. Delete is a link to
 * the setup's own delete section, because it asks the trader to type the setup's name.
 */
export function SetupActionsMenu({
  setupId,
  setupName,
  archived,
  statusAction,
  overlay = false,
}: {
  setupId: string;
  setupName: string;
  archived: boolean;
  statusAction: (formData: FormData) => Promise<void>;
  /** Set over a card's screenshot, beside the star: the same frosted square, the same size. */
  overlay?: boolean;
}) {
  return (
    <div onKeyDown={onMenuKeys}>
      <Dropdown
        label={`More actions for ${setupName}`}
        trigger={<MoreHorizontal className="size-4" strokeWidth={1.75} aria-hidden="true" />}
        triggerClassName={
          overlay
            ? "bg-surface/80 border-line text-muted hover:text-text flex size-[2.375rem] items-center justify-center rounded-lg border backdrop-blur-sm transition-colors duration-150 active:translate-y-px max-sm:size-[2.875rem]"
            : "border-line-strong text-muted hover:text-text hover:bg-surface-raised flex size-9 items-center justify-center rounded-lg border transition-colors duration-150 active:translate-y-px max-sm:size-11"
        }
        panelClassName={PANEL}
      >
        <div role="menu" aria-label={`Actions for ${setupName}`}>
          <Link href={`/app/playbook/${setupId}`} role="menuitem" data-dismiss className={ITEM}>
            Open setup
          </Link>
          <Link href={`/app/playbook/${setupId}/edit`} role="menuitem" data-dismiss className={ITEM}>
            Edit setup
          </Link>
          <form action={statusAction}>
            <input type="hidden" name="setupId" value={setupId} />
            <input type="hidden" name="status" value={archived ? "active" : "archived"} />
            <StatusButton archived={archived} />
          </form>
          <div role="separator" className="bg-line my-1 h-px" />
          <Link
            href={`/app/playbook/${setupId}#remove`}
            role="menuitem"
            data-dismiss
            className={cn(ITEM, "hover:text-error focus-visible:text-error")}
          >
            Delete…
          </Link>
        </div>
      </Dropdown>
    </div>
  );
}

function StatusButton({ archived }: { archived: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" role="menuitem" data-dismiss disabled={pending} className={ITEM}>
      {pending ? "Saving…" : archived ? "Mark active" : "Mark inactive"}
    </button>
  );
}

/**
 * One filter or sort control: a labelled button whose panel is a list of links.
 *
 * Links rather than state, so a filtered Playbook is a URL that can be reloaded, shared
 * and gone back to, exactly like the Calendar's month.
 */
export function FilterMenu({
  label,
  current,
  options,
  icon,
  align = "left",
}: {
  label: string;
  current: string;
  options: { label: string; href: string; active: boolean }[];
  icon?: React.ReactNode;
  align?: "left" | "right";
}) {
  return (
    <div onKeyDown={onMenuKeys} className="min-w-0">
      <Dropdown
        label={`${label}: ${current}`}
        className="w-full"
        trigger={
          <>
            {icon}
            <span className="min-w-0 flex-1 truncate text-left">{current}</span>
            <ChevronDown className="text-faint size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          </>
        }
        triggerClassName="border-line bg-surface text-text hover:border-line-strong flex h-10 w-full min-w-0 items-center justify-between gap-2 rounded-lg border px-3.5 text-small whitespace-nowrap transition-colors duration-150 max-sm:h-11"
        panelClassName={cn(PANEL, "max-h-80 w-max max-w-[min(18rem,calc(100vw-2.5rem))] overflow-y-auto", align === "left" ? "right-auto left-0" : "")}
      >
        <div role="menu" aria-label={label}>
          {options.map((option) => (
            <Link
              key={option.href}
              href={option.href}
              scroll={false}
              role="menuitemradio"
              aria-checked={option.active}
              data-dismiss
              className={cn(ITEM, option.active && "text-text bg-surface-raised")}
            >
              {option.label}
            </Link>
          ))}
        </div>
      </Dropdown>
    </div>
  );
}
