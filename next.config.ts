import type { NextConfig } from "next";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

/**
 * A fingerprint of the data code (everything under lib/). Saved feeds (lib/services/feed-store.ts) are tied to it, so a
 * deploy that only changes pages or components keeps every saved copy, while any change to the code that builds or reads
 * a feed starts from fresh copies: an old copy never meets code that expects another shape. Line endings are ignored so
 * a Windows checkout gives the same fingerprint.
 */
function dataCodeFingerprint(): string {
  const hash = createHash("sha256");
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(ts|tsx|json)$/.test(entry.name)) {
        hash.update(path.relative(__dirname, full).split(path.sep).join("/"));
        hash.update(readFileSync(full, "utf8").replace(/\r\n/g, "\n"));
      }
    }
  };
  walk(path.join(__dirname, "lib"));
  return hash.digest("hex").slice(0, 16);
}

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
  env: { FEED_FORMAT: dataCodeFingerprint() },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
