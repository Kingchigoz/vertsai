"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronDown } from "lucide-react";

import { PRODUCT_MENU } from "@/lib/product-menu";
import { SectionLabel } from "@/components/ui/SectionLabel";
import { cn } from "@/lib/cn";

/** Crossing the gap between the trigger and the panel shouldn't close the menu. */
const CLOSE_DELAY_MS = 120;

/**
 * The Product navigation item.
 *
 * "Product" is a real link — clicking it goes to /product. The chevron beside it is
 * a separate button that opens the panel, so pointer users get hover and keyboard
 * users get a control they can actually reach. Hover alone would make the six
 * product links unreachable without a mouse.
 */
export function ProductMenu({ className }: { className?: string }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const wrapperRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const active = pathname.startsWith("/product");

  function cancelClose() {
    if (closeTimer.current) {
      clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
  }

  function scheduleClose() {
    cancelClose();
    closeTimer.current = setTimeout(() => setOpen(false), CLOSE_DELAY_MS);
  }

  useEffect(() => cancelClose, []);

  useEffect(() => {
    if (!open) return;

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    }

    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open]);

  return (
    <div
      ref={wrapperRef}
      className={cn("relative", className)}
      onMouseEnter={() => {
        cancelClose();
        setOpen(true);
      }}
      onMouseLeave={scheduleClose}
      onBlur={(event) => {
        // Focus leaving the group entirely closes the panel.
        if (!event.currentTarget.contains(event.relatedTarget as Node)) {
          setOpen(false);
        }
      }}
    >
      <span className="flex items-center gap-1.5">
        <Link
          href="/product"
          className={cn(
            "text-[15px] font-medium transition-colors duration-150",
            active ? "text-accent" : "text-text/85 hover:text-text",
          )}
        >
          Product
        </Link>

        <button
          ref={triggerRef}
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          aria-haspopup="true"
          aria-controls={panelId}
          aria-label={open ? "Hide product menu" : "Show product menu"}
          className={cn(
            "-m-1 p-1 transition-colors duration-150",
            active ? "text-accent" : "text-muted hover:text-text",
          )}
        >
          <ChevronDown
            className={cn(
              "size-4 transition-transform duration-150",
              open && "rotate-180",
            )}
            strokeWidth={2}
            aria-hidden="true"
          />
        </button>
      </span>

      {open ? (
        <div
          id={panelId}
          className="bg-surface border-line absolute top-full left-0 mt-4 w-[460px] rounded-xl border p-2 shadow-[0_16px_48px_-12px_rgba(0,0,0,0.7)]"
        >
          {PRODUCT_MENU.map((group, groupIndex) => (
            <div
              key={group.label}
              className={cn(
                "py-2",
                groupIndex > 0 && "border-line border-t",
              )}
            >
              <Link
                href={group.href}
                onClick={() => setOpen(false)}
                className="hover:text-muted block px-3 pt-2 pb-3 transition-colors duration-150"
              >
                <SectionLabel tone="faint">{group.label}</SectionLabel>
              </Link>

              <ul>
                {group.items.map((item) => {
                  const Icon = item.icon;

                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        onClick={() => setOpen(false)}
                        className="group hover:bg-surface-raised flex items-start gap-3.5 rounded-lg px-3 py-2.5 transition-colors duration-150"
                      >
                        <Icon
                          className="text-faint group-hover:text-accent mt-0.5 size-[18px] shrink-0 transition-colors duration-150"
                          strokeWidth={1.5}
                          aria-hidden="true"
                        />
                        <span className="min-w-0">
                          <span className="block text-[15px] font-medium">
                            {item.label}
                          </span>
                          <span className="text-muted mt-0.5 block text-small">
                            {item.summary}
                          </span>
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
