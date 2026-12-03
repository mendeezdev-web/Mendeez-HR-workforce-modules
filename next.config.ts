import type { NextConfig } from "next";
import path from "node:path";

// Headers every response carries. The app is an internal dashboard: it must not be framed by another site (clickjacking),
// and browsers should not guess a file's type. A full Content-Security-Policy is not set here, because Next.js relies on
// inline scripts that a strict policy would block; add one with a nonce when that work is scheduled.
const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const nextConfig: NextConfig = {
  serverExternalPackages: ["mssql", "tedious"],
  turbopack: { root: path.join(__dirname) },
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
