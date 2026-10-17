import type { Viewport } from "next";

import { SiteFooter } from "@/components/site/SiteFooter";
import { SiteHeader } from "@/components/site/SiteHeader";
import "@/components/site/site.css";

/**
 * Public tab titles, said without a dash or a middle dot. The root layout's template is
 * shared with the signed-in app and stays as it is; this one replaces it for every public
 * page, and the homepage sets its own title outright.
 */
export const metadata = {
  title: { template: "%s | Vertsai" },
};

/**
 * The public site paints its own night and daylight sections (site.css), so the browser must
 * not repaint it. `only light` is the declared opt-out from phone browsers' automatic dark
 * mode, which otherwise darkens the daylight sections on its own (MOBILE-GLITCH-001). It is
 * emitted as a meta tag only; site.css is untouched, so no control inside a night section
 * changes look.
 */
export const viewport: Viewport = {
  colorScheme: "only light",
};

/**
 * Public site chrome. `.site` scopes the whole public design system (site.css), so none
 * of it reaches the signed-in app. The header is fixed and floats over each page's
 * opening; every page clears it in its own intro.
 */
/**
 * Daylight sections on or off, site-wide. "off" is the all-night version of the site,
 * kept as a one-line way back.
 */
const DAYLIGHT: "on" | "off" = "on";

export default function MarketingLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="site flex min-h-screen flex-col" data-daylight={DAYLIGHT}>
      <SiteHeader />
      <main className="flex-1">{children}</main>
      <SiteFooter />
    </div>
  );
}
