// Shareable summary: no-network guard, hash privacy, looks-off copy, axe at 390 and 1280.
// Screenshots go to OUT (default /workspace/portfolio/screenshots-nexus).
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { serve } from "./serve.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
const OUT = process.env.OUT || "/workspace/portfolio/screenshots-nexus";
mkdirSync(OUT, { recursive: true });
const AXE_SRC = "tests/e2e/node_modules/axe-core/axe.min.js";
const CHROME = process.env.CHROME || "/usr/bin/google-chrome";
const { url, close } = await serve(ROOT);
const origin = new URL(url).origin;
const b = await chromium.launch({ executablePath: CHROME, args: ["--no-sandbox", "--hide-scrollbars"] });
const external = [], errors = [], csp = [];
let checks = 0; const ok = (c, m) => { assert.ok(c, m); checks++; };

async function axe(p, label) {
  await p.addScriptTag({ url: url + AXE_SRC });
  const r = await p.evaluate(async () => (await window.axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21aa"] })).violations
    .map(v => `${v.id} (${v.impact}): ${v.nodes.length} node(s) ${v.nodes.slice(0, 2).map(n => n.target.join(" ")).join(", ")}`));
  ok(r.length === 0, `axe ${label}:\n  ${r.join("\n  ")}`);
}

async function session(opts, name, fn) {
  const ctx = await b.newContext({ deviceScaleFactor: 2, ...opts });
  // PostHog visit counter (analytics-posthog) is on for real visitors; run this guard with Do Not Track on,
  // which switches the counter off, so it still proves the page itself makes 0 non-local requests.
  // tests/e2e/analytics.test.mjs checks the counter's payloads separately.
  await ctx.addInitScript(() => Object.defineProperty(navigator, "doNotTrack", { get: () => "1" }));
  await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin }).catch(() => {});
  await ctx.route("**/*", route => {
    const u = route.request().url();
    if (u.startsWith(origin + "/") || /^(data|blob):/.test(u)) return route.continue();
    external.push(`${name}: ${u}`); return route.abort("blockedbyclient");
  });
  const page = await ctx.newPage();
  page.on("pageerror", e => errors.push(`${name}: ${e.message}`));
  page.on("console", m => { if (/Content Security Policy|Refused to/i.test(m.text())) csp.push(`${name}: ${m.text()}`); });
  await fn(ctx, page);
  await ctx.close();
}

for (const [name, opts] of [["desktop", { viewport: { width: 1280, height: 900 } }], ["mobile", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }]]) {
  await session(opts, name, async (ctx, page) => {
    await page.goto(url, { waitUntil: "networkidle" });
    await page.waitForFunction(() => document.getElementById("bars")?.children.length > 0 && !document.getElementById("summary")?.hidden, null, { timeout: 20000 });
    ok(/Over the line in 2 states: Washington and Ohio/.test(await page.textContent("#headline")), `${name}: headline`);
    ok(/Not tax or legal advice/.test(await page.textContent("#kicker")), `${name}: verbatim disclaimer by the headline`);
    ok(/Not tax or legal advice/.test(await page.textContent("#summary")), `${name}: verbatim disclaimer on the card`);
    ok(/Close: Georgia \(90% in 2025\)\. Next: Texas in about 5 months/.test((await page.textContent("#subhead")).trim()), `${name}: subhead names the 2025 window`);
    ok((await page.textContent("#summary-head")).trim() === "Over the line in 2 states: Washington and Ohio." && !(await page.$eval("#summary-head", el => el.hidden)), `${name}: share card leads with the headline`);
    ok(/(?:Choose|Check) your Shopify or Etsy export/.test(await page.textContent("#own-cta")), `${name}: visitor can still check their own file`);
    { const sp = (await page.textContent("#summary-past")).trim(); ok(sp.startsWith("Ohio also crossed in 2025. California crossed in 2024.") && /(Ask your accountant about back tax|Worth asking a tax pro about earlier periods)\.$/.test(sp), `${name}: past-year on the card is a smaller second line`); }
    ok(/state codes, percentages and status only/.test(await page.textContent("#summary-privacy")), `${name}: privacy line`);
    ok((await page.textContent("#looks-off-note")).trim() === "Opens a public GitHub issue. Reports go to me. Nothing is sent automatically. Use made-up details only.", `${name}: honest looks-off copy`);
    const href = await page.getAttribute("#looks-off", "href") || "";
    ok(/github\.com\/aIdvalor\/nexus-checker\/issues\/new/.test(href) && /template=looks-off\.yml/.test(href), `${name}: looks-off opens the public form`);
    ok(!/buyer\d|@example\.com|Demo item/.test(decodeURIComponent(href)), `${name}: looks-off URL has no invoices or emails`);
    ok(await page.getAttribute("#looks-off", "rel") === "noopener noreferrer", `${name}: looks-off is safe`);
    ok(!(await page.evaluate(() => location.hash)).startsWith("#s="), `${name}: demo first visit does not rewrite the hash`);

    await page.locator("#summary").scrollIntoViewIfNeeded();
    await axe(page, `${name} demo with card`);
    await page.screenshot({ path: `${OUT}/nexus-share-${name}.png`, fullPage: true });

    await page.$eval("#share-d", d => { d.open = true; }).catch(() => {}); await page.click("#share");
    await page.waitForFunction(() => /Link copied|address bar/.test(document.getElementById("share")?.textContent || ""), null, { timeout: 5000 });
    const hash = await page.evaluate(() => location.hash);
    ok(/^#s=/.test(hash), `${name}: copy writes a #s= hash`);
    const decoded = await page.evaluate(async () => {
      try { return await navigator.clipboard.readText(); } catch { return location.href; }
    });
    ok(/#s=/.test(decoded), `${name}: copied URL is a hash link`);
    ok(!/119046|375544|388432|buyer\d|@example\.com/.test(decoded), `${name}: default link has no dollars or invoices`);
    ok(!(await page.locator("#shared-note").isVisible()), `${name}: copying does not switch the live demo into the shared view`);

    // Open the copied hash in a fresh page: compact shared view, no demo CSV dollars.
    const q = await ctx.newPage();
    q.on("pageerror", e => errors.push(`${name} shared: ${e.message}`));
    await q.goto(url + hash, { waitUntil: "networkidle" });
    await q.waitForFunction(() => document.body.classList.contains("shared") && document.getElementById("headline")?.textContent.includes("Washington"), null, { timeout: 20000 });
    ok(/Over the line in 2 states: Washington and Ohio/.test(await q.textContent("#headline")), `${name}: shared headline`);
    ok(await q.isVisible("#shared-note") && /state codes, percentages and status only/.test(await q.textContent("#shared-note")), `${name}: shared note`);
    ok(await q.isVisible("#own-cta") && /(?:Choose|Check) your Shopify or Etsy export/.test(await q.textContent("#own-cta")), `${name}: shared view still lets you check your own file`);
    if (await q.$("#share-d")) await q.$eval("#share-d", d => { d.open = true; }); // a2 keeps the settings panel inside the closed "Share or print" disclosure
    ok(await q.isVisible(".panel"), `${name}: shared view keeps the try-your-own-file panel`);
    ok(await q.isHidden("#replay"), `${name}: shared view hides the demo replay`);
    ok(await q.isHidden("#import-check"), `${name}: shared view hides import details`);
    const bars = await q.textContent("#bars");
    ok(/Washington/.test(bars) && /Texas/.test(bars) && /California/.test(bars), `${name}: shared bars include over, pace and past-year states`);
    ok(!/119,046|\$119,046/.test(bars), `${name}: shared bars omit dollar amounts by default`);
    ok(/of the line/.test(bars), `${name}: shared bars say of the line`);
    await axe(q, `${name} shared view`);
    await q.screenshot({ path: `${OUT}/nexus-share-${name}-shared.png`, fullPage: true });
    await q.close();

    if (name === "desktop") {
      await page.check("#include-dollars");
      await page.$eval("#share-d", d => { d.open = true; }).catch(() => {}); await page.click("#share");
      const rich = await page.evaluate(() => location.hash);
      ok(/^#s=/.test(rich), `${name}: opted-in hash still a #s= link`);
      const raw = await page.evaluate(() => {
        const h = location.hash.slice(3);
        const b = h.replace(/-/g, "+").replace(/_/g, "/");
        const pad = b.length % 4 === 0 ? "" : "=".repeat(4 - (b.length % 4));
        return atob(b + pad);
      });
      ok(/119046/.test(raw) && !/buyer\d|@example\.com/.test(raw), `${name}: opt-in hash has sales, still no invoices`);
      const q2 = await ctx.newPage();
      await q2.goto(url + rich, { waitUntil: "networkidle" });
      await q2.waitForFunction(() => document.body.classList.contains("shared"), null, { timeout: 20000 });
      ok(/dollar and order counts the sender chose to add/.test(await q2.textContent("#shared-note")), `${name}: opted-in shared note`);
      ok(/\$119,046/.test(await q2.textContent("#bars")), `${name}: opted-in shared bars show dollars`);
      await q2.screenshot({ path: `${OUT}/nexus-share-desktop-shared-amounts.png`, fullPage: true });
      await q2.close();
    }

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
    ok(!overflow, `${name}: no horizontal overflow`);
  });
}

await session({ viewport: { width: 1280, height: 900 } }, "bad-link", async (_ctx, page) => {
  await page.goto(url + "#s=not-a-valid-share", { waitUntil: "networkidle" });
  await page.waitForFunction(() => /Washington and Ohio/.test(document.getElementById("headline")?.textContent || "") && document.getElementById("bars")?.children.length > 0, null, { timeout: 20000 });
  ok(/Washington and Ohio/.test(await page.textContent("#headline")), "bad link falls back to the demo");
  ok(/damaged or from a newer version/.test(await page.textContent("#status")), "bad link explains the fallback");
});

await b.close(); close();
if (external.length) console.error("NON-LOCAL REQUESTS:\n  " + external.join("\n  "));
if (csp.length) console.error("CSP VIOLATIONS:\n  " + csp.join("\n  "));
if (errors.length) console.error("PAGE ERRORS:\n  " + errors.join("\n  "));
assert.equal(external.length, 0, "no non-local requests");
assert.equal(csp.length, 0, "no CSP violations");
assert.equal(errors.length, 0, "no page errors");
console.log(`share e2e: PASS · ${checks} checks · screenshots in ${OUT}`);
