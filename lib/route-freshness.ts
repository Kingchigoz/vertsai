/** Match Next's action revalidation header without inspecting the response body. */
export function isRevalidatingAction(
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  response: Response,
): boolean {
  try {
    const headers = new Headers(init?.headers ?? (
      typeof Request !== "undefined" && input instanceof Request ? input.headers : undefined
    ));
    if (!headers.has("next-action")) return false;
    const value: unknown = JSON.parse(response.headers.get("x-action-revalidated") ?? "null");
    return value === 1 || value === 2;
  } catch {
    return false;
  }
}

/** Forward fetch unchanged; observing a save must never break the caller's request. */
export function observeActionFetch(fetchImpl: typeof fetch, onSaved: () => void): typeof fetch {
  return async function (this: unknown, ...args: Parameters<typeof fetch>) {
    const response = await fetchImpl.apply(this, args);
    try {
      if (isRevalidatingAction(args[0], args[1], response)) onSaved();
    } catch {
      // Broadcasting is best effort, including when the channel has become unavailable.
    }
    return response;
  };
}

/** Multiple saves coalesce into one refresh, consumed by either navigation or visibility. */
export function createRouteFreshnessState() {
  let dirty = false;
  const consume = () => {
    const refresh = dirty;
    dirty = false;
    return refresh;
  };
  return {
    markDirty() { dirty = true; },
    consumeOnNavigate: consume,
    consumeOnVisible(visible: boolean) { return visible ? consume() : false; },
  };
}

let dataSavedPoster: (() => void) | undefined;

/** Reuse the shell's channel: a second channel would notify this tab too. */
export function registerDataSavedPoster(poster: () => void) {
  dataSavedPoster = poster;
  return () => { if (dataSavedPoster === poster) dataSavedPoster = undefined; };
}

export function postDataSaved() {
  try { dataSavedPoster?.(); } catch { /* Broadcasting is best effort. */ }
}

/** Completion refreshes locally; broadcasting waits until the wizard closes. */
export function createWizardCloseRefresh() {
  let needsRefresh = true;
  let closed = false;
  return {
    markRefreshed() { if (!closed) needsRefresh = false; },
    markChanged() { if (!closed) needsRefresh = true; },
    close() {
      if (closed) return { refresh: false, broadcast: false };
      closed = true;
      return { refresh: needsRefresh, broadcast: true };
    },
  };
}

/** Defer cleanup so StrictMode's immediate effect remount cancels a fake close. */
export function createDeferredWizardClose(onClose: () => void, defer: (task: () => void) => void = queueMicrotask) {
  let generation = 0;
  return {
    mount() {
      const mounted = ++generation;
      return () => defer(() => { if (generation === mounted) onClose(); });
    },
  };
}
