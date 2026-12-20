// Local README GIF recording from design-a2.html: made-up demo shop only, no network, no model. Frames to OUT; encode with ffmpeg.
import { chromium } from 'playwright-core';
import { serve } from './serve.mjs';
import { mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = process.env.OUT || '/tmp/nx-a2-frames';
rmSync(OUT, { recursive: true, force: true }); mkdirSync(OUT, { recursive: true });
const { url, close } = await serve(ROOT);
const origin = url.replace(/\/$/, '');
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox', '--hide-scrollbars'] });
const ctx = await b.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
await ctx.route('**/*', r => { const u = r.request().url(); return u.startsWith(origin + '/') || /^(data|blob):/.test(u) ? r.continue() : r.abort(); });
const p = await ctx.newPage(); p.setDefaultTimeout(20000);
await p.goto(`${url}design-a2.html`, { waitUntil: 'networkidle' }); await p.waitForTimeout(800);
let n = 0; const fps = 12;
async function captureFor(ms) { const c = Math.max(1, Math.round(ms / (1000 / fps))); for (let i = 0; i < c; i++) { n++; await p.screenshot({ path: `${OUT}/${String(n).padStart(4, '0')}.png` }); await p.waitForTimeout(1000 / fps); } }
await captureFor(1600);
await p.evaluate(() => { document.getElementById('states-d').open = true; });
await p.locator('#replay').scrollIntoViewIfNeeded();
await captureFor(700);
await p.click('#rp-play');
await p.waitForTimeout(300);
await captureFor(11500);
await captureFor(2000);
const state = await p.getAttribute('#replay', 'data-dk-state');
await b.close(); close();
console.log(JSON.stringify({ frames: n, state, out: OUT }));
