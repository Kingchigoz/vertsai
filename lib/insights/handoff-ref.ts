/**
 * How an Insight is named when it is handed to Coach: its scope's stored-report key and its id,
 * each in a form Coach accepts as a record id (lib/coach-room isSafeRecordId). A reference only:
 * Coach resolves it beneath the trader's own uid and never trusts anything else about it.
 */

const SAFE = /^[A-Za-z0-9_-]{1,128}$/u;

const toBase64Url = (text: string) => btoa(text).replace(/\+/gu, "-").replace(/\//gu, "_").replace(/=+$/u, "");
const fromBase64Url = (text: string) => atob(text.replace(/-/gu, "+").replace(/_/gu, "/"));

/** The Coach reference for an Insight id, or null if it cannot be named safely. */
export function insightRef(insightId: string): string | null {
  if (!/^[\x20-\x7e]+$/u.test(insightId)) return null;
  const ref = toBase64Url(insightId);
  return SAFE.test(ref) ? ref : null;
}

/** The Insight id a Coach reference names, or null for anything that is not one. */
export function insightIdFromRef(ref: string): string | null {
  if (!SAFE.test(ref)) return null;
  try {
    const id = fromBase64Url(ref);
    return insightRef(id) === ref ? id : null;
  } catch {
    return null;
  }
}
