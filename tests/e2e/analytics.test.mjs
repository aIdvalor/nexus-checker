// Analytics guard. Serves a COPY of the site with a fake project key, stands in for PostHog,
// drives the page, then checks every payload: only allowed events and fixed labels, and
// nothing from the user's file. Also checks the key placeholder and Do Not Track send nothing.
// Run: node tests/e2e/analytics.test.mjs
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { cpSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { serve } from "./serve.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
const CHROME = process.env.CHROME || "/usr/bin/google-chrome";
const PH = "https://us.i.posthog.com";
const FAKE = "phc_TESTKEYTESTKEYTESTKEY1234";
let checks = 0; const ok = (c, m) => { assert.ok(c, m); checks++; };

const tmp = mkdtempSync(join(tmpdir(), "nx-an-"));
cpSync(ROOT, tmp, { recursive: true, filter: s => !/\/(\.git|node_modules|docs)(\/|$)/.test(s) });
const cfg = join(tmp, "web/analytics.js");
const src = readFileSync(cfg, "utf8");
ok(src.includes("phc_zt7xzu22fPbbxm7VkB6HNKqj3zTVJQM9MnWVzHhpPxFR") && !src.includes("phc_REPLACE_WITH_PROJECT_KEY"), "shipped file carries the PostHog project key");
writeFileSync(cfg, src.replace("phc_zt7xzu22fPbbxm7VkB6HNKqj3zTVJQM9MnWVzHhpPxFR", FAKE));

// a user file with things that must never be sent
const SECRET_NAME = "ACME-private-orders-SENTINEL.csv";
const csv = readFileSync(join(ROOT, "samples/demo-shopify-orders.csv"), "utf8").replace(/buyer1001@example.com/, "sentinel.person@example.com");
const csvPath = join(tmp, SECRET_NAME); writeFileSync(csvPath, csv);

const { url, close } = await serve(tmp);
const origin = new URL(url).origin;
const browser = await chromium.launch({ executablePath: CHROME, args: ["--no-sandbox"] });

async function run(name, opts, fn) {
  const ctx = await browser.newContext(opts);
  const posts = [], other = [];
  await ctx.route("**/*", r => {
    const u = r.request().url();
    if (u.startsWith(origin + "/") || /^(data|blob):/.test(u)) return r.continue();
    if (u.startsWith(PH + "/")) { posts.push({ url: u, body: r.request().postData() || "", headers: r.request().headers() }); return r.fulfill({ status: 200, body: "{}" }); }
    other.push(u); return r.abort("blockedbyclient");
  });
  const page = await ctx.newPage();
  const errors = []; page.on("pageerror", e => errors.push(e.message));
  page.on("console", m => { if (/Content Security Policy|Refused to/i.test(m.text())) errors.push(m.text()); });
  await page.goto(url, { waitUntil: "networkidle" });
  await page.waitForFunction(() => document.getElementById("bars")?.children.length > 0);
  await fn(page);
  await page.waitForTimeout(900);
  const events = posts.map(p => JSON.parse(p.body));
  await ctx.close();
  ok(other.length === 0, `${name}: no requests except this site and PostHog (${other.join(", ")})`);
  ok(errors.length === 0, `${name}: no page errors or CSP violations (${errors.join(" | ")})`);
  return { posts, events };
}

// 1) full flow
const flow = await run("flow", {}, async page => {
  // redesign (Dec 7): the replay sits inside the closed "See every state" disclosure; share/print inside "Share or print this summary"
  const openD = async (sel) => { const d = page.locator(sel); if (await d.count() && !(await d.evaluate(x => x.open))) await d.locator("> summary").first().click(); };
  await openD("#states-d");
  await page.click("#rp-play"); await page.waitForFunction(() => document.querySelector("#replay").dataset.dkState === "done", null, { timeout: 20000 });
  await page.click('[data-sample*="etsy"]'); await page.waitForTimeout(700);
  await page.setInputFiles("#file", csvPath); await page.waitForTimeout(1200);
  await openD("#share-d");
  await page.click("#print", { noWaitAfter: true }).catch(() => {});
  await page.click("#share").catch(() => {});
  await page.click('a[href="method.html"]', { modifiers: [] }).catch(() => {});
});
const names = flow.events.map(e => e.event);
for (const n of ["page_view", "demo_started", "sample_loaded", "file_chosen", "result_shown", "cta_click"]) ok(names.includes(n), `flow: ${n} was sent (${names.join(",")})`);
ok(names.filter(n => n === "demo_started").length === 1, "flow: demo_started once per page load");
const ALLOWED = new Set(["page_view", "demo_started", "sample_loaded", "file_chosen", "result_shown", "cta_click", "waitlist_submit"]);
const SAFE_KEYS = new Set(["site", "page", "cta", "sample", "kind", "$process_person_profile", "$current_url", "$host", "$pathname", "$lib"]);
const all = flow.posts.map(p => p.body).join("\n");
for (const e of flow.events) {
  ok(ALLOWED.has(e.event), `event name allowed: ${e.event}`);
  ok(e.api_key === FAKE, "uses the one configured key");
  for (const k of Object.keys(e.properties)) ok(SAFE_KEYS.has(k), `property key allowed: ${k}`);
  ok(e.properties.$process_person_profile === false, "person profiles off on every event");
  ok(!/[#?]/.test(e.properties.$current_url), "URL has no hash or query");
  ok(e.properties.site === "nexus", "site label");
  ok(/^[0-9a-f-]{8,}$|^\d+$/.test(e.distinct_id), "anonymous random id");
}
for (const bad of [SECRET_NAME, "SENTINEL", "sentinel.person", "buyer1002", "@example.com", "Washington", "Ohio", "$19", "119%", "Order", "#1001"]) ok(!all.includes(bad), `payloads never contain "${bad}"`);
ok(flow.posts.every(p => p.url.includes("ip=0")), "IP not requested to be stored (ip=0)");
ok(flow.events.find(e => e.event === "file_chosen").properties.kind === "picker", "file_chosen has no file facts");
ok(flow.events.some(e => e.event === "sample_loaded" && e.properties.sample === "etsy"), "sample label is a fixed word");

// 2) Do Not Track sends nothing
const ctxDnt = await browser.newContext({ });
await ctxDnt.addInitScript(() => Object.defineProperty(navigator, "doNotTrack", { get: () => "1" }));
const dntPosts = []; await ctxDnt.route("**/*", r => { const u = r.request().url(); if (u.startsWith(PH)) { dntPosts.push(u); return r.fulfill({ status: 200, body: "{}" }); } return r.continue(); });
const dp = await ctxDnt.newPage(); await dp.goto(url, { waitUntil: "networkidle" }); await dp.locator("#states-d > summary").click(); await dp.click("#rp-play"); await dp.waitForTimeout(800); await ctxDnt.close();
ok(dntPosts.length === 0, "Do Not Track: zero requests to PostHog");

// 3) placeholder key sends nothing (a copy with the key swapped back to the placeholder)
const tmpP = mkdtempSync(join(tmpdir(), "nx-ph-"));
cpSync(ROOT, tmpP, { recursive: true, filter: s => !/\/(\.git|node_modules|docs)(\/|$)/.test(s) });
writeFileSync(join(tmpP, "web/analytics.js"), readFileSync(join(ROOT, "web/analytics.js"), "utf8").replace("phc_zt7xzu22fPbbxm7VkB6HNKqj3zTVJQM9MnWVzHhpPxFR", "phc_REPLACE_WITH_PROJECT_KEY"));
const ctxP = await browser.newContext(); const { url: url2, close: close2 } = await serve(tmpP);
const pPosts = []; await ctxP.route("**/*", r => { const u = r.request().url(); if (u.startsWith(PH)) { pPosts.push(u); return r.fulfill({ status: 200, body: "{}" }); } return r.continue(); });
const pp = await ctxP.newPage(); await pp.goto(url2, { waitUntil: "networkidle" }); await pp.locator("#states-d > summary").click(); await pp.click("#rp-play"); await pp.waitForTimeout(800); await ctxP.close(); close2();
ok(pPosts.length === 0, "placeholder key: zero requests to PostHog");

await browser.close(); close(); rmSync(tmp, { recursive: true, force: true });
console.log(`analytics: ${checks} checks passed; ${flow.events.length} events in the flow: ${names.join(", ")}`);
