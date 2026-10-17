import "server-only";

import { redirect } from "next/navigation";

import { getSessionUser } from "@/lib/auth/session";

import { isSupportAdmin } from "./admin-config.ts";

/**
 * SUP-001: the support admin check, on the server, for every admin page and every admin action
 * (tests/support-admin enumerates them). The role comes only from the verified session and
 * SUPPORT_ADMIN_EMAILS; nothing from the request is trusted.
 */
export class SupportForbidden extends Error {
  readonly status = 403;
  constructor() {
    super("forbidden");
    this.name = "SupportForbidden";
  }
}

export interface SupportAdmin {
  kind: "admin";
  uid: string;
  email: string;
}

/** For server actions: a non-admin gets SupportForbidden (403) before anything is read. */
export async function requireSupportAdmin(): Promise<SupportAdmin> {
  const user = await getSessionUser();
  if (!user || !user.email || !isSupportAdmin(user.email, user.emailVerified)) throw new SupportForbidden();
  return { kind: "admin", uid: user.uid, email: user.email.trim().toLowerCase() };
}

/** For admin pages: a non-admin is redirected to Home before anything renders. */
export async function requireSupportAdminPage(): Promise<SupportAdmin> {
  try {
    return await requireSupportAdmin();
  } catch {
    redirect("/app");
  }
}

/** For Home's Admin button: shown only when the server says this session is an admin. */
export async function sessionIsSupportAdmin(): Promise<boolean> {
  const user = await getSessionUser();
  return Boolean(user && isSupportAdmin(user.email, user.emailVerified));
}
