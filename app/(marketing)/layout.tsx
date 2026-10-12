import { SiteFooter } from "@/components/site/SiteFooter";
import { SiteHeader } from "@/components/site/SiteHeader";
import "@/components/site/site.css";

/**
 * Public site chrome. `.site` scopes the whole public design system (site.css), so none
 * of it reaches the signed-in app. The header is fixed and floats over each page's
 * opening; every page clears it in its own intro.
 */
/**
 * Daylight sections on or off, site-wide. "off" is the all-night version of the site,
 * kept as a one-line way back.
 */
const DAYLIGHT: "on" | "off" = "off";

export default function MarketingLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="site flex min-h-screen flex-col" data-daylight={DAYLIGHT}>
      <SiteHeader />
      <main className="flex-1">{children}</main>
      <SiteFooter />
    </div>
  );
}
