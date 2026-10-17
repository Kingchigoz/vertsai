import type { Metadata } from "next";
import { cookies } from "next/headers";
import { Caveat, Geist, Geist_Mono } from "next/font/google";

import { THEME_COOKIE, resolveTheme } from "@/lib/theme";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

/**
 * The brand's handwriting.
 *
 * Vertsai's artwork carries hand-lettered lines — on the coffee cups, across the coach
 * cards, over the whiteboard — and the Coach screen sets two of them as live type. A serif
 * italic stands in for that badly: the point of the lettering is that a person wrote it.
 * Rationed to those accents; nothing structural is ever set in it.
 */
const caveat = Caveat({
  variable: "--font-hand",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: {
    default: "Vertsai: develop the trader behind the trade",
    template: "%s · Vertsai",
  },
  description:
    "Vertsai is a trader-development platform. It turns your trading history into evidence-based opportunities to improve how you behave under uncertainty, pressure and risk.",
};

/**
 * Root layout owns the document and nothing visual — each zone brings its own chrome.
 *
 * The one exception is the theme, and it has to be here because it has to be early. A theme
 * decided in the browser arrives after the first paint, which means the page opens in one
 * system and repaints into the other; deciding it from the cookie on the server puts the
 * answer in the first byte and there is nothing to repaint. That is the whole reason this
 * layout reads a cookie at all.
 *
 * The attribute is stamped on every route, signed-in or not, and costs the marketing site
 * nothing: the light layer only takes effect inside `[data-environment="depth"]`, which only
 * the authenticated shell enters. Absent or malformed cookie resolves to DEFAULT_THEME (dark).
 */
export default async function RootLayout({ children }: LayoutProps<"/">) {
  const theme = resolveTheme((await cookies()).get(THEME_COOKIE)?.value);

  return (
    <html
      lang="en"
      data-theme={theme}
      className={`${geistSans.variable} ${geistMono.variable} ${caveat.variable} h-full`}
    >
      <body className="bg-bg text-text min-h-full font-sans">{children}</body>
    </html>
  );
}
