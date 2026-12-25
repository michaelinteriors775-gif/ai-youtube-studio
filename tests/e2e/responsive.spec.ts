import { expect, test } from "@playwright/test";
import { PAGES } from "./helpers";

for (const { path } of PAGES) {
  test(`${path} fits a phone screen`, async ({ page }) => {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  });
}

test("the menu opens on a phone and navigates", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open navigation" }).first().click();
  await page.getByRole("link", { name: "Script Studio" }).click();
  await expect(page).toHaveURL(/\/script/);
});
