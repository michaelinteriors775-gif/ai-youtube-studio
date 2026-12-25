import { connection } from "next/server";
import { categories } from "@/server/youtube/api";
import { errorResponse } from "@/server/youtube/errors";
import { guardYouTube, noStore } from "@/server/youtube/route";
import { access } from "@/server/youtube/session";

/** GET /api/youtube/categories?region=US&hl=en — categories a video can be assigned to. */
export async function GET(request: Request) {
  await connection();
  const blocked = guardYouTube(request);
  if (blocked) return blocked;
  const p = new URL(request.url).searchParams;
  const region = /^[A-Z]{2}$/.test(p.get("region") ?? "") ? p.get("region")! : "US";
  const hl = /^[A-Za-z-]{2,10}$/.test(p.get("hl") ?? "") ? p.get("hl")! : "en";
  try {
    const { token } = await access(request, "read");
    return Response.json({ categories: await categories(token, region, hl, request.signal) }, { headers: noStore });
  } catch (e) {
    return errorResponse(e, "categories");
  }
}
