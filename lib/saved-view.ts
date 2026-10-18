/** A browser view preference with a fixed hydration default and a blocked-storage fallback. */
export function createSavedView<Value extends string>({ key, values, fallback, storage = () => typeof window === "undefined" ? null : window.localStorage }: {
  key: string;
  values: readonly Value[];
  fallback: Value;
  storage?: () => Storage | null;
}) {
  const listeners = new Set<() => void>();
  let sessionValue: Value | undefined;
  const notify = () => listeners.forEach((listener) => listener());

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      const onStorage = (event: StorageEvent) => {
        if (event.key === key || event.key === null) {
          sessionValue = undefined;
          listener();
        }
      };
      if (typeof window !== "undefined") window.addEventListener("storage", onStorage);
      return () => {
        listeners.delete(listener);
        if (typeof window !== "undefined") window.removeEventListener("storage", onStorage);
      };
    },
    getSnapshot(): Value {
      if (sessionValue !== undefined) return sessionValue;
      try {
        const saved = storage()?.getItem(key);
        return values.find((value) => value === saved) ?? fallback;
      } catch {
        return fallback;
      }
    },
    getServerSnapshot: () => fallback,
    set(value: Value) {
      sessionValue = value;
      try {
        const target = storage();
        if (target) {
          target.setItem(key, value);
          sessionValue = undefined;
        }
      } catch {
        /* Keep the choice for this page session when storage is blocked. */
      }
      notify();
    },
  };
}
