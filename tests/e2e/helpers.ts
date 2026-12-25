import { expect, type Page } from "@playwright/test";

/** Every page in the sidebar, with the heading it shows. */
export const PAGES: { path: string; heading: RegExp }[] = [
  { path: "/", heading: /./ },
  { path: "/projects", heading: /My Projects/ },
  { path: "/assets", heading: /Asset Library/ },
  { path: "/calendar", heading: /Content Calendar/ },
  { path: "/assistant", heading: /AI Assistant/ },
  { path: "/script", heading: /Script Studio/ },
  { path: "/storyboard", heading: /Storyboard/ },
  { path: "/images", heading: /Image Studio/ },
  { path: "/animation", heading: /Animation Studio/ },
  { path: "/voice", heading: /Voice Studio/ },
  { path: "/editor", heading: /Video Editor/ },
  { path: "/thumbnails", heading: /Thumbnail Studio/ },
  { path: "/audio", heading: /Music & Sound/ },
  { path: "/seo", heading: /YouTube SEO/ },
  { path: "/channel", heading: /Channel Manager/ },
  { path: "/settings", heading: /Settings/ },
];

/** Collects uncaught errors and console errors for the page's lifetime. */
export function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(`console: ${m.text()}`);
  });
  return errors;
}

export async function createProject(page: Page, name: string) {
  await page.goto("/projects");
  await page.getByRole("button", { name: "New project" }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Name").fill(name);
  await dialog.getByRole("button", { name: "Create project" }).click();
  await expect(dialog).toBeHidden();
}

/**
 * Writes records straight into the studio's browser database. Waits until the
 * app has created its tables, so the test never creates an empty database first.
 */
export async function seed(page: Page, store: string, records: unknown[]) {
  await page.locator("main").waitFor({ state: "visible" });
  await page.evaluate(
    async ({ store, records }) => {
      for (let attempt = 0; attempt < 300; attempt++) {
        try {
          const db = await new Promise<IDBDatabase>((resolve, reject) => {
            const q = indexedDB.open("kiln-studio");
            q.onsuccess = () => resolve(q.result);
            q.onerror = () => reject(q.error);
          });
          try {
            if (db.objectStoreNames.contains(store)) {
              const tx = db.transaction([store], "readwrite");
              for (const r of records) tx.objectStore(store).put(r);
              await new Promise((r, reject) => {
                tx.oncomplete = r;
                tx.onerror = () => reject(tx.error);
              });
              return;
            }
          } finally {
            db.close();
          }
        } catch (e) {
          // Ignore errors, retry
        }
        await new Promise((r) => setTimeout(r, 33));
      }
      throw new Error(`The app never created the "${store}" table.`);
    },
    { store, records },
  );
}
