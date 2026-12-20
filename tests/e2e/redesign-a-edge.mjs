// redesign-dec7, direction A only: interaction notes from the cross-check.
// Keyboard pass with focus indication, live-region announcements, no timed trail + focus move, explicit Under/Near/Over labels,
// "No state thresholds crossed in this file." with coverage, unsupported / empty / partial CSV messages,
// one legal line, the drop-zone CTA reachable on a phone, no outside requests. Usage: node tests/e2e/redesign-a-edge.mjs
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
const here = path.dirname(fileURLToPath(import.meta.url)); const root = path.resolve(here, '../..');
const types = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.json':'application/json', '.woff2':'font/woff2', '.csv':'text/csv' };
const server = http.createServer((q, s) => { let p = decodeURIComponent(new URL(q.url, 'http://x').pathname); const f = path.join(root, p);
  if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { s.writeHead(404); return s.end(); }
  s.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s); });
await new Promise(r => server.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
let fails = 0; const log = [];
const ok = (c, m) => { if (!c) fails++; log.push((c ? 'ok   ' : 'FAIL ') + m); };
const fx = n => path.join(root, 'tests/fixtures', n);
async function open(vp, opts = {}) {
  const c = await browser.newContext({ viewport: vp, ...opts }); c.outside = [];
  await c.route('**/*', rt => { const u = rt.request().url(); if (u.startsWith(base) || u.startsWith('data:')) return rt.continue(); c.outside.push(u); return rt.abort(); });
  const p = await c.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message));
  await p.addInitScript(() => { window.__live = [];
    document.addEventListener('DOMContentLoaded', () => { for (const id of ['status']) { const l = document.getElementById(id); if (l) new MutationObserver(() => { const t = l.textContent.trim(); if (t) window.__live.push(t); }).observe(l, { childList: true, characterData: true, subtree: true }); } }); });
  await p.goto(base + 'design-a.html', { waitUntil: 'networkidle' }); await p.waitForTimeout(900); return [c, p];
}
const live = p => p.evaluate(() => window.__live.slice());
const legalCount = p => p.evaluate(() => (document.body.innerText.match(/Not tax or legal advice/g) || []).length);

{ // desktop: keyboard, own file, labels
  const [c, p] = await open({ width: 1440, height: 900 });
  ok(await legalCount(p) === 1, `1440 “Not tax or legal advice” appears once on screen (${await legalCount(p)})`);
  const seq = [];
  for (let i = 0; i < 12; i++) { await p.keyboard.press('Tab');
    seq.push(await p.evaluate(() => { const e = document.activeElement; const cs = getComputedStyle(e); const r = e.getBoundingClientRect();
      const ring = (parseFloat(cs.outlineWidth) > 0 && cs.outlineStyle !== 'none') || (cs.boxShadow && cs.boxShadow !== 'none');
      return { el: (e.id ? '#' + e.id : e.tagName.toLowerCase()) + ' “' + (e.getAttribute('aria-label') || e.textContent || '').trim().slice(0, 26) + '”', ring, vis: r.width > 0 && r.top >= -1 && r.bottom <= innerHeight + 1 }; })); }
  log.push('info 1440 tab order: ' + seq.map(s => s.el).join(' → '));
  ok(seq.every(s => s.ring), `1440 first 12 Tab stops all show a focus ring (${seq.filter(s => !s.ring).map(s => s.el).join(', ') || 'all'})`);
  ok(seq.some(s => s.el.startsWith('#own-choose')), '1440 the “Check your export” button is reachable by Tab');
  // keyboard: choose the button (opens the picker; we feed the file directly), then read the result
  await p.setInputFiles('#file', path.join(root, 'samples/demo-etsy-orders.csv')); await p.waitForTimeout(500);
  ok(await p.evaluate(() => document.body.dataset.instant === '1' && !document.querySelector('.trail:not([hidden]):not(.done)')), '1440 no timed progress trail is left running after a file (result is stable, not auto-advancing)');
  const f = await p.evaluate(() => ({ active: document.activeElement.id, head: document.getElementById('headline').textContent.trim(), title: document.getElementById('card-title').textContent.trim(), flag: document.getElementById('demo-flag').offsetParent !== null, cov: document.getElementById('coverage').textContent.trim(), covVis: document.getElementById('coverage').offsetParent !== null }));
  log.push('info own file: ' + JSON.stringify(f));
  ok(f.active === 'headline', `1440 focus moves to the result headline (${f.active})`);
  ok(f.title === 'Your file' && !f.flag, '1440 card title switches to “Your file” and the Demo data chip disappears');
  ok(/orders/.test(f.cov) && f.covVis, '1440 coverage (platform, orders, range) is shown beside the headline');
  log.push('info live announcements: ' + JSON.stringify(await live(p)));
  ok((await live(p)).length > 0, '1440 the status live region announced the file read');
  // explicit Under/Near/Over labels
  await p.click('#more').catch(() => {}); await p.waitForTimeout(300);
  const rows = await p.evaluate(() => [...document.querySelectorAll('#bars .bar-row')].map(r => ({ cls: r.className, t: (r.querySelector('.bar-status') || {}).textContent || '' })));
  const bad = rows.filter(r => !/\b(Under|Near|Over|Registered|No sales tax|Not tracked|Unknown)\b/i.test(r.t));
  log.push('info bar status words: ' + JSON.stringify([...new Set(rows.map(r => r.t.trim()))]));
  ok(rows.length >= 11 && !bad.length, `1440 every state row carries a text status, not colour alone (${rows.length} rows, ${bad.length} without)`);
  ok(await p.evaluate(() => getComputedStyle(document.querySelector('#bars .bar-meta') || document.body).fontVariantNumeric.includes('tabular') || getComputedStyle(document.getElementById('card-title').closest('.hero-card')).fontVariantNumeric.includes('tabular')), '1440 tabular numerals in the card');
  ok(c.outside.length === 0, `no outside requests (${c.outside.length})`); ok(!p.errs.length, 'no page errors ' + p.errs.join(';'));
  await c.close();
}
{ // demo state
  const [c, p] = await open({ width: 1440, height: 900 });
  const d = await p.evaluate(() => ({ title: document.getElementById('card-title').textContent.trim(), flag: document.getElementById('demo-flag').textContent.trim(), replay: document.getElementById('card-replay').offsetParent !== null, link: document.querySelector('#subhead a') ? document.querySelector('#subhead a').getAttribute('href') : null, never: /never calls a model/.test(document.body.innerText), calc: document.querySelector('details.calc').innerText.replace(/\s+/g, ' ') }));
  log.push('info demo card: ' + JSON.stringify(d));
  ok(d.title === 'Example shop' && /demo/i.test(d.flag) && d.replay, 'demo: “Example shop” + Demo data chip + Replay control');
  ok(d.link === '#bars', 'demo: “Close: Georgia” links to See every state');
  ok(d.never, 'demo: “the page never calls a model” is visible');
  await c.close();
}
{ // own files with Near and Over rows: explicit text labels
  for (const [name, file, want] of [['near-band file', '23-near-band.csv', 'Near'], ['over-the-line file (the demo CSV uploaded as own file)', '../../samples/demo-shopify-orders.csv', 'Over'], ['mixed file', '01-shopify-basic.csv', null]]) {
    const [c, p] = await open({ width: 1440, height: 900 });
    await p.setInputFiles('#file', fx(file)); await p.waitForTimeout(600); await p.click('#more').catch(() => {}); await p.waitForTimeout(300);
    const w = await p.evaluate(() => [...document.querySelectorAll('#bars .bar-row')].map(r => ({ s: (r.querySelector('.bar-status') || {}).textContent, sr: (r.querySelector('.visually-hidden') || {}).textContent, cls: r.className.replace('bar-row ', '') })));
    const words = [...new Set(w.map(x => x.s))]; log.push(`info ${name}: ${w.length} rows, labels ${JSON.stringify(words)}, headline “${await p.textContent('#headline')}”`);
    ok(w.length > 0 && w.every(x => /^(Over|Near|Under)$/.test((x.s || '').trim()) || /marketplace/i.test(x.s || '')), `${name}: every row has a text label (Over / Near / Under)`);
    if (want) ok(words.includes(want), `${name}: shows a “${want}” label`);
    ok(w.every(x => /(Over|Near|Under)\b|marketplace/.test(x.sr || '')), `${name}: the screen-reader text repeats the status`);
    await c.close();
  }
}
// unsupported / empty / partial files
for (const [name, file] of [['unrecognised CSV', '18-unrecognised.csv'], ['empty Shopify export (headers only)', '21-empty-shopify.csv'], ['empty file', '22-empty-file.csv'], ['Etsy headers only', '32-etsy-headers-only.csv'], ['bad dates', '28-bad-dates.csv']]) {
  const [c, p] = await open({ width: 390, height: 844 });
  await p.setInputFiles('#file', fx(file)); await p.waitForTimeout(700);
  const s = await p.evaluate(() => ({ status: document.getElementById('status').textContent.trim(), err: document.getElementById('status').classList.contains('error'), head: document.getElementById('headline').textContent.trim(), rows: [...document.querySelectorAll('#file-list li')].map(l => l.innerText.replace(/\s+/g, ' ')), cov: document.getElementById('coverage').textContent.trim() }));
  log.push(`info ${name}: ${JSON.stringify(s)}`);
  ok(!p.errs.length && s.status.length > 8, `${name}: no page error and a plain status message (“${s.status.slice(0, 110)}”)`);
  await c.close();
}
{ // 390
  const [c, p] = await open({ width: 390, height: 844 });
  const b = await p.evaluate(() => { const r = document.getElementById('own-choose').getBoundingClientRect(); return [Math.round(r.top), Math.round(r.bottom), getComputedStyle(document.getElementById('drop')).borderTopStyle]; });
  ok(b[1] <= 844, `390 primary action is on the first screen (bottom ${b[1]} of 844)`); ok(b[2] === 'none', `390 plain button, no dashed drop box (${b[2]})`);
  await c.close();
  const [c2, p2] = await open({ width: 1440, height: 900 });
  ok(await p2.evaluate(() => getComputedStyle(document.getElementById('drop')).borderTopStyle === 'dashed'), '1440 the CTA sits inside a dashed drop zone');
  await c2.close();
}
{ const c = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' }); const p = await c.newPage(); await p.goto(base + 'design-a.html', { waitUntil: 'networkidle' }); await p.waitForTimeout(600);
  const anim = await p.evaluate(() => [...document.querySelectorAll('*')].filter(e => { const s = getComputedStyle(e); return s.animationName !== 'none' && parseFloat(s.animationDuration) > 0.01; }).length);
  ok(anim === 0, `reduced motion: no running animations (${anim})`); await c.close(); }
await browser.close(); server.close();
console.log(log.join('\n')); console.log(fails ? `\n${fails} FAIL` : '\nall pass'); process.exit(fails ? 1 : 0);
