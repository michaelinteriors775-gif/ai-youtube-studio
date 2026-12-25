import { connection } from "next/server";
import type { StatusResponse } from "@/lib/youtube/protocol";
import { myChannel } from "@/server/youtube/api";
import { configProblems, redirectUri, youtubeConfig } from "@/server/youtube/config";
import { YouTubeError } from "@/server/youtube/errors";
import { guardYouTube, noStore } from "@/server/youtube/route";
import { access, connectedScopes } from "@/server/youtube/session";

/** GET /api/youtube/status — configuration, connection and channel summary. Never returns tokens. */
export async function GET(request: Request) {
  await connection();
  const blocked = guardYouTube(request);
  if (blocked) return blocked;
  const problems = configProblems();
  const out: StatusResponse = { configured: !!youtubeConfig() && problems.length === 0, problems, redirectUri: redirectUri(request), connected: false, scopes: { manage: false, read: false, analytics: false }, channel: null, error: null };
  if (!out.configured) return Response.json(out, { headers: noStore });
  const scopes = await connectedScopes();
  if (!scopes) return Response.json(out, { headers: noStore });
  try {
    const a = await access(request);
    out.connected = true;
    out.scopes = a.scopes;
    out.channel = await myChannel(a.token, request.signal);
    if (!out.channel) out.error = "This Google account has no YouTube channel yet. Create one on youtube.com, then refresh.";
  } catch (e) {
    if (e instanceof YouTubeError && (e.code === "reconnect" || e.code === "not_connected")) {
      out.error = e.message;
    } else {
      out.connected = true;
      out.scopes = scopes;
      out.error = e instanceof YouTubeError ? e.message : "Couldn't reach YouTube.";
    }
  }
  return Response.json(out, { headers: noStore });
}
