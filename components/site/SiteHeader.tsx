"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronDown, Menu, X } from "lucide-react";

import { Logo } from "@/components/brand/Logo";
import { PRODUCT_MENU } from "@/lib/product-menu";
import { cn } from "@/lib/cn";

const NAV = [
  { label: "Principles", href: "/principles" },
  { label: "About", href: "/about" },
  { label: "Pricing", href: "/pricing" },
];

/** Crossing the gap between the trigger and the panel should not close it. */
const CLOSE_DELAY_MS = 140;

/**
 * The public header. Transparent over the top of a page, then a blurred bar once the
 * page moves under it. Product opens a panel of every area, grouped as the product is;
 * below lg the whole navigation lives in a sheet behind one Menu button, so the bar never
 * holds more than a phone can fit.
 */
export function SiteHeader() {
  const pathname = usePathname();
  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const panelId = useId();
  const sheetId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // A pointer that hovers Product opens the panel; the click that follows must not then
  // toggle it shut again.
  const openedByHover = useRef(false);

  // Navigation closes whatever was open.
  const [lastPath, setLastPath] = useState(pathname);
  if (pathname !== lastPath) {
    setLastPath(pathname);
    setMenuOpen(false);
    setSheetOpen(false);
  }

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (!menuOpen && !sheetOpen) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      // Focus returns to whichever control opened what was open.
      if (sheetOpen) menuButtonRef.current?.focus();
      else triggerRef.current?.focus();
      setMenuOpen(false);
      setSheetOpen(false);
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [menuOpen, sheetOpen]);

  // The sheet only exists below lg. If the screen grows past it (a tablet rotating, a
  // window resized) while it is open, close it, or the page would stay scroll-locked
  // with no visible way to unlock it.
  useEffect(() => {
    if (!sheetOpen) return;
    const desktop = window.matchMedia("(min-width: 1024px)");
    const close = () => {
      if (desktop.matches) setSheetOpen(false);
    };
    close();
    desktop.addEventListener("change", close);
    return () => desktop.removeEventListener("change", close);
  }, [sheetOpen]);

  // The sheet covers the page; the page underneath should not scroll with it.
  useEffect(() => {
    if (!sheetOpen) return;
    const previous = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    return () => {
      document.documentElement.style.overflow = previous;
    };
  }, [sheetOpen]);

  useEffect(
    () => () => {
      if (closeTimer.current) clearTimeout(closeTimer.current);
    },
    [],
  );

  // Close on the tap itself, not when the URL finally changes: the public site has no
  // loading boundary, so on a slow phone the open, scroll-locked sheet otherwise sat over
  // the page until the next route arrived and read as a frozen menu (MOBILE-GLITCH-001).
  function closeSheet() {
    setSheetOpen(false);
  }

  function cancelClose() {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = null;
  }
  function scheduleClose() {
    cancelClose();
    closeTimer.current = setTimeout(() => setMenuOpen(false), CLOSE_DELAY_MS);
  }

  const productActive = pathname.startsWith("/product");

  return (
    <>
      <header
        className="s-header"
        data-scrolled={scrolled}
        data-open={sheetOpen}
      >
        <div className="s-wrap s-header__bar">
          <Link href="/" aria-label="Vertsai home" className="shrink-0">
            <Logo variant="horizontal" className="h-7 w-auto" priority />
          </Link>

          <nav aria-label="Main" className="hidden lg:block">
            <ul className="flex items-center gap-9">
              <li
                className="relative"
                onMouseEnter={() => {
                  cancelClose();
                  if (!menuOpen) openedByHover.current = true;
                  setMenuOpen(true);
                }}
                onMouseLeave={() => {
                  openedByHover.current = false;
                  scheduleClose();
                }}
                onBlur={(event) => {
                  if (
                    !event.currentTarget.contains(event.relatedTarget as Node)
                  )
                    setMenuOpen(false);
                }}
              >
                <button
                  ref={triggerRef}
                  type="button"
                  className="s-nav-link flex items-center gap-1.5"
                  data-active={productActive}
                  aria-expanded={menuOpen}
                  aria-controls={panelId}
                  onClick={() => {
                    if (openedByHover.current) {
                      openedByHover.current = false;
                      setMenuOpen(true);
                    } else {
                      setMenuOpen((open) => !open);
                    }
                  }}
                >
                  Product
                  <ChevronDown
                    className={cn(
                      "size-4 transition-transform duration-200",
                      menuOpen && "rotate-180",
                    )}
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                </button>

                {menuOpen ? (
                  <div id={panelId} className="s-menu">
                    <div className="grid grid-cols-3 gap-1">
                      {PRODUCT_MENU.map((group) => (
                        <div key={group.label}>
                          {/* A label, not a link: every area under it is one click away. */}
                          <p className="s-faint px-3 pt-3 pb-1.5 text-[0.8125rem]">{group.label}</p>
                          <ul>
                            {group.items.map((item) => {
                              const Icon = item.icon;
                              return (
                                <li key={item.href}>
                                  <Link
                                    href={item.href}
                                    className="s-menu__item group"
                                  >
                                    <Icon
                                      className="mt-0.5 size-[18px] shrink-0 text-[var(--s-faint)] transition-colors group-hover:text-[var(--s-emerald)]"
                                      strokeWidth={1.5}
                                      aria-hidden="true"
                                    />
                                    <span>
                                      <span className="block text-[0.9375rem] font-medium">
                                        {item.label}
                                      </span>
                                      <span className="s-small mt-0.5 block">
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
                    <Link
                      href="/product"
                      className="s-menu__item mt-1 justify-between border-t border-[var(--s-line)] text-[0.9375rem]"
                    >
                      How the product fits together
                      <span className="s-faint">Overview</span>
                    </Link>
                  </div>
                ) : null}
              </li>
              {NAV.map((item) => (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    className="s-nav-link"
                    aria-current={
                      pathname.startsWith(item.href) ? "page" : undefined
                    }
                  >
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          <div className="ml-auto flex items-center gap-2 sm:gap-5">
            <Link href="/login" className="s-nav-link hidden sm:inline">
              Log in
            </Link>
            <Link
              href="/signup"
              className="s-btn s-btn--primary s-btn--sm hidden sm:inline-flex"
            >
              Get started
            </Link>
            <button
              type="button"
              ref={menuButtonRef}
              className="s-btn s-btn--ghost s-btn--sm lg:hidden"
              aria-expanded={sheetOpen}
              aria-controls={sheetId}
              onClick={() => setSheetOpen((open) => !open)}
            >
              {sheetOpen ? (
                <X className="size-4" strokeWidth={1.75} aria-hidden="true" />
              ) : (
                <Menu
                  className="size-4"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              )}
              Menu
            </button>
          </div>
        </div>
      </header>

      {/*
        The sheet lives beside the header, not inside it: anything that makes the header a
        containing block (Safari treats its backdrop blur that way while scrolled) would
        otherwise collapse a fixed sheet to the bar's height.
      */}
      {sheetOpen ? (
        <div id={sheetId} className="s-sheet lg:hidden">
          <nav aria-label="Main" className="s-wrap pt-6 pb-16">
            {PRODUCT_MENU.map((group) => (
              <div
                key={group.label}
                className="border-b border-[var(--s-line)] py-5"
              >
                <p className="s-faint text-[0.875rem]">{group.label}</p>
                <ul className="mt-2 grid gap-1 sm:grid-cols-2">
                  {group.items.map((item) => (
                    <li key={item.href}>
                      <Link onClick={closeSheet}
                        href={item.href}
                        className="block py-2 text-[1.0625rem]"
                        aria-current={
                          pathname === item.href ? "page" : undefined
                        }
                      >
                        {item.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            <ul className="grid gap-1 border-b border-[var(--s-line)] py-5">
              <li>
                <Link onClick={closeSheet} href="/product" className="block py-2 text-[1.0625rem]">
                  Product overview
                </Link>
              </li>
              {NAV.map((item) => (
                <li key={item.href}>
                  <Link onClick={closeSheet}
                    href={item.href}
                    className="block py-2 text-[1.0625rem]"
                  >
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap gap-3 pt-7">
              <Link onClick={closeSheet} href="/signup" className="s-btn s-btn--primary">
                Get started
              </Link>
              <Link onClick={closeSheet} href="/login" className="s-btn s-btn--ghost">
                Log in
              </Link>
            </div>
          </nav>
        </div>
      ) : null}
    </>
  );
}
