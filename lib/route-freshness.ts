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

let freshnessHolds = 0;

/** Each acquisition owns one idempotent release, including overlapping wizards. */
export function acquireFreshnessHold() {
  freshnessHolds++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    freshnessHolds--;
  };
}

/** Multiple saves coalesce into one refresh, deferred while a wizard is open. */
export function createRouteFreshnessState() {
  let dirty = false;
  const consume = () => {
    if (freshnessHolds > 0) return false;
    const refresh = dirty;
    dirty = false;
    return refresh;
  };
  return {
    markDirty() { dirty = true; },
    clearMark() { const marked = dirty; dirty = false; return marked; },
    consumeOnNavigate: consume,
    consumeOnVisible(visible: boolean) { return visible ? consume() : false; },
  };
}

let routeFreshness: ReturnType<typeof createRouteFreshnessState> | undefined;

export function registerRouteFreshness(state: ReturnType<typeof createRouteFreshnessState>) {
  routeFreshness = state;
  return () => { if (routeFreshness === state) routeFreshness = undefined; };
}

/** A close refresh also satisfies a pending cross-tab save, even while held. */
export function clearFreshnessMark() {
  return routeFreshness?.clearMark() ?? false;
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
  let savedChange = false;
  let closed = false;
  return {
    markRefreshed() { if (!closed) { needsRefresh = false; savedChange = true; } },
    markChanged() { if (!closed) { needsRefresh = true; savedChange = true; } },
    close() {
      if (closed) return { refresh: false, broadcast: false };
      closed = true;
      return { refresh: needsRefresh, broadcast: savedChange };
    },
  };
}

/** Defer cleanup so StrictMode's immediate effect remount cancels a fake close. */
export function createDeferredWizardClose(onClose: () => void, defer: (task: () => void) => void = queueMicrotask) {
  let generation = 0;
  let closed = false;
  let releaseHold: (() => void) | undefined;
  return {
    mount() {
      // StrictMode replays mount, but cancels its fake cleanup: keep the same token.
      releaseHold ??= acquireFreshnessHold();
      const mounted = ++generation;
      return () => defer(() => {
        if (generation !== mounted || closed) return;
        closed = true;
        try { onClose(); } finally { releaseHold!(); }
      });
    },
  };
}
