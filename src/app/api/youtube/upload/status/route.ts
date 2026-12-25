import { connection } from "next/server";
import { uploadProgress } from "@/server/youtube/api";
import { errorResponse, ytFail } from "@/server/youtube/errors";
import { guardYouTube, noStore, readBody } from "@/server/youtube/route";
import { access, requireConfig } from "@/server/youtube/session";

/** POST /api/youtube/upload/status — body { handle }. How much of the file YouTube already has. */
export async function POST(request: Request) {
  await connection();
  const blocked = guardYouTube(request);
  if (blocked) return blocked;
  const parsed = await readBody(request, 6_000);
  if (!parsed.ok) return parsed.response;
  const handle = parsed.body.handle;
  if (typeof handle !== "string" || !handle) return ytFail(400, "bad_request", "Missing upload session.");
  try {
    const cfg = requireConfig();
    const { token } = await access(request, "manage");
    return Response.json(await uploadProgress(token, cfg.secret, handle, request.signal), { headers: noStore });
  } catch (e) {
    return errorResponse(e, "upload-status");
  }
}
