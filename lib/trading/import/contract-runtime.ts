/** Shared Phase 2 runtime limits. These are safety ceilings, not launch promises. */
export const PHASE_2_RUNTIME_LIMITS = {
  jsonBytes: 16 * 1024 * 1024,
  edges: 256_000,
  observationEdges: 128_000,
  graphDepth: 64,
  confirmations: 1_024,
  confirmationRefsPerValue: 8,
  transformsPerMapping: 8,
  decimalLength: 128,
  epochLength: 32,
  scalarLength: 512,
  diagnostics: 256,
} as const;

export interface RuntimeStructureIssue {
  code: "runtime-shape-invalid" | "resource-limit";
  message: string;
}

function jsonStringPayloadBytes(value: string): number {
  let bytes = 0;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code === 0x22 || code === 0x5c || code === 0x08 || code === 0x09 || code === 0x0a || code === 0x0c || code === 0x0d) {
      bytes += 2;
    } else if (code < 0x20) {
      bytes += 6;
    } else if (code >= 0xd800 && code <= 0xdbff) {
      const low = value.charCodeAt(index + 1);
      if (low >= 0xdc00 && low <= 0xdfff) {
        bytes += 4;
        index += 1;
      } else {
        // Well-formed JSON.stringify escapes lone surrogates as \udxxx.
        bytes += 6;
      }
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      bytes += 6;
    } else if (code <= 0x7f) {
      bytes += 1;
    } else if (code <= 0x7ff) {
      bytes += 2;
    } else {
      bytes += 3;
    }
    if (bytes > PHASE_2_RUNTIME_LIMITS.jsonBytes) return bytes;
  }
  return bytes;
}

/**
 * Inspects untrusted JSON-like input without JSON.stringify or recursive traversal.
 * Accessors, sparse arrays, exotic prototypes, cycles, non-finite numbers and unsupported
 * values are rejected before domain validators read nested fields.
 */
export function inspectBoundedJson(value: unknown): RuntimeStructureIssue | null {
  const stack: Array<{ value: unknown; depth: number; exit?: object }> = [{ value, depth: 0 }];
  const active = new Set<object>();
  let bytes = 0;
  let edges = 0;

  while (stack.length > 0) {
    const current = stack.pop()!;
    if (current.exit) { active.delete(current.exit); continue; }
    if (current.depth > PHASE_2_RUNTIME_LIMITS.graphDepth) {
      return { code: "resource-limit", message: "Phase 2 input exceeds the maximum structural depth." };
    }
    const item = current.value;
    if (item === null) {
      bytes += 4;
    } else if (typeof item === "string") {
      if (item.length > PHASE_2_RUNTIME_LIMITS.jsonBytes) {
        return { code: "resource-limit", message: "Phase 2 input contains an oversized string." };
      }
      bytes += jsonStringPayloadBytes(item) + 2;
    } else if (typeof item === "number") {
      if (!Number.isFinite(item)) return { code: "runtime-shape-invalid", message: "Phase 2 input contains a non-finite number." };
      bytes += String(item).length;
    } else if (typeof item === "boolean") {
      bytes += item ? 4 : 5;
    } else if (typeof item !== "object") {
      return { code: "runtime-shape-invalid", message: "Phase 2 input contains a non-JSON value." };
    } else {
      const object = item as object;
      if (Object.getOwnPropertySymbols(object).length > 0) return { code: "runtime-shape-invalid", message: "Phase 2 input contains symbol-keyed properties." };
      if (active.has(object)) return { code: "runtime-shape-invalid", message: "Phase 2 input contains a cycle." };
      active.add(object);
      stack.push({ value: null, depth: current.depth, exit: object });
      if (Array.isArray(object)) {
        if (Object.getPrototypeOf(object) !== Array.prototype) {
          return { code: "runtime-shape-invalid", message: "Phase 2 input contains an unsupported array prototype." };
        }
        if (object.length > PHASE_2_RUNTIME_LIMITS.edges - edges) {
          return { code: "resource-limit", message: "Phase 2 input exceeds the aggregate edge limit." };
        }
        const names = Object.getOwnPropertyNames(object);
        if (names.length !== object.length + 1 || names.at(-1) !== "length") {
          return { code: "runtime-shape-invalid", message: "Phase 2 input contains unsupported array properties." };
        }
        for (let index = 0; index < object.length; index += 1) {
          if (names[index] !== String(index)) {
            return { code: "runtime-shape-invalid", message: "Phase 2 input contains a sparse or non-canonical array." };
          }
          const descriptor = Object.getOwnPropertyDescriptor(object, String(index));
          if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
            return { code: "runtime-shape-invalid", message: "Phase 2 input contains a sparse or accessor-backed array." };
          }
          stack.push({ value: descriptor.value, depth: current.depth + 1 });
        }
        edges += object.length;
        bytes += object.length === 0 ? 2 : object.length + 1;
      } else {
        const prototype = Object.getPrototypeOf(object);
        if (prototype !== Object.prototype && prototype !== null) {
          return { code: "runtime-shape-invalid", message: "Phase 2 input contains an unsupported object prototype." };
        }
        const keys = Object.getOwnPropertyNames(object);
        if (keys.length > PHASE_2_RUNTIME_LIMITS.edges - edges) {
          return { code: "resource-limit", message: "Phase 2 input exceeds the aggregate edge limit." };
        }
        for (const key of keys) {
          const descriptor = Object.getOwnPropertyDescriptor(object, key)!;
          if (!("value" in descriptor) || descriptor.get || descriptor.set || descriptor.enumerable !== true) {
            return { code: "runtime-shape-invalid", message: "Phase 2 input contains an accessor-backed property." };
          }
          // Quotes plus the colon are three bytes. Commas are included below.
          bytes += jsonStringPayloadBytes(key) + 3;
          stack.push({ value: descriptor.value, depth: current.depth + 1 });
        }
        edges += keys.length;
        bytes += keys.length === 0 ? 2 : keys.length + 1;
      }
    }
    if (bytes > PHASE_2_RUNTIME_LIMITS.jsonBytes) {
      return { code: "resource-limit", message: "Phase 2 input exceeds the validated 16 MiB JSON budget." };
    }
  }
  return null;
}

export function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

export function hasOnlyKeys(value: unknown, allowed: readonly string[]): boolean {
  if (!isPlainRecord(value)) return false;
  if (Object.getOwnPropertySymbols(value).length > 0) return false;
  const set = new Set(allowed);
  const names = Object.getOwnPropertyNames(value);
  return names.every((key) => {
    if (!set.has(key)) return false;
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    return !!descriptor && "value" in descriptor && descriptor.enumerable === true;
  });
}

const nativeMapSize = Object.getOwnPropertyDescriptor(Map.prototype, "size")!.get!;
const nativeSetSize = Object.getOwnPropertyDescriptor(Set.prototype, "size")!.get!;
const nativeMapEntries = Map.prototype.entries;
const nativeSetValues = Set.prototype.values;
const invalidCollection: RuntimeStructureIssue = { code: "runtime-shape-invalid", message: "Phase 2 input contains an unsupported collection." };
const collectionLimit: RuntimeStructureIssue = { code: "resource-limit", message: "Phase 2 collection exceeds its entry or aggregate edge limit." };

function collectionSize(value: unknown, kind: "map" | "set"): { size: number; ownProperties: boolean } | null {
  if (value === null || typeof value !== "object" || Object.getPrototypeOf(value) !== (kind === "map" ? Map.prototype : Set.prototype)) return null;
  // Native accessors verify the internal slot. A forged prototype has no such slot.
  try { return { size: (kind === "map" ? nativeMapSize : nativeSetSize).call(value), ownProperties: Object.getOwnPropertyNames(value).length > 0 || Object.getOwnPropertySymbols(value).length > 0 }; }
  catch { return null; }
}

/** Validates caller-supplied indexes without converting them to an unbounded array. */
export function inspectBoundedMap(
  value: unknown,
  maxEntries: number,
  maxNestedSetEntries = maxEntries,
): RuntimeStructureIssue | null {
  if (!nonNegativeSafeInteger(maxEntries) || !nonNegativeSafeInteger(maxNestedSetEntries)) return invalidCollection;
  const size = collectionSize(value, "map");
  if (size === null) return invalidCollection;
  if (size.size > maxEntries || size.size * 2 > PHASE_2_RUNTIME_LIMITS.edges) return collectionLimit;
  if (size.ownProperties) return invalidCollection;
  const entries: unknown[] = [];
  let aggregateEdges = size.size * 2;
  // Use the native iterator, so instance methods and Symbol.iterator are never invoked.
  for (const [key, item] of nativeMapEntries.call(value as Map<unknown, unknown>)) {
    if (item !== null && typeof item === "object" && Object.getPrototypeOf(item) === Set.prototype) {
      const setIssue = inspectBoundedSet(item, maxNestedSetEntries);
      if (setIssue) return setIssue;
      aggregateEdges += nativeSetSize.call(item);
      if (aggregateEdges > PHASE_2_RUNTIME_LIMITS.edges) return collectionLimit;
      entries.push([key, [...nativeSetValues.call(item)]]);
    } else {
      entries.push([key, item]);
    }
  }
  return inspectBoundedJson(entries);
}

/** Validates caller-supplied reference sets without materializing their contents. */
export function inspectBoundedSet(
  value: unknown,
  maxEntries: number,
): RuntimeStructureIssue | null {
  if (!nonNegativeSafeInteger(maxEntries)) return invalidCollection;
  const size = collectionSize(value, "set");
  if (size === null) return invalidCollection;
  if (size.size > maxEntries || size.size > PHASE_2_RUNTIME_LIMITS.edges) return collectionLimit;
  if (size.ownProperties) return invalidCollection;
  return inspectBoundedJson([...nativeSetValues.call(value as Set<unknown>)]);
}

export class BoundedDiagnostics<T> {
  readonly values: T[] = [];
  #limited = false;
  readonly #marker: T;

  constructor(marker: T) { this.#marker = marker; }

  push(value: T): void {
    if (this.values.length < PHASE_2_RUNTIME_LIMITS.diagnostics) {
      this.values.push(value);
      return;
    }
    if (!this.#limited) {
      this.values.push(this.#marker);
      this.#limited = true;
    }
  }

  pushAll(values: readonly T[]): void {
    for (const value of values) this.push(value);
  }
}

export function boundedScalar(value: unknown, max = PHASE_2_RUNTIME_LIMITS.scalarLength): value is string {
  return typeof value === "string" && value.length <= max;
}

export function positiveSafeInteger(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) > 0;
}

export function nonNegativeSafeInteger(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0;
}
