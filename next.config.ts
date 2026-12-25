import type { NextConfig } from "next";

/**
 * Security headers for every response.
 *
 * The Content-Security-Policy limits framing, plugins, <base> and form targets.
 * It doesn't restrict scripts: a script policy would need per-request nonces,
 * which turns off static rendering for every page. The studio renders no
 * user HTML (no dangerouslySetInnerHTML), so that is the trade made here.
 *
 * HSTS leaves out includeSubDomains and preload, so a deployment on someone's
 * own domain can't lock other subdomains to HTTPS by accident. Browsers ignore
 * the header on http://localhost.
 */
const securityHeaders = [
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000" },
];

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
