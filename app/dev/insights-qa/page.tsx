import { notFound } from "next/navigation";

import { InsightsQaPanel } from "./InsightsQaPanel";

/** Dev-only: seeds the synthetic Insights QA account. A production build serves a 404. */
export default function InsightsQaPage() {
  if (process.env.NODE_ENV !== "development") notFound();
  return <InsightsQaPanel />;
}
