"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { clearFreshnessMark, createDeferredWizardClose, createWizardCloseRefresh, postDataSaved } from "@/lib/route-freshness";

/** One lifetime per wizard, independent of rerenders. */
export function useImportCloseRefresh() {
  const router = useRouter();
  const [session] = useState(createWizardCloseRefresh);
  const [lifecycle] = useState(() => createDeferredWizardClose(() => {
    const decision = session.close();
    const marked = clearFreshnessMark();
    // The App Router instance remains valid after this component unmounts.
    if (decision.refresh || marked) router.refresh();
    if (decision.broadcast) postDataSaved();
  }));
  useEffect(() => lifecycle.mount(), [lifecycle]);
  return session;
}
