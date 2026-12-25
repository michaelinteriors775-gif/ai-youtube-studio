import { connection } from "next/server";
import { parseMeta } from "@/lib/youtube/model";
import { CHUNK_BYTES } from "@/lib/youtube/protocol";
import { sendChunk, startUpload } from "@/server/youtube/api";
import { appOrigin } from "@/server/youtube/config";
import { errorResponse, ytFail } from "@/server/youtube/errors";
import { guardYouTube, noStore, readBody } from "@/server/youtube/route";
import { access, requireConfig } from "@/server/youtube/session";

export const maxDuration = 60;

const MAX_FILE = 256 * 1024 ** 3;

/**
 * POST /api/youtube/upload — body { meta: VideoMeta, size, mime, notify }.
 * Opens a resumable upload session at YouTube and returns an encrypted handle
 * for it. The video file itself never passes through here in one piece.
 */
export async function POST(request: Request) {
  await connection();
  const blocked = guardYouTube(request);
  if (blocked) return blocked;
  const parsed = await readBody(request, 64_000);
  if (!parsed.ok) return parsed.response;
  const b = parsed.body;
  const meta = parseMeta(b.meta);
  if (!meta.ok) return ytFail(400, "bad_request", meta.message);
  const size = typeof b.size === "number" && Number.isInteger(b.size) ? b.size : 0;
  if (size <= 0 || size > MAX_FILE) return ytFail(400, "bad_request", "The video file size isn't valid (YouTube accepts up to 256 GB).");
  const mime = typeof b.mime === "string" && /^video\/[\w.+-]+$/.test(b.mime) ? b.mime : "application/octet-stream";
  try {
    const cfg = requireConfig();
    const { token } = await access(request, "manage");
    const handle = await startUpload(token, cfg.secret, meta.meta, size, mime, b.notify !== false, appOrigin(request));
    return Response.json({ handle }, { headers: noStore });
  } catch (e) {
    return errorResponse(e, "upload-start");
  }
}

/**
 * PUT /api/youtube/upload — one chunk of the file.
 * Headers: X-Upload-Handle (from POST), X-Upload-Offset (first byte). Body: raw bytes, at most 4 MiB.
 * Returns { done: false, next } or { done: true, video }.
 */
export async function PUT(request: Request) {
  await connection();
  const blocked = guardYouTube(request);
  if (blocked) return blocked;
  const handle = request.headers.get("x-upload-handle") ?? "";
  const start = Number(request.headers.get("x-upload-offset"));
  if (!handle || handle.length > 4000 || !Number.isInteger(start) || start < 0) return ytFail(400, "bad_request", "Missing upload session or offset.");
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > CHUNK_BYTES) return ytFail(413, "bad_request", "That part of the file is too large.");
  const bytes = await request.arrayBuffer();
  if (bytes.byteLength > CHUNK_BYTES) return ytFail(413, "bad_request", "That part of the file is too large.");
  try {
    const cfg = requireConfig();
    const { token } = await access(request, "manage");
    return Response.json(await sendChunk(token, cfg.secret, handle, start, bytes, request.signal), { headers: noStore });
  } catch (e) {
    return errorResponse(e, "upload-chunk");
  }
}
