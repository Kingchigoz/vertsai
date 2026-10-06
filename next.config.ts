import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // 2 MiB CSV ceiling plus multipart overhead. Parser limits remain authoritative.
  experimental: { serverActions: { bodySizeLimit: "2200kb" } },
  /*
   * `next dev` logs every Server Function call with its arguments. Those arguments include
   * limited-use App Check tokens and what traders write to their coach, neither of which may
   * reach a log. Development only: production never logs them.
   */
  logging: { serverFunctions: false },
};

export default nextConfig;
