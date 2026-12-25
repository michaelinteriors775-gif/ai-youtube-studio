import { expect, test } from "@playwright/test";

test("money-spending APIs refuse requests from other sites", async ({ request }) => {
  for (const path of ["/api/ai/text", "/api/images/generate", "/api/voice/speak", "/api/video/generate", "/api/audio/sfx", "/api/youtube/upload"]) {
    const res = await request.post(path, { headers: { origin: "https://evil.example", "content-type": "application/json" }, data: {} });
    expect(res.status(), path).toBe(403);
  }
});

test("pages send security headers", async ({ request }) => {
  const res = await request.get("/");
  const h = res.headers();
  expect(h["x-content-type-options"]).toBe("nosniff");
  expect(h["referrer-policy"]).toBe("strict-origin-when-cross-origin");
  expect(h["x-frame-options"]).toBe("DENY");
  expect(h["permissions-policy"]).toContain("camera=()");
  expect(h["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(h["x-powered-by"]).toBeUndefined();
});

test("API responses are not cached", async ({ request }) => {
  const res = await request.get("/api/youtube/status", { headers: { "sec-fetch-site": "same-origin" } });
  expect(res.headers()["cache-control"]).toContain("no-store");
});
