import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import { Logo } from "@/components/brand/Logo";
import { getSessionUser } from "@/lib/auth/session";

/** Auth stands alone — no app chrome, no marketing chrome, nothing to decide but the form. */
export default async function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Someone already signed in has no business on these pages.
  if (await getSessionUser()) {
    redirect("/app");
  }

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden px-6 py-24">
      {/*
       * The only way out of this zone, so it is stated plainly and sits where a
       * back control is looked for — top left, at full size.
       */}
      <Link
        href="/"
        className="text-muted hover:text-text group absolute top-6 left-5 z-10 inline-flex items-center gap-3 transition-colors duration-150 sm:top-10 sm:left-10"
      >
        <ArrowLeft
          className="size-7 transition-transform duration-150 group-hover:-translate-x-1"
          strokeWidth={1.5}
          aria-hidden="true"
        />
        <span className="text-body">Home</span>
      </Link>

      <div className="relative w-full max-w-sm">
        <Logo variant="horizontal" className="h-7 w-auto" priority />
        {children}
      </div>
    </div>
  );
}
