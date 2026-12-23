import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";

const distDir = resolve(dirname(fileURLToPath(import.meta.url)), "../../dist");

const bundle = (file: string): string => {
  const path = resolve(distDir, file);
  if (!existsSync(path)) {
    throw new Error(`${file} is missing — run "npm run build" before the e2e suite.`);
  }
  return readFileSync(path, "utf8");
};

/**
 * Opens a page made of `body` alone, with the built stylesheet and global
 * bundles: for specs that need full control over the document (scrollers,
 * dialogs, a fixed-height layout). Build first — a stale dist tests old code.
 */
export async function openPage(page: Page, body: string): Promise<void> {
  await page.setContent(
    `<!doctype html><html><head><meta charset="utf-8"></head><body>${body}</body></html>`
  );
  await page.addStyleTag({ content: bundle("styles.css") });
  for (const file of ["index.global.js", "hints.global.js"]) {
    await page.addScriptTag({ content: bundle(file) });
  }
}
