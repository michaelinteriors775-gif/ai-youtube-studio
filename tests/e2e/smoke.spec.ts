import { expect, test } from "@playwright/test";
import { PAGES, watchErrors } from "./helpers";

for (const { path, heading } of PAGES) {
  test(`${path} loads without errors`, async ({ page }) => {
    const errors = watchErrors(page);
    const res = await page.goto(path);
    expect(res?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1 }).first()).toHaveText(heading);
    await page.waitForLoadState("networkidle");
    expect(errors).toEqual([]);
  });
}

test("an unknown page shows a not-found page", async ({ page }) => {
  const res = await page.goto("/no-such-page");
  expect(res?.status()).toBe(404);
});
