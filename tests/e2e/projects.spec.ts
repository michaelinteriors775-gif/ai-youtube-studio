import { expect, test } from "@playwright/test";
import { createProject } from "./helpers";

test("a new project is saved in the browser and survives a reload", async ({ page }) => {
  await createProject(page, "E2E Lost Cities");
  await page.goto("/projects");
  await expect(page.getByText("E2E Lost Cities").first()).toBeVisible();
  await page.reload();
  await expect(page.getByText("E2E Lost Cities").first()).toBeVisible();
});

test("an imported image appears in the Asset Library and persists", async ({ page }) => {
  await page.goto("/assets");
  // A 1×1 PNG.
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Choose files" }).click();
  await (await chooser).setFiles({ name: "e2e-pixel.png", mimeType: "image/png", buffer: png });
  // The library item (not the import progress list, which shows the name while it is still saving).
  const item = page.getByRole("button", { name: "e2e-pixel, image" });
  await expect(item).toBeVisible({ timeout: 15_000 });
  await page.reload();
  await expect(item).toBeVisible();
});

