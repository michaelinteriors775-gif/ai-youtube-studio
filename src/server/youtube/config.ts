import "server-only";

/**
 * Google OAuth and YouTube API settings, read from the environment at request
 * time. Secrets never leave the server: the browser only ever sees whether
 * YouTube is configured and the redirect URI to register.
 */

export const SCOPES = {
  /** Upload, edit metadata, thumbnails, captions and playlists. */
  manage: "https://www.googleapis.com/auth/youtube.force-ssl",
  /** Read channel details and the uploads list (also required by the Analytics API). */
  read: "https://www.googleapis.com/auth/youtube.readonly",
  /** Views, watch time and subscribers. */
  analytics: "https://www.googleapis.com/auth/yt-analytics.readonly",
} as const;

export const ALL_SCOPES = [SCOPES.manage, SCOPES.read, SCOPES.analytics];

export interface GoogleEndpoints {
  auth: string;
  token: string;
  revoke: string;
  data: string;
  upload: string;
  analytics: string;
}

const REAL: GoogleEndpoints = {
  auth: "https://accounts.google.com/o/oauth2/v2/auth",
  token: "https://oauth2.googleapis.com/token",
  revoke: "https://oauth2.googleapis.com/revoke",
  data: "https://www.googleapis.com/youtube/v3",
  upload: "https://www.googleapis.com/upload/youtube/v3",
  analytics: "https://youtubeanalytics.googleapis.com/v2",
};

/**
 * GOOGLE_MOCK_BASE_URL points every Google call at a local test server. It is
 * honoured only for loopback addresses, so a misconfigured deployment can't
 * send tokens anywhere but Google.
 */
export function endpoints(env: NodeJS.ProcessEnv = process.env): GoogleEndpoints {
  const mock = env.GOOGLE_MOCK_BASE_URL?.trim();
  if (mock) {
    try {
      const u = new URL(mock);
      if (u.hostname === "127.0.0.1" || u.hostname === "localhost" || u.hostname === "[::1]") {
        const b = mock.replace(/\/$/, "");
        return { auth: `${b}/auth`, token: `${b}/token`, revoke: `${b}/revoke`, data: `${b}/youtube/v3`, upload: `${b}/upload/youtube/v3`, analytics: `${b}/analytics/v2` };
      }
    } catch {
      /* ignore and use Google */
    }
  }
  return REAL;
}

export interface YouTubeConfig {
  clientId: string;
  clientSecret: string;
  secret: string;
}

export const REQUIRED_ENV = ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "AUTH_SECRET"] as const;

export function youtubeConfig(env: NodeJS.ProcessEnv = process.env): YouTubeConfig | null {
  const clientId = env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = env.GOOGLE_CLIENT_SECRET?.trim();
  const secret = env.AUTH_SECRET?.trim();
  if (!clientId || !clientSecret || !secret) return null;
  return { clientId, clientSecret, secret };
}

/** Problems with the configuration that the setup screen should show. */
export function configProblems(env: NodeJS.ProcessEnv = process.env): string[] {
  const out: string[] = [];
  for (const k of REQUIRED_ENV) if (!env[k]?.trim()) out.push(`${k} is not set.`);
  const s = env.AUTH_SECRET?.trim();
  if (s && s.length < 32) out.push("AUTH_SECRET must be at least 32 characters (try: openssl rand -base64 32).");
  return out;
}

/** The studio's own origin as the browser sees it. */
export function appOrigin(request: Request): string {
  const h = request.headers;
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const proto = h.get("x-forwarded-proto")?.split(",")[0]?.trim() ?? new URL(request.url).protocol.replace(":", "");
  return host ? `${proto}://${host}` : new URL(request.url).origin;
}

export function redirectUri(request: Request, env: NodeJS.ProcessEnv = process.env): string {
  return env.GOOGLE_REDIRECT_URI?.trim() || `${appOrigin(request)}/api/youtube/callback`;
}
