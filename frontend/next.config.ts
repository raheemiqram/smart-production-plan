import type { NextConfig } from "next";

// Server-side target for the same-origin `/api/v1` proxy. Rewrites are resolved at build time
// for `next build`, so set API_INTERNAL_URL in the build environment (e.g. http://api:8000 in Docker).
const apiInternal = (process.env.API_INTERNAL_URL || "http://localhost:8000").replace(/\/$/, "");

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  agentRules: false,
  devIndicators: false,
  experimental: { agentUpgrade: false },
  async rewrites() {
    return [
      { source: "/api/v1/:path*", destination: `${apiInternal}/api/v1/:path*` },
      { source: "/health", destination: `${apiInternal}/health` },
    ];
  },
};

export default nextConfig;
