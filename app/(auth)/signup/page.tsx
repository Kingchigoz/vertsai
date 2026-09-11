import { Suspense } from "react";
import { redirect } from "next/navigation";

import { AuthForm } from "@/components/auth/AuthForm";
import { getSessionUser } from "@/lib/auth/session";
import { safeNext } from "@/lib/auth/safe-next";

export const metadata = { title: "Create account" };

export default async function Page({ searchParams }: PageProps<"/signup">) {
  if (await getSessionUser()) {
    const { next } = await searchParams;
    redirect(safeNext(typeof next === "string" ? next : undefined));
  }
  // AuthForm reads the validated `next` parameter, so it needs a Suspense boundary.
  return (
    <Suspense fallback={<div className="mt-12 h-[420px]" />}>
      <AuthForm mode="signup" />
    </Suspense>
  );
}
