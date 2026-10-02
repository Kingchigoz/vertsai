import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // 2 MiB CSV ceiling plus multipart overhead. Parser limits remain authoritative.
  experimental: { serverActions: { bodySizeLimit: "2200kb" } },
};

export default nextConfig;
