import { notFound } from "next/navigation";

import { CoachQaPanel } from "./CoachQaPanel";

/** Dev-only tools for the synthetic Coach QA target. A production build serves a 404. */
export default function CoachQaPage() {
  if (process.env.NODE_ENV !== "development") notFound();
  return <CoachQaPanel />;
}
