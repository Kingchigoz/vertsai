import { Suspense } from "react";

import { AuthForm } from "@/components/auth/AuthForm";

export const metadata = { title: "Log in" };

export default function Page() {
  // AuthForm reads the validated `next` parameter, so it needs a Suspense boundary.
  return (
    <Suspense fallback={<div className="mt-12 h-[420px]" />}>
      <AuthForm mode="login" />
    </Suspense>
  );
}
