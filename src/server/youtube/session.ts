import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { ALL_SCOPES, appOrigin, endpoints, redirectUri, SCOPES, youtubeConfig, type YouTubeConfig } from "./config";
import { YouTubeError } from "./errors";
import { seal, unseal } from "./seal";
import type { ScopeState } from "@/lib/youtube/protocol";

/**
 * The Google connection lives in one encrypted, HttpOnly cookie scoped to
 * /api/youtube: page scripts can't read it and other routes never receive it.
 * Each browser connects its own channel; nothing is stored on the server.
 */

const TOKEN_COOKIE = "kiln_yt";
const FLOW_COOKIE = "kiln_yt_flow";
const COOKIE_PATH = "/api/youtube";
const TOKEN_MAX_AGE = 60 * 60 * 24 * 180;

interface Tokens {
  /** Refresh token. */
  r: string;
  /** Access token and its expiry (ms). */
  a: string;
  e: number;
  /** Granted scopes. */
  s: string[];
}

interface Flow {
  state: string;
  verifier: string;
  redirect: string;
  returnTo: string;
  at: number;
}

export function requireConfig(): YouTubeConfig {
  const cfg = youtubeConfig();
  if (!cfg) throw new YouTubeError(503, "not_configured", "YouTube isn't set up on this server yet. See Settings → Integrations.");
  if (cfg.secret.length < 32) throw new YouTubeError(503, "not_configured", "AUTH_SECRET must be at least 32 characters.");
  return cfg;
}

function secure(request: Request) {
  return appOrigin(request).startsWith("https:");
}

export function scopeState(scopes: string[]): ScopeState {
  return { manage: scopes.includes(SCOPES.manage), read: scopes.includes(SCOPES.read) || scopes.includes(SCOPES.manage), analytics: scopes.includes(SCOPES.analytics) };
}

/** Builds the Google consent URL and remembers state + PKCE verifier in a short-lived cookie. */
export async function beginConnect(request: Request, returnTo: string): Promise<string> {
  const cfg = requireConfig();
  const verifier = randomBytes(48).toString("base64url");
  const state = randomBytes(24).toString("base64url");
  const redirect = redirectUri(request);
  const flow: Flow = { state, verifier, redirect, returnTo: safeReturn(returnTo), at: Date.now() };
  const jar = await cookies();
  jar.set(FLOW_COOKIE, seal(flow, cfg.secret, "flow"), { httpOnly: true, sameSite: "lax", secure: secure(request), path: COOKIE_PATH, maxAge: 600 });
  const url = new URL(endpoints().auth);
  url.search = new URLSearchParams({
    client_id: cfg.clientId,
    redirect_uri: redirect,
    response_type: "code",
    scope: ALL_SCOPES.join(" "),
    access_type: "offline",
    // Always ask, so Google returns a refresh token even on a reconnect.
    prompt: "consent",
    include_granted_scopes: "true",
    state,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
  }).toString();
  return url.toString();
}

/**
 * A path on this site to return to after connecting. Parsed the way the browser
 * will, so "//host", "/\host" and similar can't send the user elsewhere.
 */
export function safeReturn(p: string): string {
  if (!p.startsWith("/") || p.length > 200) return "/channel";
  try {
    const u = new URL(p, "http://studio.invalid");
    return u.origin === "http://studio.invalid" ? u.pathname + u.search + u.hash : "/channel";
  } catch {
    return "/channel";
  }
}

/** Completes the flow from Google's redirect. Returns where to send the user. */
export async function finishConnect(request: Request): Promise<string> {
  const cfg = requireConfig();
  const params = new URL(request.url).searchParams;
  const jar = await cookies();
  const flow = unseal<Flow>(jar.get(FLOW_COOKIE)?.value, cfg.secret, "flow");
  jar.set(FLOW_COOKIE, "", { path: COOKIE_PATH, maxAge: 0 });
  if (!flow || Date.now() - flow.at > 600_000) throw new YouTubeError(400, "flow_expired", "The sign-in took too long or was started in another browser. Try connecting again.");
  if (params.get("state") !== flow.state) throw new YouTubeError(400, "state_mismatch", "The sign-in response didn't match this browser's request, so it was ignored. Try again.");
  const err = params.get("error");
  if (err) throw new YouTubeError(400, err, err === "access_denied" ? "You cancelled the Google sign-in, so nothing was connected." : `Google returned an error: ${err}.`);
  const code = params.get("code");
  if (!code) throw new YouTubeError(400, "bad_request", "Google didn't return an authorization code.");

  const res = await fetch(endpoints().token, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code, client_id: cfg.clientId, client_secret: cfg.clientSecret, redirect_uri: flow.redirect, grant_type: "authorization_code", code_verifier: flow.verifier }),
    cache: "no-store",
  });
  const j = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; refresh_token?: string; scope?: string; error?: string; error_description?: string };
  if (!res.ok || !j.access_token) throw new YouTubeError(400, j.error ?? "token_error", j.error === "redirect_uri_mismatch" ? "The redirect URI isn't registered in your Google OAuth client." : `Google didn't issue a token${j.error_description ? `: ${j.error_description}` : "."}`);
  if (!j.refresh_token) throw new YouTubeError(400, "no_refresh_token", "Google didn't return a long-lived token. Remove Kiln Studio at myaccount.google.com/permissions and connect again.");
  const scopes = (j.scope ?? "").split(/\s+/).filter(Boolean);
  await writeTokens(request, { r: j.refresh_token, a: j.access_token, e: Date.now() + (j.expires_in ?? 3600) * 1000, s: scopes });
  return flow.returnTo;
}

async function writeTokens(request: Request, t: Tokens) {
  const cfg = requireConfig();
  const jar = await cookies();
  jar.set(TOKEN_COOKIE, seal(t, cfg.secret, "tokens"), { httpOnly: true, sameSite: "lax", secure: secure(request), path: COOKIE_PATH, maxAge: TOKEN_MAX_AGE });
}

async function readTokens(): Promise<Tokens | null> {
  const cfg = youtubeConfig();
  if (!cfg) return null;
  const jar = await cookies();
  return unseal<Tokens>(jar.get(TOKEN_COOKIE)?.value, cfg.secret, "tokens");
}

export async function clearTokens() {
  const jar = await cookies();
  jar.set(TOKEN_COOKIE, "", { path: COOKIE_PATH, maxAge: 0 });
}

export interface Access {
  token: string;
  scopes: ScopeState;
}

/** A valid access token for this browser's connection, refreshed when needed. */
export async function access(request: Request, need?: keyof ScopeState): Promise<Access> {
  const cfg = requireConfig();
  const t = await readTokens();
  if (!t) throw new YouTubeError(401, "not_connected", "Connect your YouTube channel first.");
  const scopes = scopeState(t.s);
  if (need && !scopes[need]) throw new YouTubeError(403, "insufficientPermissions", need === "analytics" ? "Analytics wasn't allowed when you connected. Disconnect and connect again, ticking the YouTube Analytics box." : "Managing videos wasn't allowed when you connected. Disconnect and connect again, leaving every box ticked.");
  if (t.e > Date.now() + 60_000) return { token: t.a, scopes };

  const res = await fetch(endpoints().token, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: cfg.clientId, client_secret: cfg.clientSecret, grant_type: "refresh_token", refresh_token: t.r }),
    cache: "no-store",
    signal: request.signal,
  });
  const j = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; refresh_token?: string; scope?: string; error?: string };
  if (!res.ok || !j.access_token) {
    if (j.error === "invalid_grant") {
      await clearTokens();
      throw new YouTubeError(401, "reconnect", "Google ended this connection (access was removed, or it expired while your Google app is in Testing). Connect again.");
    }
    throw new YouTubeError(502, "provider_error", "Couldn't refresh the Google connection. Try again.", true);
  }
  const next: Tokens = { r: j.refresh_token ?? t.r, a: j.access_token, e: Date.now() + (j.expires_in ?? 3600) * 1000, s: j.scope ? j.scope.split(/\s+/) : t.s };
  await writeTokens(request, next);
  return { token: next.a, scopes: scopeState(next.s) };
}

export async function connectedScopes(): Promise<ScopeState | null> {
  const t = await readTokens();
  return t ? scopeState(t.s) : null;
}

/** Revokes the grant at Google (best effort) and forgets it here. */
export async function disconnect(): Promise<boolean> {
  const t = await readTokens();
  await clearTokens();
  if (!t) return true;
  try {
    const res = await fetch(endpoints().revoke, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token: t.r }), cache: "no-store" });
    return res.ok;
  } catch {
    return false;
  }
}
