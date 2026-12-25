import { connection } from "next/server";
import { isTaskId, isTextProviderId, type StreamEvent } from "@/lib/ai/protocol";
import { resolveTextProvider } from "@/server/ai";
import { buildPrompt, InputError } from "@/server/ai/prompts";
import { ProviderError } from "@/server/ai/types";
import { checkRateLimit, declaresTooLarge, isSameOrigin } from "@/server/guard";

/** Long scripts and storyboards can stream for a few minutes. */
export const maxDuration = 300;

const MAX_BODY_BYTES = 400_000;

/**
 * POST /api/ai/text
 * Body: { task, input, provider? }. Streams newline-delimited JSON StreamEvents.
 * Only the tasks defined in server/ai/prompts.ts can be run; provider
 * credentials stay on the server.
 */
export async function POST(request: Request) {
  await connection();

  if (!isSameOrigin(request)) return fail(403, "forbidden", "Requests must come from the studio itself.");

  const limited = checkRateLimit(request);
  if (limited) return fail(429, "rate_limited", `Too many AI requests. Try again in ${limited} seconds.`);

  if (declaresTooLarge(request, MAX_BODY_BYTES)) return fail(413, "bad_request", "The request is too large. Shorten the script or selection.");
  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) return fail(413, "bad_request", "The request is too large. Shorten the script or selection.");

  let body: { task?: unknown; input?: unknown; provider?: unknown };
  try {
    body = JSON.parse(raw);
  } catch {
    return fail(400, "bad_request", "Malformed request.");
  }
  if (!isTaskId(body.task)) return fail(400, "bad_request", "Unknown AI task.");
  if (body.provider !== undefined && !isTextProviderId(body.provider)) return fail(400, "bad_request", "Unknown provider.");

  let spec;
  let provider;
  try {
    spec = buildPrompt(body.task, body.input as never);
    provider = resolveTextProvider(body.provider);
  } catch (e) {
    if (e instanceof InputError) return fail(400, "bad_request", e.message);
    if (e instanceof ProviderError) return fail(e.code === "not_configured" ? 503 : 400, e.code, e.message);
    throw e;
  }

  const encoder = new TextEncoder();
  const signal = request.signal;
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: StreamEvent) => {
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
        } catch {
          /* client went away */
        }
      };
      send({ type: "start", provider: provider.id, providerName: provider.name, model: provider.model });
      try {
        for await (const chunk of provider.generate(spec, signal)) {
          if (chunk.type === "text") send({ type: "text", text: chunk.text });
          else send({ type: "done", stopReason: chunk.stopReason, usage: chunk.usage });
        }
      } catch (e) {
        if (e instanceof ProviderError) send({ type: "error", code: e.code, message: e.message });
        else {
          console.error("[ai/text] unexpected error", e);
          send({ type: "error", code: "provider_error", message: "The AI request failed unexpectedly." });
        }
      } finally {
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Accel-Buffering": "no",
    },
  });
}

function fail(status: number, code: string, message: string) {
  return Response.json({ type: "error", code, message }, { status, headers: { "Cache-Control": "no-store" } });
}
