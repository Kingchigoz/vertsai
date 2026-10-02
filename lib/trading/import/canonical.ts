import type { Market } from "../markets.ts";
import type { CanonicalTimestamp } from "./time-contract.ts";
import { decimalToString, normalizeDecimal, parseDecimal } from "../decimal.ts";

/** Phase 2 is a domain contract. These provisional limits are safety ceilings, not launch promises. */
export const CANONICAL_IMPORT_LIMITS = {
  events: 20_000,
  externalIdentifiersPerEvent: 8,
  provenanceRecords: 40_000,
  provenancePerValue: 8,
  observations: 40_000,
  observationsPerEvent: 32,
  financialGroups: 20_000,
  financialGroupMembers: 2_000,
  financialGroupObservations: 128,
  financialGroupAllocations: 2_000,
  extensionEntries: 32,
  extensionBytes: 8_192,
  textLength: 512,
} as const;

/**
 * Absence is not uncertainty, uncertainty is not malformed input, and none is zero.
 * `known` may contain zero; callers must never use another state as a numeric default.
 */
export type Evidence<T> =
  | { state: "known"; value: T }
  | { state: "missing" }
  | { state: "unknown"; reason?: string }
  | { state: "unresolved"; reason: string }
  | { state: "malformed"; reason: string };

export type KnownEvidence<T> = Extract<Evidence<T>, { state: "known" }>;

export type CanonicalActionSide = "buy" | "sell";
export type CanonicalPositionEffect = "unspecified" | "open" | "close";

export interface CanonicalAction {
  side: CanonicalActionSide;
  /** Only populated when the source/configuration establishes it. */
  positionEffect: CanonicalPositionEffect;
  /** The source token is provenance, not canonical behavior. */
  sourceValue?: string;
}

export type QuantityUnit =
  | "shares"
  | "contracts"
  | "lots"
  | "units"
  | "base-units"
  | "asset-units";

export type CanonicalDenomination =
  | { kind: "currency"; code: string }
  | { kind: "asset"; symbol: string };

export interface CanonicalPrice {
  value: string;
  /** Currency or asset in which one price unit is denominated. */
  denomination: Evidence<CanonicalDenomination>;
}

export interface ExternalExecutionIdentifier {
  kind: "execution" | "order" | "source-event" | "provider-account";
  value: string;
  /** Identifies the authority that issued the value; required to avoid cross-issuer collisions. */
  issuer: string;
  /** Meaningful namespace at the issuer, when one is explicitly established. */
  scope: string | null;
}

export type CanonicalInstrument =
  | {
      market: "stocks";
      symbol: string;
      venue: Evidence<string>;
      securityId: Evidence<string>;
      settlementCurrency: Evidence<string>;
    }
  | {
      market: "options";
      symbol: Evidence<string>;
      underlying: string;
      expiry: string;
      strike: string;
      right: "call" | "put";
      multiplier: Evidence<string>;
      settlementCurrency: Evidence<string>;
    }
  | {
      market: "futures";
      symbol: Evidence<string>;
      root: string;
      contractMonth: string;
      tickSize: Evidence<string>;
      tickValue: Evidence<string>;
      settlementCurrency: Evidence<string>;
    }
  | {
      market: "forex";
      symbol: Evidence<string>;
      base: string;
      quote: string;
      lotSize: Evidence<string>;
    }
  | {
      market: "cfds";
      symbol: Evidence<string>;
      underlyingKind: string;
      underlyingSymbol: string;
      contractSize: Evidence<string>;
      settlementCurrency: Evidence<string>;
    }
  | {
      market: "crypto";
      symbol: Evidence<string>;
      base: string;
      quote: string;
      settlement: "spot" | "perp";
      pnlModel: Evidence<"linear">;
    };

export interface SourceOrdering {
  /** Total order established by the accepted source interpretation. */
  sequence: number;
  /** Stable source ordinal, distinct from a display line number. */
  sourceOrdinal: number;
}

export type CanonicalImportOrigin =
  | { kind: "generic" }
  | { kind: "provider-preset"; presetId: string; presetVersion: number }
  | { kind: "saved-mapping"; mappingId: string; mappingVersion: number };

export interface CanonicalSourceEventCandidate {
  version: 1;
  eventRef: string;
  eventKind: "execution";
  ordering: SourceOrdering;
  timestamp: Evidence<CanonicalTimestamp>;
  instrument: Evidence<CanonicalInstrument>;
  action: Evidence<CanonicalAction>;
  /** Always an unsigned canonical decimal. Direction belongs in action. */
  quantity: Evidence<string>;
  quantityUnit: Evidence<QuantityUnit>;
  price: Evidence<CanonicalPrice>;
  externalIdentifiers: readonly ExternalExecutionIdentifier[];
  financialObservationRefs: readonly string[];
  provenanceRefs: readonly string[];
  origin: CanonicalImportOrigin;
  /** Closed, bounded scalar metadata only. It is never execution identity. */
  extensions?: Readonly<Record<string, string | number | boolean | null>>;
}

/** A candidate after all execution-critical evidence is known and valid. */
export interface CanonicalExecutionEvent {
  version: 1;
  eventRef: string;
  eventKind: "execution";
  ordering: SourceOrdering;
  timestamp: CanonicalTimestamp;
  instrument: CanonicalInstrument;
  action: CanonicalAction;
  quantity: string;
  quantityUnit: QuantityUnit;
  price: CanonicalPrice;
  externalIdentifiers: readonly ExternalExecutionIdentifier[];
  financialObservationRefs: readonly string[];
  provenanceRefs: readonly string[];
  origin: CanonicalImportOrigin;
  extensions?: Readonly<Record<string, string | number | boolean | null>>;
}

export function canonicalInstrumentMarket(instrument: CanonicalInstrument): Market {
  return instrument.market;
}

/** Contract-defining identity only; valuation and display metadata are intentionally excluded. */
export function canonicalInstrumentIdentity(instrument: CanonicalInstrument): Readonly<Record<string, string>> {
  const decimal = (value: string): string => {
    const parsed = parseDecimal(value);
    return parsed === null ? value : decimalToString(normalizeDecimal(parsed));
  };
  const token = (value: string): string => value.normalize("NFKC").trim().toUpperCase();
  const knownToken = (value: Evidence<string>): string => value.state === "known" ? token(value.value) : "";
  const knownDecimal = (value: Evidence<string>): string => value.state === "known" ? decimal(value.value) : "";
  switch (instrument.market) {
    case "stocks":
      return {
        market: instrument.market,
        symbol: token(instrument.symbol),
        venue: instrument.venue.state === "known" ? token(instrument.venue.value) : "",
        securityId: instrument.securityId.state === "known" ? instrument.securityId.value : "",
      };
    case "options":
      return { market: instrument.market, symbol: knownToken(instrument.symbol), underlying: token(instrument.underlying), expiry: instrument.expiry, strike: decimal(instrument.strike), right: instrument.right, multiplier: knownDecimal(instrument.multiplier), settlementCurrency: knownToken(instrument.settlementCurrency) };
    case "futures":
      return { market: instrument.market, symbol: knownToken(instrument.symbol), root: token(instrument.root), contractMonth: instrument.contractMonth, settlementCurrency: knownToken(instrument.settlementCurrency) };
    case "forex":
      return { market: instrument.market, base: token(instrument.base), quote: token(instrument.quote) };
    case "cfds":
      return { market: instrument.market, underlyingKind: instrument.underlyingKind.normalize("NFKC").trim().toLowerCase(), underlyingSymbol: token(instrument.underlyingSymbol), contractSize: knownDecimal(instrument.contractSize), settlementCurrency: knownToken(instrument.settlementCurrency) };
    case "crypto":
      return { market: instrument.market, base: token(instrument.base), quote: token(instrument.quote), settlement: instrument.settlement };
  }
}

export function known<T>(value: T): Evidence<T> {
  return { state: "known", value };
}

export function isKnown<T>(value: Evidence<T>): value is KnownEvidence<T> {
  return value.state === "known";
}
