import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: {
    default: "Vertsai — Develop the trader behind the trade.",
    template: "%s · Vertsai",
  },
  description:
    "Vertsai is a trader-development platform. It turns your trading history into evidence-based opportunities to improve how you behave under uncertainty, pressure and risk.",
};

/** Root layout owns the document and nothing visual — each zone brings its own chrome. */
export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full`}
    >
      <body className="bg-bg text-text min-h-full font-sans">{children}</body>
    </html>
  );
}
