"use client";

import { useEffect, useSyncExternalStore } from "react";

import {
  PRESENCE_COOKIE,
  PRESENCE_COOKIE_MAX_AGE,
  applyPresence,
  parsePresence,
  readCookie,
  serializePresence,
  type PresenceFlag,
} from "@/lib/presence";

function currentRaw(): string | null {
  try {
    return readCookie(document.cookie, PRESENCE_COOKIE);
  } catch {
    return null;
  }
}

/**
 * Written by a page that has just read a fact from the server, so the next loading screen can
 * draw the right frame. Presentation only (see lib/presence). Writes nothing when the cookie
 * already says the same thing, and never moves the Finance write counter: only a write does.
 */
export function PresenceStamp({ tag, accounts, finance, setups, development }: { tag: string; accounts?: PresenceFlag; finance?: PresenceFlag; setups?: PresenceFlag; development?: PresenceFlag }) {
  useEffect(() => {
    try {
      const raw = currentRaw();
      const next = serializePresence(applyPresence(parsePresence(raw), tag, { accounts, finance, setups, development }));
      if (next === raw) return;
      const secure = location.protocol === "https:" ? "; Secure" : "";
      document.cookie = `${PRESENCE_COOKIE}=${next}; Path=/; Max-Age=${PRESENCE_COOKIE_MAX_AGE}; SameSite=Lax${secure}`;
    } catch {
      /* Cookies blocked: every loading screen stays neutral, which is always correct. */
    }
  }, [tag, accounts, finance, setups, development]);
  return null;
}

const subscribe = () => () => {};

/**
 * The cookie's raw value, read in the browser at the moment a loading screen is drawn — so a
 * screen prefetched minutes ago still decides with what is true now. During hydration it is
 * the value the server rendered with, so the two can never disagree.
 */
export function usePresenceRaw(serverRaw: string | null): string | null {
  return useSyncExternalStore(subscribe, currentRaw, () => serverRaw);
}
