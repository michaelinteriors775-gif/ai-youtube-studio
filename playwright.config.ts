import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests run against a production build (`npm run build` first) with
 * every provider key blanked, so they check what a fresh deployment shows: the
 * free features working and setup screens for the rest. No real AI or Google
 * calls are made.
 *
 * Locally, PW_CHANNEL=chrome (or msedge) uses an installed browser instead of
 * Playwright's own (`npx playwright install chromium`).
 */
const PORT = Number(process.env.E2E_PORT ?? 3200);
const blank = Object.fromEntries(
  [
    "ANTHROPIC_API_KEY", "OPENAI_COMPAT_BASE_URL", "OPENAI_COMPAT_API_KEY", "OLLAMA_BASE_URL", "ELEVENLABS_API_KEY",
    "CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_API_TOKEN", "OPENAI_API_KEY", "REPLICATE_API_TOKEN", "FAL_KEY",
    "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "AUTH_SECRET", "STUDIO_BASIC_AUTH",
  ].map((k) => [k, ""]),
);

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
    channel: process.env.PW_CHANNEL || undefined,
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], channel: process.env.PW_CHANNEL || undefined }, testIgnore: /responsive\.spec\.ts/ },
    { name: "mobile", use: { ...devices["Pixel 7"], channel: process.env.PW_CHANNEL || undefined }, testMatch: /responsive\.spec\.ts/ },
  ],
  webServer: {
    command: `npx next start -p ${PORT}`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
    env: blank,
  },
});
