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
// and browsers should not guess a file's type.
//
// Content-Security-Policy: scripts and styles keep 'unsafe-inline' because Next.js writes inline scripts and the UI
// library writes inline styles; a nonce-based policy is the stricter next step. What this one does stop: the page being
// framed, a form posting to another site, a <base> tag redirecting links, plug-ins, and scripts loaded from any host
// but our own and Vercel's (Speed Insights). Pictures may come from https hosts (Shopify, Supabase storage) and from
// data: and blob: (previews before an upload).
//
// Strict-Transport-Security: browsers that have seen the site once refuse plain http for a year. Sent in production
// only, so a local http://localhost is never pinned.
//
// Permissions-Policy: location is allowed for our own pages (shop check-in, the walk and visit pins); "()" would switch
// it off for them too. The microphone is allowed for our own pages only (voice notes on Feedback). The camera stays off:
// photos are taken through the file picker, which does not need it.
const contentSecurityPolicy = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://va.vercel-scripts.com" + (process.env.NODE_ENV === "production" ? "" : " 'unsafe-eval'"),
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "media-src 'self' blob: https:",
  "font-src 'self' data:",
  "connect-src 'self' https://vitals.vercel-insights.com https://va.vercel-scripts.com" + (process.env.NODE_ENV === "production" ? "" : " ws: wss:"),
  "frame-ancestors 'none'",
  "form-action 'self'",
  "base-uri 'self'",
  "object-src 'none'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(self), geolocation=(self)" },
  ...(process.env.NODE_ENV === "production" ? [{ key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" }] : []),
];

const nextConfig: NextConfig = {
  serverExternalPackages: ["mssql", "tedious"],
  turbopack: { root: path.join(__dirname) },
  poweredByHeader: false,
  // a staff till reward is saved with a photo of every bill and the card slip; each photo is shrunk on the phone first
  experimental: { serverActions: { bodySizeLimit: "4mb" } },
  env: { FEED_FORMAT: dataCodeFingerprint() },
  // My Outlet > Today used to live here; old links and bookmarks keep working, with their ?shop=.
  async redirects() {
    return [{ source: "/outlets/red-november", destination: "/outlets/today", permanent: false }];
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
