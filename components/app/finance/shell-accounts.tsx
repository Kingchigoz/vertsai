"use client";

import { createContext, useContext } from "react";

import type { CapitalKind } from "@/lib/trading/accounts";

/**
 * Every account, as the Finance layout read it once on entry: the header's switcher lists them
 * from here, so moving between tabs never reads the account list again.
 */
export interface ShellAccount {
  id: string;
  name: string;
  kind: CapitalKind;
}

const ShellAccounts = createContext<readonly ShellAccount[]>([]);

export function ShellAccountsProvider({ accounts, children }: { accounts: readonly ShellAccount[]; children: React.ReactNode }) {
  return <ShellAccounts.Provider value={accounts}>{children}</ShellAccounts.Provider>;
}

export function useShellAccounts(): readonly ShellAccount[] {
  return useContext(ShellAccounts);
}
