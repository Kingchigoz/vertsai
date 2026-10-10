/**
 * What a loading screen may assume about the trader before the server has said anything.
 *
 * ─── Why this exists ───────────────────────────────────────────────────────────────
 *
 * A loading boundary is drawn the moment a link is clicked, before any data is read, so it
 * cannot know whether the trader has accounts, or has started Finance. Guessing draws the
 * wrong screen first: a populated Finance skeleton in front of a trader with no account, then
 * the illustrated first-run. This cookie carries the two facts the trader's own pages last
 * established, so the boundary can draw the screen that is actually coming.
 *
 * ─── What it is not ────────────────────────────────────────────────────────────────
 *
 * It is presentation only. Nothing that decides data, ownership or a redirect may read it:
 * the server reads Firestore exactly as before and its answer always replaces this one. A
 * stale value costs one wrong loading frame, never a wrong figure. It holds no ids, names or
 * amounts — tri-state flags, a counter and a one-way tag of whose browser this is.
 *
 * Unknown is a real answer. A flag nobody has established yet, or one a deletion made
 * uncertain, is null, and a boundary shown null draws a neutral frame rather than a guess.
 */

export const PRESENCE_COOKIE = "vertsai_presence";

/** A year, like the theme: it describes this browser's trader, not a session. */
export const PRESENCE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

/** true, false, or not known. */
export type PresenceFlag = boolean | null;

export interface Presence {
  /** A one-way tag of the trader these flags belong to; another trader's flags are ignored. */
  tag: string | null;
  /** Whether the trader has any trading account. */
  accounts: PresenceFlag;
  /** Whether the trader has any Finance record on any account. */
  finance: PresenceFlag;
  /** Whether the trader has any Playbook setup (the Playbook is the trader's, not an account's). */
  setups: PresenceFlag;
  /** Whether the trader has a current Development focus (active or paused). Absent when not known. */
  development?: PresenceFlag;
  /**
   * Bumped by every Finance write that can change whether an account has records, so anything
   * remembered about one account's records before that write is known to be out of date.
   */
  financeWrites: number;
}

export const UNKNOWN_PRESENCE: Presence = { tag: null, accounts: null, finance: null, setups: null, financeWrites: 0 };

const VERSION = "1";
const TAG = /^[0-9a-f]{8,64}$/;

const flagOut = (flag: PresenceFlag) => (flag === null ? "x" : flag ? "1" : "0");
const flagIn = (value: string | undefined): PresenceFlag => (value === "1" ? true : value === "0" ? false : null);

/**
 * The cookie's value. Always readable back by parsePresence. The setups flag is a third
 * character added only once it is known, so a value written before it existed — two flags —
 * is still read, with setups unknown. The development flag is a fourth, added the same way
 * (setups is written as unknown before it when only development is known).
 */
export function serializePresence(presence: Presence): string {
  const writes = Number.isSafeInteger(presence.financeWrites) && presence.financeWrites >= 0 ? presence.financeWrites : 0;
  const development = presence.development ?? null;
  const third = presence.setups === null && development === null ? "" : flagOut(presence.setups);
  const flags = `${flagOut(presence.accounts)}${flagOut(presence.finance)}${third}${development === null ? "" : flagOut(development)}`;
  return [VERSION, presence.tag ?? "", flags, writes.toString(36)].join(".");
}

/** Anything at all in, a Presence out. Malformed, foreign or missing values read as unknown. */
export function parsePresence(raw: unknown): Presence {
  if (typeof raw !== "string") return UNKNOWN_PRESENCE;
  const [version, tag, flags, writes] = raw.split(".");
  if (version !== VERSION || !TAG.test(tag ?? "") || !flags || flags.length < 2 || flags.length > 4) return UNKNOWN_PRESENCE;
  const count = Number.parseInt(writes ?? "", 36);
  return {
    tag: tag!,
    accounts: flagIn(flags[0]),
    finance: flagIn(flags[1]),
    setups: flagIn(flags[2]),
    ...(flagIn(flags[3]) === null ? {} : { development: flagIn(flags[3]) }),
    financeWrites: Number.isSafeInteger(count) && count >= 0 ? count : 0,
  };
}

/** The flags as they apply to this trader: another trader's, or none, are all unknown. */
export function presenceFor(presence: Presence, tag: string | null): Presence {
  return tag !== null && presence.tag === tag ? presence : { ...UNKNOWN_PRESENCE, tag };
}

export interface PresencePatch {
  accounts?: PresenceFlag;
  finance?: PresenceFlag;
  setups?: PresenceFlag;
  development?: PresenceFlag;
  /** A Finance write that may have changed whether an account has records. */
  financeWrite?: boolean;
}

/** The next value after something this trader's own page or action established. */
export function applyPresence(current: Presence, tag: string, patch: PresencePatch): Presence {
  const base = presenceFor(current, tag);
  return {
    tag,
    accounts: patch.accounts === undefined ? base.accounts : patch.accounts,
    finance: patch.finance === undefined ? base.finance : patch.finance,
    setups: patch.setups === undefined ? base.setups : patch.setups,
    ...((patch.development === undefined ? base.development : patch.development) == null ? {} : { development: patch.development === undefined ? base.development : patch.development }),
    financeWrites: patch.financeWrite ? base.financeWrites + 1 : base.financeWrites,
  };
}

/** The value of one cookie in a document.cookie string, or null. */
export function readCookie(cookieString: string, name: string): string | null {
  for (const part of cookieString.split(";")) {
    const index = part.indexOf("=");
    if (index > 0 && part.slice(0, index).trim() === name) return decodeURIComponent(part.slice(index + 1).trim());
  }
  return null;
}
