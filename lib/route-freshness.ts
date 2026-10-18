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
