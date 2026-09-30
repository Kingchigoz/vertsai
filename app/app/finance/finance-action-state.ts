/**
 * What every Finance action hands back to its form. Kept out of actions.ts because a
 * "use server" module may only export async functions.
 */
export interface FinanceActionState {
  ok: boolean;
  message: string | null;
  errors: Record<string, string>;
  /** Set on success so a form can tell one success from the next. */
  at?: number;
}

export const INITIAL_ACTION_STATE: FinanceActionState = { ok: false, message: null, errors: {} };
