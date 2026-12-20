// redesign-dec7 checks for design-a.html / design-b.html: axe (WCAG 2.1 AA + best practice, incl. color-contrast),
// 44px tap targets, no horizontal overflow, no outside network, the core flow, reduced motion, and screenshots.
// Usage: SHOTS=/path node tests/e2e/redesign-check.mjs [design-a.html design-b.html]
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
const here = path.dirname(fileURLToPath(import.meta.url)); const root = path.resolve(here, '../..');
const pages = process.argv.slice(2).length ? process.argv.slice(2) : ['design-a.html', 'design-b.html'];
const SHOTS = process.env.SHOTS || path.join(root, 'docs/screenshots/redesign-dec7'); fs.mkdirSync(SHOTS, { recursive: true });
const AXE = fs.readFileSync(path.join(here, 'node_modules/axe-core/axe.min.js'), 'utf8');
const types = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.json':'application/json', '.woff2':'font/woff2', '.csv':'text/csv', '.png':'image/png', '.svg':'image/svg+xml' };
const server = http.createServer((q, s) => { let p = decodeURIComponent(new URL(q.url, 'http://x').pathname); if (p.endsWith('/')) p += 'index.html';
  const f = path.join(root, p); if (!f.startsWith(root) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); }
  s.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s); });
await new Promise(r => server.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
let fails = 0; const results = {};
const ok = (c, m, r) => { if (!c) { fails++; console.log('FAIL', m); } r.push((c ? 'ok   ' : 'FAIL ') + m); };
async function ctx(vp, extra = {}) {
  const c = await browser.newContext({ viewport: vp, deviceScaleFactor: 1, bypassCSP: true, ...extra });
  await c.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
  c.outside = [];
  await c.route('**/*', rt => { const u = rt.request().url(); if (u.startsWith(base) || u.startsWith('data:')) return rt.continue(); c.outside.push(u); return rt.abort(); });
  return c;
}
async function axe(page) {
  await page.waitForTimeout(700); // let the entrance animation finish so contrast is read at full opacity
  await page.addScriptTag({ content: AXE });
  return page.evaluate(async () => { const r = await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] } });
    return r.violations.map(v => ({ id: v.id, impact: v.impact, n: v.nodes.length, t: v.nodes.slice(0, 3).map(n => n.target.join(' ')) })); });
}
async function taps(page) {
  return page.evaluate(() => [...document.querySelectorAll('a[href], button, select, summary, input:not([type=radio]):not([type=checkbox]):not([type=file]), textarea, .seg label')]
    .filter(e => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && !e.closest('[hidden]') && !e.closest('.vh, .visually-hidden') && !e.classList.contains('skip'); })
    .filter(e => { if (e.tagName === 'A' && getComputedStyle(e).display === 'inline') { window.__inline = (window.__inline || 0) + 1; return false; } return true; })
    .map(e => { const r = e.getBoundingClientRect(); return { el: (e.id ? '#' + e.id : e.tagName.toLowerCase() + '.' + [...e.classList].join('.')) + ' “' + (e.textContent || e.getAttribute('aria-label') || '').trim().slice(0, 30) + '”', w: Math.round(r.width), h: Math.round(r.height) }; })
    .filter(x => x.h < 44 || x.w < 44));
}
const overflow = page => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const isNexus = fs.existsSync(path.join(root, 'data/thresholds.json'));
for (const pg of pages) {
  const key = pg.replace('.html', ''); const r = results[key] = [];
  for (const [label, vp] of [['1440', { width: 1440, height: 900 }], ['1280', { width: 1280, height: 800 }], ['390', { width: 390, height: 844 }]]) {
    const c = await ctx(vp); const page = await c.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message));
    await page.goto(base + pg + (isNexus ? '' : '?asof=2026-11-23'), { waitUntil: 'networkidle' }); await page.waitForTimeout(1200);
    await page.screenshot({ path: `${SHOTS}/${key}-${label}.png` });
    if (label !== '1280') await page.screenshot({ path: `${SHOTS}/${key}-${label}-full.png`, fullPage: true });
    const v = await axe(page); ok(!v.length, `${label} first screen axe: ${v.length ? JSON.stringify(v) : '0 violations'}`, r);
    const t = await taps(page); const inl = await page.evaluate(() => window.__inline || 0); ok(!t.length, `${label} first screen tap targets ≥44px: ${t.length ? JSON.stringify(t) : 'all pass'} (inline text links under the WCAG 2.5.8 inline exception: ${inl})`, r);
    const o = await overflow(page); ok(o <= 0, `${label} no horizontal overflow (${o}px)`, r);
    if (label === '1440') {
      const h = await page.evaluate(() => ({ fold: [...document.querySelectorAll('h1')].filter(e => e.offsetParent).map(e => e.textContent.trim()), heroBottom: Math.round((document.querySelector('.hero') || document.body).getBoundingClientRect().bottom) }));
      r.push(`info 1440 visible h1: ${JSON.stringify(h.fold)} · hero bottom ${h.heroBottom}px of 900`);
    }
    if (!isNexus) {
      await page.click('[data-ex=ups]:visible'); await page.click('#go');
      await page.waitForSelector('#s2:not([hidden])'); await page.waitForFunction(() => document.body.dataset.trail !== 'run', null, { timeout: 8000 }).catch(() => {});
      await page.waitForTimeout(600);
      ok(/\S/.test(await page.textContent('#h1-2')), `${label} sample → See who to contact → answer headline: “${(await page.textContent('#h1-2')).trim()}”`, r);
      ok(await page.isVisible('#example-note'), `${label} sample pill visible on the answer`, r);
      await page.screenshot({ path: `${SHOTS}/${key}-${label}-answer.png` });
      const v2 = await axe(page); ok(!v2.length, `${label} answer screen axe: ${v2.length ? JSON.stringify(v2) : '0 violations'}`, r);
      const t2 = await taps(page); ok(!t2.length, `${label} answer tap targets ≥44px: ${t2.length ? JSON.stringify(t2) : 'all pass'}`, r);
      await page.click('#copy'); await page.waitForTimeout(300);
      const clip = await page.evaluate(() => navigator.clipboard.readText()).catch(() => '');
      ok(clip.length > 40, `${label} Copy puts the message on the clipboard (${clip.length} chars)`, r);
      ok(await overflow(page) <= 0, `${label} answer no horizontal overflow`, r);
    } else {
      ok((await page.textContent('#headline')).trim() === 'Over the line in 2 states: Washington and Ohio.', `${label} demo result headline in the hero card`, r);
      ok((await page.textContent('#own-choose')).trim() === 'Check your Shopify or Etsy export', `${label} CTA reads “Check your Shopify or Etsy export”`, r);
      await page.setInputFiles('#file', path.join(root, 'samples/demo-etsy-orders.csv')); await page.waitForTimeout(1500);
      const head = (await page.textContent('#headline')).trim();
      ok(head && !(await page.isVisible('#demo-flag')), `${label} own file read in the browser → “${head}”`, r);
      await page.screenshot({ path: `${SHOTS}/${key}-${label}-file.png` });
      const v2 = await axe(page); ok(!v2.length, `${label} after-file axe: ${v2.length ? JSON.stringify(v2) : '0 violations'}`, r);
      ok(await overflow(page) <= 0, `${label} after-file no horizontal overflow`, r);
    }
    ok(!errs.length, `${label} no page errors ${errs.join(' | ')}`, r);
    ok(!c.outside.length, `${label} no outside network requests ${c.outside.join(' ')}`, r);
    await c.close();
  }
  const c = await ctx({ width: 1280, height: 800 }, { reducedMotion: 'reduce' }); const page = await c.newPage();
  await page.goto(base + pg, { waitUntil: 'networkidle' }); await page.waitForTimeout(300);
  const running = await page.evaluate(() => document.getAnimations().filter(a => a.playState === 'running').length);
  ok(running === 0, `reduced motion: ${running} running animations on load`, r);
  await c.close();
}
await browser.close(); server.close();
fs.writeFileSync(path.join(SHOTS, 'check-results.json'), JSON.stringify(results, null, 2));
for (const [k, v] of Object.entries(results)) { console.log(`\n== ${k}`); v.forEach(l => console.log(l)); }
console.log(`\n${fails ? fails + ' FAIL' : 'all checks pass'} · shots in ${SHOTS}`); process.exit(fails ? 1 : 0);
