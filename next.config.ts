import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async headers() {
    // Full CSP (including script-src) is deferred to SEC-CSP-001 after launch.
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
    ];
  },
  experimental: {
    // 2 MiB CSV ceiling plus multipart overhead. Parser limits remain authoritative.
    serverActions: { bodySizeLimit: "2200kb" },
    /*
     * A visited page is kept for five minutes, so going back to it draws it at once instead of a
     * loading screen, the way high-end apps behave. components/app/RouteFreshness brings a kept
     * page up to date in the background when it is shown (keep KEPT_FOR_MS there equal to this),
     * and a save that changes data clears the kept pages (revalidatePath).
     */
    staleTimes: { dynamic: 300 },
  },
  /*
   * `next dev` logs every Server Function call with its arguments. Those arguments include
   * limited-use App Check tokens and what traders write to their coach, neither of which may
   * reach a log. Development only: production never logs them.
   */
  logging: { serverFunctions: false },
};

export default nextConfig;
