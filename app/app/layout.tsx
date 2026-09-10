import { Sidebar } from "@/components/layout/Sidebar";
import { MobileNav } from "@/components/layout/MobileNav";

/**
 * The private application shell. Everything under /app renders inside this frame.
 *
 * There is deliberately no desktop top bar yet: with no accounts, a top bar would
 * be an empty strip or would have to invent a user. It arrives with authentication.
 */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col lg:flex-row">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <MobileNav />
        <main className="flex-1 px-5 pb-24 sm:px-10">{children}</main>
      </div>
    </div>
  );
}
