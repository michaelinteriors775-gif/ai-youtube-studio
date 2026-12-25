import { connection } from "next/server";
import { guardYouTube, noStore } from "@/server/youtube/route";
import { disconnect } from "@/server/youtube/session";

/** POST /api/youtube/disconnect — revokes the Google grant and deletes the cookie. */
export async function POST(request: Request) {
  await connection();
  const blocked = guardYouTube(request);
  if (blocked) return blocked;
  const revoked = await disconnect();
  return Response.json({ revoked }, { headers: noStore });
}
