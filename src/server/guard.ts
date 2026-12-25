import "server-only";

/**
 * Light protection for endpoints that spend money on the operator's provider
 * accounts. This is not authentication: for a public deployment, also set
 * STUDIO_BASIC_AUTH (see src/proxy.ts) so only you can open the studio.
 */

/** Rejects cross-site browser requests (another site making a visitor's browser call our API). */
export function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

const WINDOW_MS = 60_000;
const hits = new Map<string, number[]>();

/**
 * Sliding-window limit per client IP, held in memory. On serverless platforms
 * each instance keeps its own window, so treat this as a brake on runaway
 * loops rather than a hard quota. Returns seconds to wait when limited.
 */
export interface RateLimitOptions {
  /** Separate counters per kind of work, e.g. "ai" or "voice". */
  bucket?: string;
  /** Env var holding the per-minute limit. */
  envVar?: string;
  fallback?: number;
}

export function checkRateLimit(request: Request, opts: RateLimitOptions = {}, env: NodeJS.ProcessEnv = process.env): number | null {
  const { bucket = "ai", envVar = "AI_RATE_LIMIT_PER_MINUTE", fallback = 30 } = opts;
  const limit = Number(env[envVar]) > 0 ? Number(env[envVar]) : fallback;
  // x-real-ip first: Vercel and most reverse proxies set it from the connection, while the
  // first x-forwarded-for entry can be supplied by the client when no proxy rewrites it.
  const ip = request.headers.get("x-real-ip")?.trim() || request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  const key = `${bucket}:${ip}`;
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < WINDOW_MS);
  if (recent.length >= limit) {
    hits.set(key, recent);
    return Math.max(1, Math.ceil((WINDOW_MS - (now - recent[0])) / 1000));
  }
  recent.push(now);
  hits.set(key, recent);
  if (hits.size > 5000) {
    for (const [k, v] of hits) if (v.every((t) => now - t >= WINDOW_MS)) hits.delete(k);
  }
  return null;
}

/**
 * True when the request says its body is larger than `maxBytes`. Checked before
 * reading, so an oversized body is refused without being buffered. Routes still
 * check the bytes they actually read, since the header can be absent.
 */
export function declaresTooLarge(request: Request, maxBytes: number): boolean {
  const declared = Number(request.headers.get("content-length") ?? 0);
  return Number.isFinite(declared) && declared > maxBytes;
}
