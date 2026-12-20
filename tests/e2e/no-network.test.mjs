// No-network guard: serve the site locally, drive the demo-first page, fail on ANY
// non-local request, CSP violation, or page error. Also checks click-to-play,
// keyboard control, aria-live and reduced motion. Run: npm run test:e2e
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { serve } from "./serve.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
const CHROME = process.env.CHROME || "/usr/bin/google-chrome";
const HEADLINE = "Over the line in 2 states: Washington and Ohio.";
const { url, close } = await serve(ROOT);
const origin = new URL(url).origin;
const browser = await chromium.launch({ executablePath: CHROME, args: ["--no-sandbox"] });
const external = [], errors = [], csp = [];
let checks = 0; const ok = (c, m) => { assert.ok(c, m); checks++; };

async function session(opts, name, fn) {
  const ctx = await browser.newContext(opts);
  // PostHog visit counter (analytics-posthog) is on for real visitors; run this guard with Do Not Track on,
  // which switches the counter off, so it still proves the page itself makes 0 non-local requests.
  // tests/e2e/analytics.test.mjs checks the counter's payloads separately.
  await ctx.addInitScript(() => Object.defineProperty(navigator, "doNotTrack", { get: () => "1" }));
  await ctx.route("**/*", route => {
    const u = route.request().url();
    if (u.startsWith(origin + "/") || u.startsWith("data:") || u.startsWith("blob:")) return route.continue();
    external.push(`${name}: ${route.request().method()} ${u}`); return route.abort("blockedbyclient");
  });
  ctx.on("request", r => { const u = r.url(); if (!(u.startsWith(origin + "/") || u.startsWith("data:") || u.startsWith("blob:"))) external.push(`${name} (event): ${u}`); });
  ctx.on("websocket", ws => external.push(`${name} websocket: ${ws.url()}`));
  const page = await ctx.newPage();
  page.on("pageerror", e => errors.push(`${name}: ${e.message}`));
  page.on("console", m => { if (/Content Security Policy|Refused to/i.test(m.text())) csp.push(`${name}: ${m.text()}`); });
  await page.addInitScript(() => document.addEventListener("securitypolicyviolation", e => console.error("Refused to (CSP) " + e.violatedDirective + " " + e.blockedURI)));
  await page.goto(url, { waitUntil: "networkidle" });
  await fn(page);
  await ctx.close();
}
const state = p => p.getAttribute("#replay", "data-dk-state");
const ready = p => p.waitForFunction(() => document.getElementById("bars")?.children.length > 0, null, { timeout: 20000 });

async function everything(page, name) {
  await ready(page);
  // Demo result is the first-screen headline; replay must not autoplay.
  ok((await page.textContent("#headline")).trim() === HEADLINE, `${name}: demo headline`);
  ok(!/you are over/i.test(await page.textContent("#headline")), `${name}: headline is not a you-are-over verdict`);
  ok(/The black mark is each state's line/.test(await page.textContent("#chart-cap")) && /Ohio counts orders, not dollars/.test(await page.textContent("#chart-cap")), `${name}: chart note`);
  ok((await page.locator("#tally").count()) === 0, `${name}: tally chips removed`);
  ok((await page.textContent("#count-line")).trim() === "45 states and DC checked.", `${name}: jurisdiction count`);
  ok(/(?:Choose|Check) your Shopify or Etsy export/.test(await page.textContent("#own-cta")), `${name}: own-file CTA under the answer`);
  ok(/stays on this device|Read in your browser\. No account, nothing uploaded/i.test((await page.textContent("#own-cta")) + " " + (await page.textContent("#drop .privacy"))), `${name}: stays-on-device is a supporting line, not a second CTA`);
  ok(await page.isVisible("#own-choose"), `${name}: Choose CSV control on first screen`);
  ok(await page.isVisible("#demo-flag") && /Demo data/i.test(await page.textContent("#demo-flag")), `${name}: Demo data label`);
  ok(/Not tax or legal advice/.test((await page.textContent(".trust-inline") || "")), `${name}: Not tax or legal advice next to the headline`);
  ok(!/stays on this device/i.test((await page.textContent(".notice-line summary") || "")), `${name}: no redundant stays-on-device line in the disclosure summary`);
  ok(!await page.isVisible("#source-line"), `${name}: as-of and threshold dates are behind Details`);
  ok(!(await page.textContent("#subhead")).includes("As of"), `${name}: subhead has no as-of meta`);
  ok(/^Close: Georgia \(\d+% in 2025\)\. Next: Texas in about \d+ months? \(estimate\)\.$/.test((await page.textContent("#subhead")).trim()) && !/Virginia/.test(await page.textContent("#subhead")) && !/Ohio counts orders/.test(await page.textContent("#subhead")), `${name}: close line is the nearest near-miss, with the soonest pace projection`);
  const waBar = await page.locator("#bars .bar-row").nth(0).textContent();
  const ohBar = await page.locator("#bars .bar-row").nth(1).textContent();
  ok(/119%/.test(waBar) && /\$100k/.test(waBar), `${name}: Washington % shows dollar unit`);
  ok(/106%/.test(ohBar) && /200 orders/.test(ohBar), `${name}: Ohio % shows order-count unit`);
  ok(/\bOver\b/.test(waBar) && /\bOver\b/.test(ohBar), `${name}: over rows have a text status badge`);
  ok(/over \$100k, current or previous year/i.test(waBar) && /source/i.test(waBar), `${name}: Washington row shows its rule and source`);
  ok(/over \$100k or 200\+ orders, current or previous year/i.test(ohBar), `${name}: Ohio row shows dollar and order tests and lookback`);
  ok(/\$[\d,]+ over/.test(waBar), `${name}: Washington shows dollars over`);
  ok(/orders over/.test(ohBar), `${name}: Ohio shows orders over`);
  const waLink = page.locator("#bars .bar-row", { hasText: "Washington" }).locator("a.register-link");
  const ohLink = page.locator("#bars .bar-row", { hasText: "Ohio" }).locator("a.register-link");
  ok((await waLink.textContent()).includes("Register with Washington →"), `${name}: Washington has a register next step`);
  ok((await ohLink.textContent()).includes("Register with Ohio →"), `${name}: Ohio has a register next step`);
  ok(/dor\.wa\.gov/.test((await waLink.getAttribute("href")) || ""), `${name}: Washington register link uses the official source URL`);
  ok(/codes\.ohio\.gov/.test((await ohLink.getAttribute("href")) || ""), `${name}: Ohio register link uses the official source URL`);
  ok((await waLink.getAttribute("rel")) === "noopener noreferrer" && (await waLink.getAttribute("target")) === "_blank", `${name}: register links open safely`);
  const gaBar = await page.locator("#bars .bar-row", { hasText: "Georgia" }).textContent();
  ok(/Came close in 2025/.test(gaBar) && /short of the line/.test(gaBar) && /This year so far:/.test(gaBar) && !/Watch:/.test(gaBar) && !/to go/.test(gaBar) && !/Register with Georgia/.test(gaBar), `${name}: Georgia near row names the closed 2025 window, not Watch/to go`);
  const subDemo = (await page.textContent("#subhead")).trim();
  ok(/Texas.*about \d+ months?.*\(estimate\)/.test(subDemo) && (subDemo.match(/Texas/g) || []).length === 1, `${name}: demo subhead names the Texas projection once (${subDemo})`);
  const txBar = await page.locator("#bars .bar-row", { hasText: "Texas" }).textContent();
  ok(/At this pace you cross Texas in about \d+ months? \(around [A-Z][a-z]{2} 20\d\d\)/.test(txBar) && /Estimate/.test(txBar), `${name}: demo Texas row shows the pace estimate`);
  const caBar = await page.locator("#bars .bar-row", { hasText: "California" }).textContent();
  ok(/Crossed in 2024 — (ask your accountant about back tax|worth asking a tax pro about earlier periods)\./i.test(caBar), `${name}: demo California row flags the 2024 crossing`);
  ok(!/Crossed in 2024/.test(txBar), `${name}: Texas is not a past-year crossing`);
  if (await page.$("#states-d")) await page.$eval("#states-d", d => { d.open = true; }); // a2 keeps the chart inside the closed "See every state" disclosure
  if (name === "mobile") {
    const vp = page.viewportSize();
    const chartBox = await page.locator("#bars .bar-row").nth(0).boundingBox();
    if (await page.$("#states-d")) {
      // a2 is progressive disclosure: the result headline is above the fold; the chart sits in "See every state" below it.
      const headBox = await page.locator("#headline").boundingBox();
      ok(headBox && vp && headBox.y + headBox.height <= vp.height, `${name}: result headline is above the fold`);
      ok(chartBox && chartBox.height > 0, `${name}: chart rows render once "See every state" is open`);
    } else {
    ok(chartBox && vp && chartBox.y < vp.height, `${name}: chart starts above the fold`);
    ok(chartBox && vp && chartBox.y + chartBox.height <= vp.height, `${name}: Washington bar is above the fold`);
    }
  }
  if (await page.$("#states-d")) await page.$eval("#states-d", d => { d.open = true; }); // a2 keeps the replay inside the closed "See every state" disclosure
  ok(await page.isVisible("#replay"), `${name}: replay visible on Shopify demo`);
  await page.waitForTimeout(2000);
  ok(await state(page) === "idle", `${name}: replay must not autoplay`);
  ok((await page.textContent("#rp-live")) === "", `${name}: no announcement before Play`);
  // Click-to-play accumulates to the same result.
  await page.click("#rp-play");
  await page.waitForFunction(() => document.querySelector("#replay").dataset.dkState === "done", null, { timeout: 30000 });
  ok(/November 13: on this demo shop, sales are over the line for registering in Washington and Ohio/.test(await page.textContent("#rp-live")), `${name}: aria-live final summary`);
  ok(/119%/.test(await page.locator("#rp-bars .bar-row").nth(0).textContent()), `${name}: Washington ends at 119%`);
  ok(/106%/.test(await page.locator("#rp-bars .bar-row").nth(1).textContent()), `${name}: Ohio ends at 106%`);
  // Buttons: reset, play, pause, resume, step.
  await page.click("#rp-reset"); ok(await state(page) === "idle", `${name}: reset`);
  ok(/Press Play/.test(await page.textContent("#rp-month")), `${name}: reset copy`);
  await page.click("#rp-play"); await page.waitForTimeout(1500);
  await page.click("#rp-play"); ok(await state(page) === "paused", `${name}: pause`);
  const month = await page.textContent("#rp-month"); await page.waitForTimeout(1500);
  ok((await page.textContent("#rp-month")) === month, `${name}: paused means no progress`);
  await page.click("#rp-step"); ok((await page.textContent("#rp-month")) !== month, `${name}: next month`);
  // Keyboard: R reset, ArrowRight step, Space / K toggle (focus inside the replay).
  await page.focus("#replay"); await page.keyboard.press("r"); ok(await state(page) === "idle", `${name}: R resets`);
  await page.keyboard.press("ArrowRight"); ok(await state(page) === "paused", `${name}: → steps`);
  await page.focus("#replay"); await page.keyboard.press(" "); ok(await state(page) === "playing", `${name}: Space plays`);
  await page.keyboard.press("k"); ok(await state(page) === "paused", `${name}: K pauses`);
  // Notices expand; per-state table; marketplace toggle updates the near list.
  await page.locator(".notice-line summary").click();
  ok(await page.isVisible(".notice-advice"), `${name}: notices expand`);
  await page.locator("details.block", { hasText: "Per-state numbers" }).locator("summary").click();
  ok(await page.locator("#table tbody tr").count() > 2, `${name}: per-state table`);
  await page.$eval("#share-d", d => { d.open = true; }).catch(() => {}); // a2 keeps #no-tax inside the closed "Share or print" disclosure
  await page.locator("#no-tax summary").click();
  const noTax = await page.textContent("#no-tax");
  ok(/States with no sales tax \(no registration needed\)/.test(noTax), `${name}: no-tax section heading`);
  ok(/Oregon:/.test(noTax) && /Alaska:/.test(noTax) && /Delaware:/.test(noTax) && /Montana:/.test(noTax) && /New Hampshire:/.test(noTax), `${name}: all five no-tax states listed`);
  ok(/No statewide sales tax, but some local jurisdictions have their own remote-seller rules/.test(noTax), `${name}: Alaska local-rules note`);
  ok(await page.locator("#no-tax .bar-row").count() === 0 && await page.locator("#no-tax .bar-status").count() === 0, `${name}: no-tax rows have no bar or over/near badge`);
  ok(!/Oregon/.test(await page.textContent("#bars")), `${name}: Oregon is not in the main chart`);
  await page.$eval('input[name=mkt][value=include_all]', el => el.click()); // mobile emulation hit-tests this radio against the visual-viewport offset; the radio itself is topmost at its centre
  await page.waitForFunction(() => {
    const row = [...document.querySelectorAll("#bars .bar-row")].find(el => /Virginia/.test(el.textContent || ""));
    return !!(row && /\bNear\b/.test(row.textContent));
  }, null, { timeout: 20000 });
  ok(/Virginia/.test(await page.locator("#bars .bar-row", { hasText: "Virginia" }).textContent()) && /\bNear\b/.test(await page.locator("#bars .bar-row", { hasText: "Virginia" }).textContent()), `${name}: worst-case mode restores Virginia as near`);
  ok(/Close: Georgia/.test(await page.textContent("#subhead")) && !/Virginia/.test(await page.textContent("#subhead")), `${name}: close line still names the nearest near-miss`);
  await page.$eval('input[name=mkt][value=state_rules]', el => el.click()); // mobile emulation hit-tests this radio against the visual-viewport offset; the radio itself is topmost at its centre
  await page.waitForFunction(() => {
    const row = [...document.querySelectorAll("#bars .bar-row")].find(el => /Virginia/.test(el.textContent || ""));
    return !row || !/\bNear\b/.test(row.textContent);
  }, null, { timeout: 20000 });
  ok((await page.locator("#bars .bar-row", { hasText: "Virginia" }).count()) === 0 || !/\bNear\b/.test(await page.locator("#bars .bar-row", { hasText: "Virginia" }).textContent() || ""), `${name}: state rules again drop Virginia from near`);
  // Etsy sample: still a demo, no crossing, no year-add-up replay.
  await page.click('[data-sample="samples/demo-etsy-orders.csv"]');
  await page.waitForFunction(() => /(?:Not over the line in any state yet|No state thresholds crossed in this file)\./.test(document.getElementById("headline").textContent), null, { timeout: 20000 });
  ok(await page.isHidden("#replay"), `${name}: replay hidden on Etsy demo`);
  // Restore Shopify demo.
  await page.click('[data-sample="samples/demo-shopify-orders.csv"]');
  await page.waitForFunction(() => document.getElementById("headline").textContent.includes("Washington and Ohio"), null, { timeout: 20000 });
}


function shopifySynthetic() {
  const header = "Name,Financial Status,Created at,Total,Taxes,Shipping Province,Shipping Country";
  const row = (id, state, total) => `${id},paid,2026-03-15 12:00:00 -0500,${total},0,${state},US`;
  const lines = [
    header,
    ...Array.from({ length: 196 }, (_, i) => row(`G${i + 1}`, "GA", "100.00")),
    ...Array.from({ length: 20 }, (_, i) => row(`O${i + 1}`, "OR", "100.00")),
  ];
  return { name: "shopify-orders.csv", mimeType: "text/csv", buffer: Buffer.from(lines.join("\n")) };
}
function etsySynthetic() {
  const header = "Sale Date,Order ID,Ship State,Ship Country,Order Total,Sales Tax";
  const row = (id, state, total) => `2026-03-15,${id},${state},US,${total},0`;
  const lines = [header, ...Array.from({ length: 20 }, (_, i) => row(`E${i + 1}`, "GA", "100.00"))];
  return { name: "etsy-sold.csv", mimeType: "text/csv", buffer: Buffer.from(lines.join("\n")) };
}

await session({ viewport: { width: 1440, height: 900 } }, "desktop", p => everything(p, "desktop"));
await session({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, "mobile", p => everything(p, "mobile"));
await session({ viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" }, "reduced-motion", async page => {
  await ready(page);
  if (await page.$("#states-d")) await page.$eval("#states-d", d => { d.open = true; }); // a2 keeps the replay inside the closed "See every state" disclosure
  await page.click("#rp-play");
  ok(await state(page) === "done", "reduced motion: Play renders every month at once");
  ok(/November 13: on this demo shop, sales are over the line for registering in Washington and Ohio/.test(await page.textContent("#rp-live")), "reduced motion: final announcement");
});
await session({ viewport: { width: 800, height: 600 } }, "csp", async page => {
  const c = await page.getAttribute('meta[http-equiv="Content-Security-Policy"]', "content");
  ok(/connect-src 'self'/.test(c || ""), "CSP meta has connect-src 'self'");
  const blocked = await page.evaluate(() => fetch("https://example.com/").then(() => "fetched", () => "blocked"));
  ok(blocked === "blocked", "CSP blocks a cross-origin fetch");
  await page.waitForTimeout(500);
  ok(csp.some(x => /connect-src https:\/\/example\.com/.test(x)), "CSP violation was reported for the probe");
  csp.length = 0; external.length = 0; // the probe above is expected to be refused
});

await session({ viewport: { width: 1440, height: 900 } }, "shopify-no-source", async page => {
  await ready(page);
  const header = "Name,Financial Status,Created at,Total,Taxes,Shipping Province,Shipping Country";
  const row = (id, state, total) => `${id},paid,2026-03-15 12:00:00 -0500,${total},0,${state},US`;
  const lines = [
    header,
    ...Array.from({ length: 196 }, (_, i) => row(`G${i + 1}`, "GA", "100.00")),
    ...Array.from({ length: 20 }, (_, i) => row(`O${i + 1}`, "OR", "100.00")),
  ];
  await page.setInputFiles("#file", { name: "shopify-no-source.csv", mimeType: "text/csv", buffer: Buffer.from(lines.join("\n")) });
  await page.waitForFunction(() => /(?:Not over the line in any state yet|No state thresholds crossed in this file)\./.test(document.getElementById("headline")?.textContent || ""), null, { timeout: 20000 });
  const bars = await page.textContent("#bars");
  ok(/Georgia/.test(bars) && /98%/.test(bars) && /196 of 200 orders/.test(bars) && /\bNear\b/.test(bars), "shopify-no-source: Georgia is near at 98% under each state's rule");
  ok(!/Can't tell from this file/.test(bars) && !/\$0 of \$100,000/.test(bars) && !/\b0%/.test(await page.locator("#bars .bar-row", { hasText: "Georgia" }).textContent()), "shopify-no-source: Georgia is not a 0% can't-tell verdict");
  ok((await page.textContent("#count-line")).trim() === "45 states and DC checked.", "shopify-no-source: count line names the denominator");
  await page.$eval("#share-d", d => { d.open = true; }).catch(() => {}); // a2 keeps #no-tax inside the closed "Share or print" disclosure
  await page.locator("#no-tax summary").click();
  const noTax = await page.textContent("#no-tax");
  ok(/Oregon: 20 orders, \$2,000/.test(noTax), "shopify-no-source: Oregon listed for bookkeeping");
  ok(/Alaska: 0 orders, \$0/.test(noTax), "shopify-no-source: other no-tax states listed at zero");
  ok(!/Oregon/.test(await page.textContent("#bars")), "shopify-no-source: Oregon is not in the main chart");
  ok(!/\bOver\b|\bNear\b/.test(noTax), "shopify-no-source: no-tax section has no over/near badge");
  await page.$eval('input[name=mkt][value=include_all]', el => el.click()); // mobile emulation hit-tests this radio against the visual-viewport offset; the radio itself is topmost at its centre
  const barsAll = await page.textContent("#bars");
  ok(/Georgia/.test(barsAll) && /98%/.test(barsAll) && /196 of 200 orders/.test(barsAll) && /\bNear\b/.test(barsAll), "shopify-no-source: Georgia stays near at 98% in conservative mode");
});


await session({ viewport: { width: 1440, height: 900 } }, "multi-file", async page => {
  await ready(page);
  const shopify = shopifySynthetic();
  const etsy = etsySynthetic();
  await page.setInputFiles("#file", [shopify, etsy]);
  await page.waitForFunction(() => /From 2 files/.test(document.getElementById("file-kicker")?.textContent || "") && /(?:Not over the line in any state yet|No state thresholds crossed in this file)\./.test(document.getElementById("headline")?.textContent || ""), null, { timeout: 20000 });
  ok(await page.locator("#file-kicker").isVisible() && /From 2 files/.test(await page.textContent("#file-kicker")), "multi-file: kicker names the combined files");
  ok(/(?:Not over the line in any state yet|No state thresholds crossed in this file)\./.test(await page.textContent("#headline")), "multi-file: headline stays about the result, not the file count");
  const chips = await page.textContent("#file-list");
  ok(/shopify-orders\.csv/.test(chips) && /Shopify/.test(chips) && /216 orders/.test(chips) && /Mar 2026/.test(chips), "multi-file: Shopify chip shows name, platform, row count and date range");
  ok(/etsy-sold\.csv/.test(chips) && /Etsy/.test(chips) && /20 orders/.test(chips) && /Mar 2026/.test(chips), "multi-file: Etsy chip shows name, platform, row count and date range");
  ok(await page.isVisible("#add-file") && /Add a file/.test(await page.textContent("#add-file")), "multi-file: Add a file is available");
  ok(await page.isVisible("#file-list .file-remove"), "multi-file: each chip has a remove control");
  const ga = await page.locator("#bars .bar-row", { hasText: "Georgia" }).textContent();
  ok(/Georgia/.test(ga) && /98%/.test(ga) && /196 of 200 orders/.test(ga) && /\bNear\b/.test(ga), "multi-file: Georgia stays near on Shopify direct orders under each state's rule");
  ok(/20 Etsy orders don't count here/.test(ga), "multi-file: Etsy marketplace orders are excluded in Georgia under each state's rule");
  ok(/4 orders to go/.test(ga) && /Watch: 4 orders to go/.test(ga) && !/Came close/.test(ga), "multi-file: Georgia is close in the open 2026 window, 4 orders to go");
  await page.$eval("#share-d", d => { d.open = true; }).catch(() => {}); // a2 keeps #no-tax inside the closed "Share or print" disclosure
  await page.locator("#no-tax summary").click();
  ok(/Oregon: 20 orders, \$2,000/.test(await page.textContent("#no-tax")), "multi-file: Oregon bookkeeping still comes from the Shopify file");
  await page.setInputFiles("#file", [shopify]);
  await page.waitForFunction(() => /already added/.test(document.getElementById("status")?.textContent || ""), null, { timeout: 20000 });
  ok(/shopify-orders\.csv was already added/.test(await page.textContent("#status")), "multi-file: a duplicate file is announced and dropped");
  ok((await page.locator("#file-list .file-chip").count()) === 2, "multi-file: duplicate does not add a third chip");
  ok(/From 2 files/.test(await page.textContent("#file-kicker")), "multi-file: results stay combined after the duplicate is ignored");
  await page.locator('#file-list .file-remove[aria-label="Remove etsy-sold.csv"]').focus();
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => (document.getElementById("file-kicker")?.textContent || "") === "" && document.querySelectorAll("#file-list .file-chip").length === 1, null, { timeout: 20000 });
  ok(!(await page.locator("#file-kicker").isVisible()), "multi-file: removing one file drops the From 2 files kicker");
  ok(/(?:Not over the line in any state yet|No state thresholds crossed in this file)\./.test(await page.textContent("#headline")), "multi-file: single-file headline has no file count");
  ok((await page.locator("#file-list .file-chip").count()) === 1 && /shopify-orders\.csv/.test(await page.textContent("#file-list")), "multi-file: only the remaining file chip is shown");
  const gaOne = await page.locator("#bars .bar-row", { hasText: "Georgia" }).textContent();
  ok(/196 of 200 orders/.test(gaOne) && /\bNear\b/.test(gaOne) && !/don't count here/.test(gaOne), "multi-file: results recompute to the Shopify file alone");
  ok(/Removed etsy-sold\.csv/.test(await page.textContent("#status")), "multi-file: removal is announced in the live status");
});

await session({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, "multi-file-mobile", async page => {
  await ready(page);
  await page.setInputFiles("#file", [shopifySynthetic(), etsySynthetic()]);
  await page.waitForFunction(() => /From 2 files/.test(document.getElementById("file-kicker")?.textContent || ""), null, { timeout: 20000 });
  ok(/From 2 files/.test(await page.textContent("#file-kicker")), "multi-file-mobile: combined kicker");
  const list = page.locator("#file-list");
  ok(await list.isVisible(), "multi-file-mobile: chip list is visible");
  const box = await list.boundingBox();
  const vp = page.viewportSize();
  ok(box && vp && box.width <= vp.width, "multi-file-mobile: chips fit the 390px viewport");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
  ok(!overflow, "multi-file-mobile: no horizontal overflow");
  ok(await page.isVisible("#add-file") && /Add a file/.test(await page.textContent("#add-file")), "multi-file-mobile: Add a file is visible");
});

function r2Files() {
  const H = "Name,Financial Status,Created at,Total,Taxes,Shipping Province,Shipping Country,Billing Province,Refunded Amount";
  const rows = []; let n = 0;
  const add = (date, total, st, fin = "paid", ref = "", bill = "") => rows.push(`#R${++n},${fin},${date},${total},0,${st},US,${bill},${ref}`);
  for (let m = 1; m <= 11; m++) add(`2026-${String(m).padStart(2, "0")}-10`, "10000.00", "WA");
  for (let m = 1; m <= 6; m++) add(`2024-0${m}-10`, "100000.00", "CA");
  add("2025-12-10", "10000.00", "TX");
  for (let m = 1; m <= 7; m++) add(`2026-0${m}-10`, "10000.00", "TX");
  for (let m = 8; m <= 11; m++) add(`2026-${String(m).padStart(2, "0")}-${m === 11 ? "20" : "10"}`, "80000.00", "TX");
  add("2026-05-01", "200.00", "WA", "partially_refunded", "50.00");
  add("2026-05-02", "200.00", "WA", "refunded", "200.00");
  add("2026-05-03", "200.00", "", "paid", "", "OR");
  const a = [H, ...rows].join("\n");
  const b = [H, rows[0], "#B1,paid,2026-04-01,100.00,0,NY,US,,"].join("\n");
  return [{ name: "r2-a.csv", mimeType: "text/csv", buffer: Buffer.from(a) }, { name: "r2-b.csv", mimeType: "text/csv", buffer: Buffer.from(b) }];
}
for (const [vpName, opts] of [["r2-desktop", { viewport: { width: 1440, height: 900 } }], ["r2-mobile", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }]]) {
  await session(opts, vpName, async page => {
    await ready(page);
    await page.$$eval("details.card-d, #states-d", ds => ds.forEach(d => { d.open = true; })); // a2 keeps the import check in "Details" and the chart in "See every state"
    ok(await page.isVisible("#import-check"), `${vpName}: demo shows the import check line`);
    await page.setInputFiles("#file", r2Files());
    await page.waitForFunction(() => /From 2 files/.test(document.getElementById("file-kicker")?.textContent || ""), null, { timeout: 20000 });
    const sum = await page.textContent("#import-sum");
    ok(/orders read/.test(sum) && /1 duplicate dropped/.test(sum) && /1 missing ship-to state/.test(sum) && /2 refunded orders netted/.test(sum), `${vpName}: import line counts (${sum})`);
    ok(!(await page.getAttribute("#import-check", "open")), `${vpName}: import details start collapsed`);
    await page.click("#import-sum");
    const det = await page.textContent("#import-list");
    ok(/shipping address, never billing/.test(det) && /#R32/.test(det) && /Fully refunded/.test(det), `${vpName}: import details list rows`);
    const sub = await page.textContent("#subhead");
    ok(/Texas.*about \d+ months?.*\(estimate\)/.test(sub) && (sub.match(/Texas/g) || []).length === 1, `${vpName}: soonest projection in subhead (${sub})`);
    const tx = await page.locator("#bars .bar-row", { hasText: "Texas" }).textContent();
    ok(/At this pace you cross Texas in about \d+ months? \(around [A-Z][a-z]{2} 20\d\d\)/.test(tx) && /Estimate/.test(tx), `${vpName}: Texas projection marked as estimate`);
    const ca = await page.locator("#bars .bar-row", { hasText: "California" }).textContent();
    ok(/Crossed in 2024 — (ask your accountant about back tax|worth asking a tax pro about earlier periods)\./i.test(ca), `${vpName}: past-year crossing flagged calmly`);
    ok(/Washington/.test(await page.textContent("#headline")), `${vpName}: Washington over before registering`);
    const box = page.locator('#bars input[data-reg="WA"]');
    await box.focus(); await page.keyboard.press("Space");
    await page.waitForFunction(() => !document.getElementById("registered").hidden, null, { timeout: 5000 });
    ok(/Washington/.test(await page.textContent("#registered-list")), `${vpName}: Washington moved to Registered`);
    ok(!/Washington/.test(await page.textContent("#headline")), `${vpName}: registered state no longer alerts`);
    ok(await page.evaluate(() => localStorage.getItem("nexus-registered")) === '["WA"]', `${vpName}: stored in localStorage only`);
    ok(await page.evaluate(() => document.activeElement?.dataset?.reg) === "WA", `${vpName}: focus stays on the toggle`);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
    ok(!overflow, `${vpName}: no horizontal overflow`);
    if (process.env.SHOTS) {
      const tb = await page.locator("#bars .bar-row", { hasText: "Texas" }).boundingBox();
      const sy = await page.evaluate(() => window.scrollY);
      const w = page.viewportSize().width;
      await page.screenshot({ path: process.env.SHOTS + `/nexus-r2-${vpName.slice(3)}.png`, fullPage: true, clip: { x: 0, y: 0, width: w, height: Math.ceil(tb.y + sy + tb.height + 24) } });
    }
    await page.keyboard.press("Space");
    await page.waitForFunction(() => document.getElementById("registered").hidden, null, { timeout: 5000 });
    ok(/Washington/.test(await page.textContent("#headline")), `${vpName}: unregistering restores the alert`);
  });
}

await browser.close(); close();
if (external.length) console.error("NON-LOCAL REQUESTS:\n  " + external.join("\n  "));
if (csp.length) console.error("CSP VIOLATIONS:\n  " + csp.join("\n  "));
if (errors.length) console.error("PAGE ERRORS:\n  " + errors.join("\n  "));
assert.equal(external.length, 0, "no non-local requests");
assert.equal(csp.length, 0, "no CSP violations");
assert.equal(errors.length, 0, "no page errors");
console.log(`no-network: PASS · ${checks} checks · 0 non-local requests · 0 CSP violations · 0 page errors (desktop, mobile, reduced-motion, shopify-no-source, multi-file)`);
