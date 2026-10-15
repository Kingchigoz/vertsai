import Link from "next/link";
import { ArrowLeft } from "lucide-react";

import { AuthAside } from "@/components/auth/AuthAside";
import { Logo } from "@/components/brand/Logo";

/**
 * Auth stands alone: no app chrome, no marketing chrome. From lg the form sits on the
 * left at a narrow measure and a quiet panel on the right says what you are signing up
 * for (or welcomes you back); below lg it is the form alone. Nothing moves.
 */
export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="grid min-h-screen lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="relative flex flex-col px-6 pt-6 pb-4 sm:px-10 sm:pt-8">
        {/*
         * The only way out of this zone, so it is stated plainly and sits where a
         * back control is looked for: top left, at full size.
         */}
        <Link
          href="/"
          className="text-muted hover:text-text group inline-flex w-max items-center gap-3 transition-colors duration-150"
        >
          <ArrowLeft
            className="size-6 transition-transform duration-150 group-hover:-translate-x-1"
            strokeWidth={1.5}
            aria-hidden="true"
          />
          <span className="text-body">Home</span>
        </Link>

        <div className="flex flex-1 items-center justify-center py-2">
          <div className="w-full max-w-sm">
            {/* From lg the logo sits at the top of the panel instead, so the form fits one screen. */}
            <Logo variant="horizontal" className="h-7 w-auto lg:hidden" priority />
            {children}
          </div>
        </div>
      </div>

      <AuthAside />
    </div>
  );
}
