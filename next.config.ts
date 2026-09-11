import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /*
   * Leave firebase-admin out of the server bundle and require it at runtime.
   *
   * Its transitive jwks-rsa uses CommonJS require() for jose, which is ESM-only.
   * Bundling the tree surfaced that as ERR_REQUIRE_ESM in Vercel's serverless runtime
   * — /login, /signup and /api/auth/session all returned 500 in production while
   *  building and running cleanly locally.
   */
  serverExternalPackages: ["firebase-admin"],
};

export default nextConfig;
