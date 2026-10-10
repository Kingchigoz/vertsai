import { hasOnlyKeys, inspectBoundedJson } from "./contract-runtime.ts";
import { digest } from "./event-identity.ts";

export const EXECUTION_COST_TOTAL_TARGET = "financial.totalExecutionCost" as const;
export const EXECUTION_COST_TOTAL_CONFIRMATION_REF = "financial:execution-cost-total:v1" as const;
export const EXECUTION_COST_COMPONENT_TARGETS = [
  "financial.commission",
  "financial.executionFee",
  "financial.otherFee",
] as const;

export type ExecutionCostComponentTarget = (typeof EXECUTION_COST_COMPONENT_TARGETS)[number];

export interface ExecutionCostTotalDeclaration {
  version: 1;
  includesComponentTargets: readonly ExecutionCostComponentTarget[];
}

export type ExecutionCostTotalDeclarationResult =
  | { ok: true; value: ExecutionCostTotalDeclaration }
  | { ok: false; code: "execution-cost-declaration-invalid" | "execution-cost-declaration-version-unsupported" };

const COMPONENTS = new Set<string>(EXECUTION_COST_COMPONENT_TARGETS);

export function decodeExecutionCostTotalDeclaration(
  input: unknown,
): ExecutionCostTotalDeclarationResult {
  try {
    if (inspectBoundedJson(input)
      || !hasOnlyKeys(input, ["version", "includesComponentTargets"])
      || !Object.hasOwn(input as object, "version")
      || !Object.hasOwn(input as object, "includesComponentTargets")) {
      return { ok: false, code: "execution-cost-declaration-invalid" };
    }
    const declaration = input as Record<string, unknown>;
    if (declaration.version !== 1) {
      return {
        ok: false,
        code: Number.isSafeInteger(declaration.version)
          ? "execution-cost-declaration-version-unsupported"
          : "execution-cost-declaration-invalid",
      };
    }
    if (!Array.isArray(declaration.includesComponentTargets)
      || declaration.includesComponentTargets.length > EXECUTION_COST_COMPONENT_TARGETS.length
      || declaration.includesComponentTargets.some((target) => typeof target !== "string" || !COMPONENTS.has(target))
      || new Set(declaration.includesComponentTargets).size !== declaration.includesComponentTargets.length) {
      return { ok: false, code: "execution-cost-declaration-invalid" };
    }
    return {
      ok: true,
      value: {
        version: 1,
        includesComponentTargets: [...declaration.includesComponentTargets]
          .sort((a, b) => String(a).localeCompare(String(b))) as ExecutionCostComponentTarget[],
      },
    };
  } catch {
    return { ok: false, code: "execution-cost-declaration-invalid" };
  }
}

export function executionCostTotalConfirmationValue(mappingDigest: string): string {
  return digest(["vertsai.import.execution-cost-total", 1, mappingDigest]);
}
