import "server-only";

export interface ProxySource {
  outputHost(host: string): boolean;
  outputHeaders?(): Record<string, string>;
}

const fail = (status: number, code: string, message: string) => Response.json({ code, message }, { status, headers: { "Cache-Control": "no-store" } });

/** Hosts that are never fetched, even after a redirect. */
function unsafeHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, "");
  return h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local") || h.endsWith(".internal") || /^[\d.]+$/.test(h) || h.includes(":");
}

const PUBLIC_CDN = /(^|\.)fal\.media$|(^|\.)replicate\.delivery$/;

/**
 * Downloads a generated file from a provider's own CDN and streams it through.
 * Only that provider's output hosts are allowed (no open proxy). Credentials go
 * only to those hosts. At most 3 redirects, each re-checked.
 */
export async function proxyDownload(request: Request, source: ProxySource, rawUrl: unknown, opts: { types: RegExp; maxBytes: number; noun: string; timeoutMs: number }): Promise<Response> {
  let url: URL;
  try {
    url = new URL(String(rawUrl));
  } catch {
    return fail(400, "bad_request", `Invalid ${opts.noun} address.`);
  }
  if (!source.outputHost(url.host)) return fail(400, "bad_request", "That address is not one of this provider's output hosts.");
  // Plain http is accepted only for a test override host (FAL_QUEUE_URL etc.), never for the real CDNs.
  const testHost = url.protocol === "http:" && !PUBLIC_CDN.test(url.hostname);
  if (url.protocol !== "https:" && !testHost) return fail(400, "bad_request", `Only HTTPS ${opts.noun} addresses are allowed.`);

  let res: Response | null = null;
  try {
    for (let hop = 0; hop < 4; hop++) {
      const trusted = source.outputHost(url.host);
      if (!trusted && (url.protocol !== "https:" || unsafeHost(url.hostname))) return fail(400, "bad_request", `The ${opts.noun} redirected to an address that is not allowed.`);
      res = await fetch(url, { headers: trusted ? (source.outputHeaders?.() ?? {}) : {}, redirect: "manual", signal: AbortSignal.any([request.signal, AbortSignal.timeout(opts.timeoutMs)]) });
      const loc = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
      if (!loc) break;
      url = new URL(loc, url);
      res = null;
    }
  } catch {
    return fail(502, "unreachable", `Could not download the ${opts.noun} from the provider.`);
  }
  if (!res) return fail(502, "unreachable", `Too many redirects while downloading the ${opts.noun}.`);
  if (res.status === 404 || res.status === 410) return fail(410, "expired", `The provider has already deleted this ${opts.noun}.`);
  if (!res.ok || !res.body) return fail(502, "provider_error", `The provider returned ${res.status} for the ${opts.noun}.`);
  const type = res.headers.get("content-type")?.split(";")[0].trim().toLowerCase() ?? "";
  if (!opts.types.test(type)) return fail(502, "provider_error", `The provider returned something that is not a supported ${opts.noun}.`);
  const length = Number(res.headers.get("content-length") ?? 0);
  if (length > opts.maxBytes) return fail(413, "provider_error", `The ${opts.noun} is too large.`);

  // Stream through, stopping if the body grows past the limit.
  let seen = 0;
  const limit = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      seen += chunk.byteLength;
      if (seen > opts.maxBytes) controller.error(new Error("too large"));
      else controller.enqueue(chunk);
    },
  });
  const headers: Record<string, string> = { "Content-Type": type, "Cache-Control": "no-store" };
  if (length) headers["Content-Length"] = String(length);
  return new Response(res.body.pipeThrough(limit), { headers });
}
