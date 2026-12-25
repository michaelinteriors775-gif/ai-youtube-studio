import { describe, expect, it } from "vitest";
import { checkRateLimit, isSameOrigin } from "@/server/guard";
import { googleError } from "@/server/youtube/errors";
import { guardYouTube } from "@/server/youtube/route";

const req = (headers: Record<string, string>, method = "GET", url = "http://studio.test/api/x") => new Request(url, { method, headers: { host: "studio.test", ...headers } });

describe("same-origin check", () => {
  it("accepts the studio's own origin only", () => {
    expect(isSameOrigin(req({ origin: "http://studio.test" }))).toBe(true);
    expect(isSameOrigin(req({ origin: "https://evil.example" }))).toBe(false);
    expect(isSameOrigin(req({}))).toBe(false);
    expect(isSameOrigin(req({ origin: "not a url" }))).toBe(false);
  });
});

describe("rate limit", () => {
  it("allows the configured number of calls per minute per IP and bucket", () => {
    const env = { TEST_LIMIT: "2" } as unknown as NodeJS.ProcessEnv;
    const r = () => req({ "x-forwarded-for": "203.0.113.9" });
    const opts = { bucket: "test-bucket", envVar: "TEST_LIMIT" };
    expect(checkRateLimit(r(), opts, env)).toBeNull();
    expect(checkRateLimit(r(), opts, env)).toBeNull();
    expect(checkRateLimit(r(), opts, env)).toBeGreaterThan(0);
    expect(checkRateLimit(r(), { ...opts, bucket: "other-bucket" }, env)).toBeNull();
    expect(checkRateLimit(req({ "x-forwarded-for": "198.51.100.1" }), opts, env)).toBeNull();
  });
});

describe("YouTube route guard", () => {
  it("requires the studio's origin for writes", () => {
    expect(guardYouTube(req({ origin: "http://studio.test" }, "POST"))).toBeNull();
    expect(guardYouTube(req({}, "POST"))?.status).toBe(403);
    expect(guardYouTube(req({ origin: "https://evil.example" }, "PATCH"))?.status).toBe(403);
  });

  it("refuses cross-site reads", () => {
    expect(guardYouTube(req({ "sec-fetch-site": "same-origin" }))).toBeNull();
    expect(guardYouTube(req({ "sec-fetch-site": "cross-site" }))?.status).toBe(403);
    expect(guardYouTube(req({ origin: "https://evil.example" }))?.status).toBe(403);
  });
});

describe("Google error mapping", () => {
  const res = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

  it("explains known reasons in plain language", async () => {
    const e = await googleError(res(403, { error: { errors: [{ reason: "quotaExceeded" }], message: "Quota" } }), "Upload");
    expect(e.status).toBe(403);
    expect(e.message).toMatch(/quota/i);
  });

  it("asks to reconnect on 401 and marks 5xx and 429 as retryable", async () => {
    expect((await googleError(res(401, {}), "List")).code).toBe("reconnect");
    const e = await googleError(res(503, {}), "Upload");
    expect([e.status, e.retryable]).toEqual([502, true]);
    expect((await googleError(res(429, {}), "Upload")).status).toBe(429);
  });

  it("strips markup from Google's messages", async () => {
    const e = await googleError(res(400, { error: { message: "Bad <b>value</b>" } }), "Update");
    expect(e.message).toBe("Bad value");
  });
});

describe("return path after connecting YouTube", async () => {
  const { safeReturn } = await import("@/server/youtube/session");
  it("keeps paths on this site", () => {
    expect(safeReturn("/channel/prj_1?tab=x")).toBe("/channel/prj_1?tab=x");
  });
  it("refuses anything that leaves the site", () => {
    for (const p of ["//evil.example", "/\\evil.example", "/\\/evil.example", "https://evil.example", "evil", "/\t/evil.example"]) expect(safeReturn(p), p).toBe("/channel");
  });
});
