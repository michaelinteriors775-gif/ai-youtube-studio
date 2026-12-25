import { expect, test } from "@playwright/test";

test.describe("without provider keys", () => {
  test("the integrations API reports nothing configured and leaks no secrets", async ({ request }) => {
    const res = await request.get("/api/integrations", { headers: { "sec-fetch-site": "same-origin" } });
    expect(res.status()).toBe(200);
    const body = await res.text();
    const json = JSON.parse(body) as { providers: { id: string; configured: boolean }[] };
    expect(json.providers.length).toBeGreaterThan(5);
    for (const p of json.providers) if (p.id !== "browser") expect(p.configured, p.id).toBe(false);
    expect(body).not.toMatch(/sk-|secret-value|Bearer /);
  });

  test("the AI Assistant shows setup instead of answering", async ({ page }) => {
    await page.goto("/assistant");
    await expect(page.getByText(/No text AI provider is configured|Set up an AI provider/).first()).toBeVisible();
  });

  test("the Channel Manager shows YouTube setup steps", async ({ page }) => {
    await page.goto("/channel");
    await expect(page.getByRole("heading", { name: "Set up YouTube access" })).toBeVisible();
    await expect(page.getByText("GOOGLE_CLIENT_ID is not set.")).toBeVisible();
  });

  test("connecting YouTube explains that it isn't set up", async ({ page }) => {
    await page.goto("/api/youtube/connect");
    await expect(page).toHaveURL(/\/channel/);
    await expect(page.getByText(/isn.t set up on this server/).first()).toBeVisible();
  });

  test("AI text requests fail clearly rather than returning made-up output", async ({ request, baseURL }) => {
    const res = await request.post("/api/ai/text", {
      headers: { origin: baseURL!, "content-type": "application/json" },
      data: { task: "script.titles", input: { topic: "x" } },
    });
    expect(res.status()).toBeGreaterThanOrEqual(400);
    expect((await res.json()).code).toBeTruthy();
  });
});
