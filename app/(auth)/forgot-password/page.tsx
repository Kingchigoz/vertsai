import { redirect } from "next/navigation";

import { ResetForm } from "@/components/auth/ResetForm";
import { getSessionUser } from "@/lib/auth/session";

export const metadata = { title: "Reset password" };

/** Someone already signed in has no password to recover here; send them into the app. */
export default async function Page() {
  if (await getSessionUser()) redirect("/app");
  return <ResetForm />;
}
