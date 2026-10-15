"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Menu, X } from "lucide-react";

import { Logo } from "@/components/brand/Logo";
import { APP_NAV, isActiveRoute, navHref } from "@/lib/navigation";
import { cn } from "@/lib/cn";

/**
 * Below `lg` the rail becomes a drawer. Handles the three things a drawer has to
 * get right: close on Escape, keep focus inside while open, and restore focus to
 * the trigger on close.
 *
 * Like the desktop rail, the drawer ends on Settings (the last section in APP_NAV). Who is
 * signed in, their email and signing out live inside Settings rather than in the menu.
 */
export function MobileNav() {
  const pathname = usePathname();
  /*
   * On the Trades list and on Calendar, that section's own link keeps the account in the address
   * (each read by its own page's rule); every other link is the section's own address (lib/navigation navHref).
   */
  const accountParams = useSearchParams().getAll("account");
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;

    const panel = panelRef.current;
    const focusableSelector = 'a[href], button:not(:disabled)';
    panel?.querySelector<HTMLElement>(focusableSelector)?.focus();

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
        return;
      }

      if (event.key !== "Tab" || !panel) return;

      const focusable = panel.querySelectorAll<HTMLElement>(focusableSelector);
      if (focusable.length === 0) return;

      const first = focusable[0];
      const last = focusable[focusable.length - 1];

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", onKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [open]);

  return (
    <>
      <header className="border-line bg-bg sticky top-0 z-30 flex h-16 items-center justify-between border-b px-5 lg:hidden">
        <Link href="/app" aria-label="Vertsai home">
          <Logo variant="horizontal" theme="follow" className="h-6 w-auto" priority />
        </Link>

        <button
          ref={triggerRef}
          type="button"
          onClick={() => setOpen(true)}
          aria-expanded={open}
          aria-controls={panelId}
          aria-label="Open navigation"
          className="text-muted hover:text-text -mr-2 p-2 transition-colors duration-150"
        >
          <Menu className="size-5" strokeWidth={1.5} aria-hidden="true" />
        </button>
      </header>

      {open ? (
        <div className="fixed inset-0 z-40 lg:hidden">
          <button
            type="button"
            tabIndex={-1}
            aria-hidden="true"
            onClick={() => {
              setOpen(false);
              triggerRef.current?.focus();
            }}
            className="bg-bg/80 absolute inset-0 w-full cursor-default"
          />

          <div
            ref={panelRef}
            id={panelId}
            role="dialog"
            aria-modal="true"
            aria-label="Sections"
            className="bg-bg border-line absolute inset-y-0 left-0 flex w-[280px] max-w-[85vw] flex-col overflow-y-auto overscroll-contain border-r pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)]"
          >
            <div className="flex h-16 shrink-0 items-center justify-between px-5">
              <Logo variant="horizontal" theme="follow" className="h-6 w-auto" />
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  triggerRef.current?.focus();
                }}
                aria-label="Close navigation"
                className="text-muted hover:text-text -mr-2 p-2 transition-colors duration-150"
              >
                <X className="size-5" strokeWidth={1.5} aria-hidden="true" />
              </button>
            </div>

            <nav aria-label="Sections" className="flex-1 px-4 py-4">
              <ul className="space-y-0.5">
                {APP_NAV.map((item) => {
                  const active = isActiveRoute(pathname, item.href);
                  const Icon = item.icon;

                  return (
                    <li key={item.href}>
                      <Link
                        href={navHref(item, pathname, accountParams)}
                        onClick={() => setOpen(false)}
                        aria-current={active ? "page" : undefined}
                        className={cn(
                          "flex items-center gap-3 rounded-lg px-3 py-2.5 text-small transition-colors duration-150",
                          active ? "bg-surface text-text" : "text-muted",
                        )}
                      >
                        <Icon
                          className={cn(
                            "size-[18px] shrink-0",
                            active ? "text-accent" : "text-faint",
                          )}
                          strokeWidth={1.5}
                          aria-hidden="true"
                        />
                        {item.label}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </nav>
          </div>
        </div>
      ) : null}
    </>
  );
}
