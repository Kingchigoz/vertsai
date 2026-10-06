import { notFound } from "next/navigation";

import { AppCheckProbe } from "./AppCheckProbe";

/**
 * Local-only probe for the App Check debug-token workflow. See lib/firebase-app-check.ts.
 *
 * It exists so the debug token can be generated and verified in a real browser without
 * wiring App Check into the product yet. A production build serves a 404 here.
 */
export default function AppCheckDevPage() {
  if (process.env.NODE_ENV !== "development") notFound();
  return <AppCheckProbe />;
}
