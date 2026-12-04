// Screenshots for review. Writes to OUT (default /workspace/portfolio/ux-interactive-shots).
import { chromium } from "playwright-core";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { mkdirSync } from "node:fs";
import { serve } from "./serve.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
const OUT = process.env.OUT || "/workspace/portfolio/ux-interactive-shots";
mkdirSync(OUT, { recursive: true });
const { url, close } = await serve(ROOT);
const b = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox", "--hide-scrollbars"] });
const block = ctx => ctx.route("**/*", r => r.request().url().startsWith(url) ? r.continue() : r.abort());
async function page(opts) {
  const c = await b.newContext({ deviceScaleFactor: 2, ...opts });
  await block(c);
  const p = await c.newPage();
  await p.goto(url, { waitUntil: "networkidle" });
  await p.waitForFunction(() => document.getElementById("bars")?.children.length > 0);
  return [c, p];
}

let [c, p] = await page({ viewport: { width: 1440, height: 900 } });
await p.screenshot({ path: `${OUT}/nexus-v1-desktop-first.png` });
await p.locator(".notice-line summary").click();
await p.locator("details.block", { hasText: "Per-state numbers" }).locator("summary").click();
await p.screenshot({ path: `${OUT}/nexus-v1-desktop-expanded.png`, fullPage: true });
await c.close();

[c, p] = await page({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
await p.screenshot({ path: `${OUT}/nexus-v1-mobile-first.png` });
await p.locator(".notice-line summary").click();
await p.locator("details.block", { hasText: "Per-state numbers" }).locator("summary").click();
await p.screenshot({ path: `${OUT}/nexus-v1-mobile-expanded.png`, fullPage: true });
await c.close();

await b.close(); close();
console.log("shots written to", OUT);
