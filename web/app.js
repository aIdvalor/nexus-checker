// UI only: reads the file locally, calls the pure modules, renders. No network calls except
// fetching this site's own sample files and JSON. Never calls a model or an outside service.
import table from '../data/thresholds.json' with { type: 'json' };
import { parseOrders, FORMATS } from '../src/parse.js';
import { computeExposure } from '../src/nexus.js';
import { ingestFile, findDuplicate, mergeFiles } from '../src/files.js';
import { buildSummary, encodeShare, decodeShare, shareUrl, issueUrl, PUBLIC_PAGE } from '../src/share.js';
import { windowClosed, windowPhrase, prettyDate } from '../src/periods.js';
import demoSnap from '../data/demo-shopify-view.json' with { type: 'json' };

const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches || document.body.dataset.instant === '1'; // data-instant: a page can ask for no timed progress steps
const waitMs = ms => new Promise(r => setTimeout(r, ms));
const TRAIL = ['read', 'check', 'build'];
function setTrail(state) {
  const el = $('#trail');
  if (!el) return;
  if (state === 'off') {
    el.hidden = true;
    el.classList.remove('working', 'done');
    el.querySelectorAll('[data-step]').forEach(li => li.classList.remove('is-current', 'is-done'));
    return;
  }
  el.hidden = false;
  const idx = state === 'done' ? TRAIL.length : TRAIL.indexOf(state);
  el.classList.toggle('working', state !== 'done');
  el.classList.toggle('done', state === 'done');
  el.querySelectorAll('[data-step]').forEach((li, i) => {
    li.classList.toggle('is-current', i === idx);
    li.classList.toggle('is-done', i < idx || state === 'done');
  });
}
window.__setTrail = setTrail;

async function ensureDemoOrders() {
  if (parsed?.orders?.length) return parsed;
  const text = await (await fetch('samples/demo-shopify-orders.csv')).text();
  parsed = parseOrders(text);
  isDemo = true;
  demoKind = 'shopify';
  fileLabel = 'Shopify demo shop';
  return parsed;
}

function applyDemoSnapshot({ focus = false } = {}) {
  isDemo = true;
  demoKind = 'shopify';
  isShared = false;
  files = [];
  renderFiles();
  parsed = { format: 'shopify', orders: [], warnings: demoSnap.warnings || [], droppedWithin: demoSnap.droppedWithin || 0 };
  lastOut = demoSnap.out;
  fileLabel = demoSnap.label;
  asofTouched = false;
  $('#asof').value = lastOut.summary.asOf;
  setTrail('off');
  paintResult(lastOut, { focus, animate: false });
  setupReplay();
  status(`Showing the ${demoSnap.label} (${lastOut.summary.ordersRead.toLocaleString()} orders). Nothing was uploaded.`);
}


const $ = s => document.querySelector(s);
const usd = n => n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const pct = n => `${Math.round(n * 100)}%`;
function compactLine(s, driver) {
  if (driver === 'transactions') return `${Number(s.transaction_threshold).toLocaleString('en-US')} orders`;
  const n = s.sales_threshold;
  if (n >= 1_000_000 && n % 1_000_000 === 0) return `$${n / 1_000_000}M`;
  if (n >= 1_000 && n % 1_000 === 0) return `$${n / 1_000}k`;
  return usd(n);
}
const PERIOD = {
  current_or_prior_calendar_year: 'current or previous year',
  prior_calendar_year: 'previous calendar year',
  prior_4_completed_quarters: 'last four completed quarters',
  trailing_12_months: 'trailing 12 months',
  '12_months_ending_sep_30': 'the 12 months ending 30 September',
  prior_12_full_calendar_months: 'the previous 12 full calendar months',
};
function compactDollars(n) {
  if (n >= 1_000_000 && n % 1_000_000 === 0) return `$${n / 1_000_000}M`;
  if (n >= 1_000 && n % 1_000 === 0) return `$${n / 1_000}k`;
  return usd(n);
}
function rulePhrase(s) {
  const period = PERIOD[s.measurement_period] || s.measurement_period;
  const dollars = `${s.sales_comparison === 'gt' ? 'over' : 'at least'} ${compactDollars(s.sales_threshold)}`;
  if (s.logic === 'sales_only' || !s.transaction_threshold) return `${dollars}, ${period}`;
  const orders = s.transaction_comparison === 'gt' ? `over ${s.transaction_threshold} orders` : `${s.transaction_threshold}+ orders`;
  return `${dollars} ${s.logic} ${orders}, ${period}`;
}
function statusWord(r) {
  if (r.cantTell) return '';
  return r.band === 'over' ? 'Over' : r.band === 'near' ? 'Near' : 'Under';
}
const list = names => names.length <= 2 ? names.join(' and ') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;

function distanceText(r, { closed = false } = {}) {
  const s = byCode[r.code] || r.stateRow;
  if (!s) return '';
  const underWord = closed ? 'short of the line' : 'to go';
  if (r.driver === 'transactions' && s.transaction_threshold) {
    const diff = r.transactions - s.transaction_threshold;
    if (r.band === 'over') {
      const n = Math.abs(diff);
      return n === 1 ? '1 order over' : `${n.toLocaleString('en-US')} orders over`;
    }
    const n = Math.max(0, s.transaction_threshold - r.transactions);
    return n === 1 ? `1 order ${underWord}` : `${n.toLocaleString('en-US')} orders ${underWord}`;
  }
  if (r.band === 'over') return `${usd(Math.max(0, r.sales - s.sales_threshold))} over`;
  return `${usd(Math.max(0, s.sales_threshold - r.sales))} ${underWord}`;
}

function yearTrigger(r) {
  return r.band === 'over' ? (phraseOf(r) || '') : '';
}

function asOfDate() {
  if (isShared && lastSummary?.asOf) return lastSummary.asOf;
  return lastOut?.summary?.asOf || $('#asof')?.value || '';
}

function phraseOf(r) {
  return r.windowLabel || windowPhrase(r.window) || '';
}

function closeBit(r) {
  const w = phraseOf(r);
  return `${r.name} (${pct(r.exposure)}${w ? ' ' + w : ''})`;
}

function openWindowNote(r, asOf) {
  if (!asOf || !r.allWindows || r.band === 'over') return '';
  const open = r.allWindows.find(e => e.window && !windowClosed(e.window, asOf) && e.window.start !== r.window?.start);
  if (!open) return '';
  return `This year so far: ${pct(open.exposure)}.`;
}

function excludedNote(r) {
  if (r.cantTell) return 'may include marketplace sales';
  if (!r.marketplaceExcluded) return '';
  const n = r.marketplaceExcluded;
  const noun = n === 1 ? 'order' : 'orders';
  const pools = okFiles().length
    ? okFiles()
    : (parsed?.format ? [{ format: parsed.format, orders: parsed.orders }] : []);
  const formats = new Set();
  for (const f of pools) {
    if ((f.orders || []).some(o => o.state === r.code && o.marketplace && !o.marketplaceUnknown && !o.excluded)) {
      formats.add(f.format);
    }
  }
  if (formats.size === 1 && [...formats][0] === 'etsy') {
    return `${n} Etsy ${noun} don't count here`.replace("1 Etsy order don't", "1 Etsy order doesn't");
  }
  if (n === 1) return "1 marketplace order doesn't count here";
  return `${n} marketplace orders don't count here`;
}

function fileDateRange(orders) {
  const dates = (orders || []).map(o => o.date).filter(Boolean).sort();
  if (!dates.length) return '';
  const fmt = d => ({ m: MONTH[+d.slice(5, 7) - 1].slice(0, 3), y: d.slice(0, 4), mon: +d.slice(5, 7) });
  const a = fmt(dates[0]), b = fmt(dates.at(-1));
  if (a.y === b.y && a.mon === b.mon) return `${a.m} ${a.y}`;
  if (a.y === b.y) return `${a.m}–${b.m} ${a.y}`;
  return `${a.m} ${a.y}–${b.m} ${b.y}`;
}

function registerUrl(s) {
  return s?.source_url || '';
}
const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const TOP = 10;
const MAX = 1.5;
const LINE_AT = 100 / MAX;

let parsed = null, fileLabel = '', showAll = false, isDemo = false, demoKind = null, lastOut = null;
let files = [];
let includeDollars = false, isShared = false, lastSummary = null, asofTouched = false;
const REG_KEY = 'nexus-registered';
function loadRegistered() {
  try { return new Set(JSON.parse(localStorage.getItem(REG_KEY) || '[]')); } catch { return new Set(); }
}
let registered = loadRegistered();
function setRegistered(code, on) {
  if (on) registered.add(code); else registered.delete(code);
  try { localStorage.setItem(REG_KEY, JSON.stringify([...registered])); } catch { /* private mode: keep in memory */ }
}
function paceText(r) {
  return r.pace ? `At this pace you cross ${r.name} in about ${r.pace.months} month${r.pace.months === 1 ? '' : 's'} (around ${r.pace.label}).` : '';
}
function pastText(r) {
  if (!r.pastYears?.length) return '';
  const lead = r.band === 'over' ? 'Also crossed' : 'Crossed';
  return `${lead} in ${list(r.pastYears.map(String))} — ask your accountant about back tax.`;
}
let fileSeq = 0;
let replayPlayer = null;
const byCode = Object.fromEntries(table.states.map(s => [s.code, s]));
const STATE_PAGES = new Set(['california', 'colorado', 'florida', 'georgia', 'illinois', 'louisiana', 'new-york', 'pennsylvania', 'tennessee', 'texas']);
const slug = name => name.toLowerCase().replace(/[^a-z]+/g, '-');

const verifiedDates = table.states.filter(s => s.has_sales_tax).map(s => s.last_verified);
const vmin = verifiedDates.reduce((a, b) => (a < b ? a : b));
const vmax = verifiedDates.reduce((a, b) => (a > b ? a : b));
const verifiedLabel = vmin === vmax ? vmin : `${vmin} to ${vmax}`;
$('#verified-date').textContent = verifiedLabel;
$('#foot-date').textContent = verifiedLabel;

function todayLocal() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function status(msg, isError = false) { const el = $('#status'); el.textContent = msg; el.classList.toggle('error', isError); }

function phrase() {
  const n = files.filter(f => f.ok).length;
  return isDemo ? 'this demo shop' : n >= 2 ? 'these files' : 'this file';
}

function score(sales, transactions, s) {
  const salesPct = s.sales_threshold ? sales / s.sales_threshold : 0;
  const salesMet = s.sales_comparison === 'gt' ? sales > s.sales_threshold : sales >= s.sales_threshold;
  let exposure, driver, met;
  if (s.logic === 'sales_only' || !s.transaction_threshold) {
    exposure = salesPct; driver = 'sales'; met = salesMet;
  } else {
    const txnPct = transactions / s.transaction_threshold;
    const txnMet = s.transaction_comparison === 'gt' ? transactions > s.transaction_threshold : transactions >= s.transaction_threshold;
    if (s.logic === 'or') {
      driver = txnPct > salesPct ? 'transactions' : 'sales';
      exposure = Math.max(salesPct, txnPct);
      met = salesMet || txnMet;
    } else {
      driver = txnPct < salesPct ? 'transactions' : 'sales';
      exposure = Math.min(salesPct, txnPct);
      met = salesMet && txnMet;
    }
  }
  const band = met ? 'over' : exposure >= 0.7 ? 'near' : 'under';
  return { sales, transactions, exposure, driver, band };
}

function barItems(rows) {
  return rows.map((r, i) => {
    const s = byCode[r.code] || r.stateRow;
    const w = Math.min(r.exposure, MAX) / MAX * 100;
    const hide = !!r.hideAmounts;
    const unit = hide ? 'the line' : compactLine(s, r.driver);
    const what = hide ? `${pct(r.exposure)} of the line` : (r.driver === 'transactions' ? `${r.transactions.toLocaleString()} of ${s.transaction_threshold} orders` : `${usd(r.sales)} of ${usd(s.sales_threshold)}`);
    const status = statusWord(r);
    const showRule = r.cantTell || r.band === 'over' || r.band === 'near';
    const rule = rulePhrase(s);
    const href = registerUrl(s);
    const source = href ? `<a href="${escapeHtml(href)}" rel="noopener noreferrer" target="_blank">source</a> (checked ${s.last_verified})` : '';
    const review = s.status === 'needs_review' ? ', threshold needs review' : '';
    const mktNote = excludedNote(r);
    const extras = [review ? 'needs review' : '', mktNote].filter(Boolean).join(' · ');
    const closed = windowClosed(r.window, asOfDate());
    const togo = hide ? '' : distanceText(r, { closed });
    const year = r.band === 'over' ? yearTrigger(r) : '';
    const alsoOpen = hide ? '' : openWindowNote(r, asOfDate());
    const cameClose = closed && r.band === 'near' && togo
      ? `Came close ${phraseOf(r)} — ${togo}.`
      : '';
    const nearLine = r.band === 'near' && togo
      ? (cameClose ? `${cameClose}${alsoOpen ? ` ${alsoOpen}` : ''}` : `Watch: ${togo}${alsoOpen ? ` ${alsoOpen}` : ''}`)
      : (alsoOpen || '');
    const nextHtml = r.cantTell ? '' : r.band === 'over' && href
      ? `<span class="bar-next-in"><a class="register-link" href="${escapeHtml(href)}" rel="noopener noreferrer" target="_blank">Register with ${escapeHtml(r.name)} →</a>${year ? `<span class="bar-year">${escapeHtml(year)}</span>` : ''}</span>`
      : r.band === 'near' && nearLine
        ? `<span class="bar-next-in"><span class="watch-line">${escapeHtml(nearLine)}</span></span>`
        : '';
    const label = r.cantTell
      ? `${r.name}: ${pct(r.exposure)} of ${unit}, ${what}, ${togo}, may include marketplace sales. Rule: ${rule}. ${source.replace(/<[^>]+>/g, '')}.`
      : `${r.name}: ${status}. ${pct(r.exposure)} of ${unit}, ${what}, ${togo}${year ? `, ${year}` : ''}${nearLine ? `. ${nearLine}` : ''}. Rule: ${rule}${review}.`;
    const pace = r.band !== 'over' ? paceText(r) : '';
    const past = pastText(r);
    const regHtml = !r.noRegister && r.band === 'over' && !r.cantTell && 'pastYears' in r
      ? `<label class="reg-toggle"><input type="checkbox" data-reg="${r.code}"> I'm registered here<span class="visually-hidden"> (${escapeHtml(r.name)})</span></label>` : '';
    const extraLabel = [pace ? `Estimate: ${pace}` : '', past].filter(Boolean).join(' ');
    const lineLabel = i === 0 ? `<span class="bar-line-label" style="left:${LINE_AT}%">100%</span>` : '';
    const rowClass = r.cantTell ? 'cant-tell' : r.band;
    const statusHtml = status
      ? `<span class="bar-status" aria-hidden="true">${status}</span>`
      : `<span class="bar-status bar-status-note" aria-hidden="true">May include marketplace sales</span>`;
    return { html: `<li class="bar-row ${rowClass}"><span class="visually-hidden">${label}${extraLabel ? ` ${extraLabel}` : ''}</span>
      <span class="bar-name" aria-hidden="true">${r.name}</span>
      ${statusHtml}
      <span class="bar-track" aria-hidden="true"><span class="bar-fill" style="width:0%"></span><span class="bar-line" style="left:${LINE_AT}%"></span>${lineLabel}</span>
      <span class="bar-amt" aria-hidden="true"><span class="bar-pct"><span class="bar-pct-num">${pct(r.exposure)}</span> <span class="bar-unit">of ${unit}</span></span>
      <span class="bar-togo">${togo}</span>
      <span class="bar-meta">${what}${extras ? ` · ${extras}` : ''}</span></span>
      ${nextHtml || regHtml || pace || past ? `<span class="bar-next">${nextHtml}${regHtml}${pace ? `<span class="bar-pace" aria-hidden="true">${pace} <span class="est">Estimate.</span></span>` : ''}${past ? `<span class="bar-past" aria-hidden="true">${past}</span>` : ''}</span>` : ''}
      ${showRule ? `<span class="bar-rule">${rule} · ${source}</span>` : ''}</li>`, width: `${w}%` };
  });
}

function paintBars(el, rows, { animate = false, staticFill = false } = {}) {
  if (el.id === 'bars' && !el.dataset.armed) { el.dataset.armed = '1'; setTimeout(() => el.classList.add('played'), 1200); }
  const items = barItems(rows);
  el.classList.toggle('static', !!staticFill);
  el.innerHTML = items.map(x => x.html).join('');
  const apply = () => el.querySelectorAll('.bar-fill').forEach((n, i) => { n.style.width = items[i].width; });
  if (animate && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    requestAnimationFrame(() => requestAnimationFrame(apply));
  } else {
    apply();
  }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function okFiles() { return files.filter(f => f.ok); }

function shortError(msg) {
  if (!msg) return 'Could not be read';
  if (/Unrecognised CSV/i.test(msg)) return 'Unrecognised';
  return msg.split('.')[0];
}

function renderFiles() {
  const row = $('#file-row');
  const list = $('#file-list');
  const choose = $('#own-choose');
  const cta = $('#own-cta');
  if (!list || !row) return;
  if (!files.length) {
    row.hidden = true;
    list.innerHTML = '';
    if (choose) choose.hidden = false;
    if (cta) cta.hidden = false;
    return;
  }
  row.hidden = false;
  if (choose) choose.hidden = true;
  if (cta) cta.hidden = true;
  list.innerHTML = files.map(f => {
    const platform = f.format === 'etsy' ? 'Etsy' : f.format === 'shopify' ? 'Shopify' : 'Unrecognised';
    const range = f.ok ? fileDateRange(f.orders) : '';
    const count = f.ok
      ? `${f.orders.length.toLocaleString()} order${f.orders.length === 1 ? '' : 's'}${range ? ` · ${range}` : ''}`
      : "Can't read this one. Shopify or Etsy exports only.";
    const notes = [];
    if (f.ok && f.orders.some(o => o.marketplaceUnknown)) notes.push('source column blank');
    if (f.ok && f.warnings.length) notes.push(f.warnings[0]);
    const meta = f.ok
      ? (notes.length ? `${platform} · ${count} · ${notes.join(' · ')}` : `${platform} · ${count}`)
      : count;
    return `<li class="file-chip${f.ok ? '' : ' error'}">
      <span class="file-name">${escapeHtml(f.name)}</span>
      <span class="file-meta">${escapeHtml(meta)}</span>
      <button type="button" class="file-remove" data-id="${escapeHtml(f.id)}" aria-label="Remove ${escapeHtml(f.name)}">×</button>
    </li>`;
  }).join('');
}

async function applyFiles({ focus = true, extraStatus = '' } = {}) {
  const ok = okFiles();
  renderFiles();
  if (!ok.length) {
    const msg = files.length
      ? files.map(f => `${f.name} could not be read.`).join(' ')
      : '';
    if (isDemo && parsed) {
      status((msg + (msg ? ' The demo shop is still showing.' : '') + (extraStatus ? ` ${extraStatus}` : '')).trim(), true);
      return;
    }
    status((msg + (extraStatus ? ` ${extraStatus}` : '')).trim(), true);
    return;
  }
  parsed = mergeFiles(ok);
  fileLabel = ok.length === 1 ? ok[0].name : `${ok.length} files`;
  isDemo = false;
  demoKind = null;
  const n = parsed.orders.length.toLocaleString();
  const bits = [];
  if (ok.length === 1) {
    bits.push(`Read ${n} orders from ${ok[0].name} (${FORMATS[ok[0].format].label}). Nothing was uploaded.`);
  } else {
    bits.push(`Read ${n} orders across ${ok.length} files. Nothing was uploaded.`);
  }
  const bad = files.filter(f => !f.ok);
  if (bad.length) bits.push(bad.map(f => `${f.name} could not be read.`).join(' '));
  if (extraStatus) bits.push(extraStatus);
  status(bits.join(' '));
  if (isShared) { isShared = false; history.replaceState(null, '', location.pathname + location.search); }
  if (!asofTouched) $('#asof').value = '';
  if (!parsed.orders.length && !$('#asof').value) $('#asof').value = todayLocal();
  showAll = false;
  const instant = reduceMotion();
  if (!instant) setTrail('read');
  if (!instant) { await waitMs(160); setTrail('check'); await waitMs(140); }
  render({ focus, animate: false });
  setupReplay();
  if (!instant) { setTrail('build'); await waitMs(140); setTrail('done'); }
  else setTrail('done');
}

async function addFiles(fileList) {
  if (!reduceMotion()) setTrail('read');
  const incoming = [];
  for (const f of fileList) {
    incoming.push(ingestFile({ name: f.name, size: f.size, text: await f.text() }));
  }
  const skipped = [];
  for (const c of incoming) {
    const rec = { ...c, id: `f${++fileSeq}` };
    const dup = findDuplicate(files, rec);
    if (dup) { skipped.push(rec.name); continue; }
    files.push(rec);
  }
  const extra = skipped.length
    ? (skipped.length === 1 ? `${skipped[0]} was already added.` : `${skipped.join(' and ')} were already added.`)
    : '';
  if (!incoming.length) return;
  if (!files.filter(f => f.ok).length && skipped.length && parsed) {
    status(extra, false);
    renderFiles();
    return;
  }
  await applyFiles({ focus: true, extraStatus: extra });
}

async function removeFile(id) {
  const f = files.find(x => x.id === id);
  files = files.filter(x => x.id !== id);
  const note = f ? `Removed ${f.name}.` : 'Removed a file.';
  if (!files.filter(x => x.ok).length) {
    files = [];
    renderFiles();
    applyDemoSnapshot({ focus: true });
    status(note + ' Showing the demo shop again.');
    return;
  }
  await applyFiles({ focus: true, extraStatus: note });
}

async function load(text, label, { focus = true, demo = null, trail = true } = {}) {
  try {
    files = [];
    renderFiles();
    if (demo) asofTouched = false;
    if (demo || !asofTouched) $('#asof').value = '';
    const instant = !trail || reduceMotion();
    if (trail && !instant) { setTrail('read'); await waitMs(180); }
    parsed = parseOrders(text);
    fileLabel = label;
    isDemo = !!demo;
    demoKind = demo;
    if (isShared) { isShared = false; history.replaceState(null, '', location.pathname + location.search); }
    const n = parsed.orders.length.toLocaleString();
    status(isDemo
      ? `Showing the ${label} (${n} orders). Nothing was uploaded.`
      : `Read ${n} orders from ${label} (${FORMATS[parsed.format].label}). Nothing was uploaded.`);
    if (!parsed.orders.length && !$('#asof').value) $('#asof').value = todayLocal();
    showAll = false;
    if (trail && !instant) { setTrail('check'); await waitMs(140); }
    render({ focus, animate: false });
    setupReplay();
    if (trail && !instant) { setTrail('build'); await waitMs(140); setTrail('done'); }
    else if (trail && instant) setTrail('done');
  } catch (e) {
    parsed = null;
    setTrail('off');
    status(e.message, true);
  }
}

$('#file').addEventListener('change', e => {
  const list = [...(e.target.files || [])];
  e.target.value = '';
  if (list.length) addFiles(list);
});
$('#own-choose').addEventListener('click', () => $('#file').click());
$('#start-over')?.addEventListener('click', () => {
  const b = document.querySelector('[data-sample*="shopify"]');
  if (b) { applyDemoSnapshot({ focus: true }); }
});
$('#add-file')?.addEventListener('click', () => $('#file').click());
$('#file-list')?.addEventListener('click', e => {
  const btn = e.target.closest('[data-id]');
  if (btn) removeFile(btn.dataset.id);
});
const drop = $('#drop');
drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('drag'); });
drop.addEventListener('dragleave', () => drop.classList.remove('drag'));
drop.addEventListener('drop', e => {
  e.preventDefault(); drop.classList.remove('drag');
  const list = [...(e.dataTransfer.files || [])];
  if (list.length) addFiles(list);
});
document.querySelectorAll('[data-sample]').forEach(b => b.addEventListener('click', () => {
  const kind = /etsy/i.test(b.dataset.sample) ? 'etsy' : 'shopify';
  if (kind === 'shopify') applyDemoSnapshot({ focus: true });
  else loadSample(b.dataset.sample, b.textContent, { focus: true, demo: kind });
}));
async function loadSample(path, label, opts = {}) {
  status('Loading sample…');
  return load(await (await fetch(path)).text(), label, opts);
}
$('#asof').addEventListener('change', async () => {
  asofTouched = true;
  if (!parsed?.orders?.length && lastOut && isDemo) await ensureDemoOrders();
  if (parsed) { render({ animate: true }); setupReplay(); }
});
document.querySelectorAll('[name=mkt]').forEach(r => r.addEventListener('change', async () => {
  if (!parsed?.orders?.length && lastOut && isDemo) await ensureDemoOrders();
  if (parsed) render({ animate: true });
}));
$('#more').addEventListener('click', () => { showAll = !showAll; render({ animate: false }); });

function renderRegistered(regd) {
  const box = $('#registered');
  if (!box) return;
  box.hidden = !regd.length;
  $('#registered-sum').textContent = `Registered (${regd.length}) · no alerts`;
  $('#registered-list').innerHTML = regd.map(r => `<li><span>${escapeHtml(r.name)}</span>
    <label class="reg-toggle"><input type="checkbox" data-reg="${r.code}" checked> I'm registered here<span class="visually-hidden"> (${escapeHtml(r.name)})</span></label>
    ${pastText(r) ? `<span class="bar-past">${pastText(r)}</span>` : ''}</li>`).join('');
}

function idList(ids) {
  const shown = ids.slice(0, 8).map(escapeHtml).join(', ');
  return ids.length > 8 ? `${shown} and ${ids.length - 8} more` : shown;
}
function renderImportCheck(sm) {
  const box = $('#import-check');
  if (!box) return;
  const dup = parsed?.droppedWithin || 0;
  const read = sm.ordersRead + dup;
  const missing = sm.missingShipTo.length;
  const rf = sm.refunds;
  const netted = rf.partial.length + rf.full.length;
  const bits = [`${read.toLocaleString()} orders read`];
  if (dup) bits.push(`${dup.toLocaleString()} duplicate${dup === 1 ? '' : 's'} dropped`);
  if (missing) bits.push(`${missing.toLocaleString()} missing ship-to state`);
  if (netted) bits.push(`${netted.toLocaleString()} refunded order${netted === 1 ? '' : 's'} netted`);
  $('#import-sum').textContent = bits.join(' · ');
  const d = [];
  if (sm.dateRange) d.push(`Orders dated ${sm.dateRange[0]} to ${sm.dateRange[1]}.`);
  d.push('State is taken from the shipping address, never billing.');
  if (dup) d.push(`${dup} order ID${dup === 1 ? '' : 's'} appeared twice on the same platform and counted once.`);
  if (missing) d.push(`No ship-to state, not counted in any state: ${idList(sm.missingShipTo)}.`);
  if (rf.partial.length) d.push(`Partly refunded, dollars netted: ${idList(rf.partial)}.`);
  if (rf.full.length) d.push(`Fully refunded, $0 but still one order each: ${idList(rf.full)}.`);
  if (rf.unknownAmount.length) d.push(`Marked partly refunded with no amount, counted at full value: ${idList(rf.unknownAmount)}.`);
  if (sm.excluded) d.push(`${sm.excluded} voided or cancelled order(s) not counted.`);
  $('#import-list').innerHTML = d.map(t => `<li>${t}</li>`).join('');
  box.hidden = false;
}

document.addEventListener('change', e => {
  const t = e.target.closest?.('[data-reg]');
  if (!t || (!parsed && !lastOut)) return;
  setRegistered(t.dataset.reg, t.checked);
  const name = byCode[t.dataset.reg]?.name || t.dataset.reg;
  render({ animate: false });
  status(t.checked ? `${name} moved to Registered. No alerts for it.` : `${name} is back in the list.`);
  const again = document.querySelector(`[data-reg="${t.dataset.reg}"]`);
  if (again) again.focus(); else $('#headline').focus();
});

function testText(s) {
  const dollars = usd(s.sales_threshold);
  if (s.logic === 'sales_only') return `${s.sales_comparison === 'gt' ? 'over' : 'at least'} ${dollars}`;
  const t = `${s.transaction_comparison === 'gt' ? 'over ' : ''}${s.transaction_threshold} orders`;
  return `${dollars} ${s.logic} ${t}`;
}

function chartCaption(over) {
  const note = "The black mark is each state's line.";
  const byTxn = over.filter(r => r.driver === 'transactions').map(r => r.name);
  if (!byTxn.length) return note;
  const clause = byTxn.length === 1
    ? `${byTxn[0]} counts orders, not dollars`
    : `${list(byTxn)} count orders, not dollars`;
  return `${note} ${clause}.`;
}

function render({ focus = false, animate = false } = {}) {
  // A file that was read but has zero orders gets its own (empty) result; only a demo or shared snapshot is repainted from lastOut.
  const emptyOwnFile = !!parsed && !isDemo && !isShared && okFiles().length > 0;
  if (!parsed?.orders?.length && !emptyOwnFile) {
    if (lastOut) paintResult(lastOut, { focus, animate });
    return;
  }
  const asOfInput = $('#asof').value || undefined;
  const marketplaceMode = document.querySelector('[name=mkt]:checked').value;
  const out = computeExposure(parsed.orders, table, { asOf: asOfInput, marketplaceMode });
  lastOut = out;
  if (!asOfInput) $('#asof').value = out.summary.asOf;
  paintResult(out, { focus, animate });
}

function paintResult(out, { focus = false, animate = false } = {}) {
  lastOut = out;
  const seen = out.results.filter(r => r.transactions > 0 || r.sales > 0 || r.marketplaceExcluded > 0 || r.cantTell || r.pastYears?.length);
  const regd = seen.filter(r => registered.has(r.code) && r.band === 'over' && !r.cantTell);
  const active = seen.filter(r => !regd.includes(r));
  const over = active.filter(r => !r.cantTell && r.band === 'over'), near = active.filter(r => !r.cantTell && r.band === 'near');
  const unsure = active.filter(r => r.cantTell);
  const nOk = okFiles().length;
  const kicker = $('#file-kicker');
  if (kicker) {
    if (!isDemo && nOk >= 2) {
      kicker.hidden = false;
      kicker.textContent = `From ${nOk} files`;
    } else {
      kicker.hidden = true;
      kicker.textContent = '';
    }
  }

  let head, sub;
  if (over.length) {
    head = `Over the line in ${over.length} state${over.length > 1 ? 's' : ''}: ${list(over.map(r => r.name))}.`;
    sub = [near.length ? `Close: ${closeBit(near[0])}.` : '',
      unsure.length ? `${list(unsure.map(r => r.name))} ${unsure.length > 1 ? 'are' : 'is'} shown counting every order and may include marketplace sales.` : ''].filter(Boolean).join(' ');
  } else if (near.length) {
    head = 'Not over the line in any state yet.';
    sub = `Close: ${closeBit(near[0])}.`;
    if (unsure.length) sub += ` ${list(unsure.map(r => r.name))} ${unsure.length > 1 ? 'are' : 'is'} shown counting every order and may include marketplace sales.`;
  } else if (unsure.length && !over.length) {
    head = 'Not over the line in any state yet.';
    sub = `${list(unsure.map(r => r.name))} ${unsure.length > 1 ? 'are' : 'is'} shown counting every order and may include marketplace sales.`;
  } else {
    head = 'Not over the line in any state yet.';
    sub = active.filter(r => !r.cantTell)[0] ? `Closest: ${active.find(r => !r.cantTell).name} at ${pct(active.find(r => !r.cantTell).exposure)} of its line.` : 'No US orders were found in a state with a sales tax.';
  }
  if (!over.length && regd.length) head = regd.length === 1 ? "Registered in the one state you're over." : `Registered in all ${regd.length} states you're over.`;
  const paced = active.filter(r => !r.cantTell && r.band !== 'over' && r.pace).sort((a, b) => a.pace.months - b.pace.months);
  if (paced.length) {
    const p = paced[0].pace;
    const when = `about ${p.months} month${p.months === 1 ? '' : 's'}`;
    sub = sub.includes(paced[0].name)
      ? sub.replace(/\.$/, `, ${when} away at this pace (estimate).`)
      : `${sub} Next: ${paced[0].name} in ${when} (estimate).`.trim();
  }
  $('#headline').textContent = head;
  $('#subhead').textContent = sub;
  renderRegistered(regd);
  renderImportCheck(out.summary);
  const mkt = out.summary.marketplaceMode === 'include_all' ? 'counting marketplace sales everywhere (conservative)' : "applying each state's published rule on whether marketplace sales count toward the seller's own threshold";
  $('#source-line').textContent = `As of ${prettyDate(out.summary.asOf)}, ${mkt}. Thresholds are taken from each state's published page, checked ${verifiedLabel}.`;
  $('#eyebrow').textContent = isDemo
    ? `Demo shop · made-up ${demoKind === 'etsy' ? 'Etsy' : 'Shopify'} orders · free, in your browser`
    : (okFiles().length >= 2
      ? 'Your files · stay on this device · free, in your browser'
      : 'Your file · stays on this device · free, in your browser');
  const flag = $('#demo-flag');
  if (flag) flag.hidden = !isDemo;
  $('#count-line').textContent = '45 states and DC checked.';

  $('#chart-cap').textContent = chartCaption(over);
  const shown = showAll ? active : active.slice(0, TOP);
  paintBars($('#bars'), shown, { animate, staticFill: !animate });
  const more = $('#more');
  more.hidden = active.length <= TOP;
  more.textContent = showAll ? `Show top ${TOP} only` : `Show all ${active.length} states with orders`;
  more.setAttribute('aria-expanded', String(showAll));

  const noTaxEl = $('#no-tax-list');
  if (noTaxEl) {
    noTaxEl.innerHTML = out.noTax.map(n => {
      const counts = `${n.orders.toLocaleString()} order${n.orders === 1 ? '' : 's'}, ${usd(n.sales)}`;
      const ak = n.code === 'AK'
        ? '<p class="no-tax-note">No statewide sales tax, but some local jurisdictions have their own remote-seller rules.</p>'
        : '';
      return `<li><span class="no-tax-name">${n.name}:</span> ${counts}${ak}</li>`;
    }).join('');
  }

  $('#table tbody').innerHTML = active.map(r => {
    const s = byCode[r.code];
    const page = STATE_PAGES.has(slug(r.name)) ? `<a href="pages/${slug(r.name)}.html">${r.name}</a>` : r.name;
    return `<tr><th scope="row">${page}</th><td>${testText(s)}</td><td>${prettyDate(r.window.start)} to ${prettyDate(r.window.end)}</td>
      <td class="num">${usd(r.sales)}</td><td class="num">${r.transactions.toLocaleString()}</td><td class="num">${pct(r.exposure)}</td>
      <td><a href="${s.source_url}" rel="noopener noreferrer" target="_blank">${s.status === 'verified' ? 'source' : '<span class="tag tag-review">needs review</span>'}</a>${excludedNote(r) ? `<br><span class="hint">${excludedNote(r)}</span>` : ''}</td></tr>`;
  }).join('');

  const q = [];
  const sm = out.summary;
  if (sm.excluded) q.push(`${sm.excluded} voided or cancelled order(s) were not counted.`);
  if (sm.nonUS) q.push(`${sm.nonUS} order(s) shipped outside the US.`);
  if (sm.territories) q.push(`${sm.territories} order(s) went to US territories or military addresses, which are outside this table.`);
  if (sm.unmapped.length) q.push(`${sm.unmapped.length} order(s) had a state we could not read: ${[...new Set(sm.unmapped)].slice(0, 5).map(s => `"${s}"`).join(', ')}.`);
  for (const w of parsed?.warnings || []) q.push(w);
  const multi = okFiles().length >= 2;
  const qSum = document.querySelector('#quality > summary');
  if (qSum) qSum.textContent = multi ? 'What was left out of these files' : 'What was left out of this file';
  const emptyQ = multi ? 'Nothing was left out of these files.' : 'Nothing was left out of this file.';
  $('#quality-list').innerHTML = (q.length ? q : [emptyQ]).map(t => `<li>${t}</li>`).join('');

  $('#sources').innerHTML = table.states.filter(s => s.has_sales_tax).map(s =>
    `<li><a href="${s.source_url}" rel="noopener noreferrer" target="_blank">${s.name}</a> <span class="hint">(${s.last_verified})</span>${s.status === 'needs_review' ? ' <span class="tag tag-review">needs review</span>' : ''}</li>`).join('');

  paintShare(out);
  if (focus) $('#headline').focus();
  // Lets a page theme reword display text; the detail holds counts and date ranges only, and nothing leaves the page.
  document.dispatchEvent(new CustomEvent('nx:painted', { detail: { isDemo, asOf: out.summary.asOf, ordersRead: out.summary.ordersRead,
    files: okFiles().map(f => ({ format: f.format, orders: f.orders.length, range: fileDateRange(f.orders) })) } }));
}

function monthEnd(ym, cap) {
  if (cap && ym === cap.slice(0, 7)) return cap;
  const y = +ym.slice(0, 4), m = +ym.slice(5, 7);
  return new Date(y, m, 0).toISOString().slice(0, 10);
}

function accumulate(orders, through) {
  let sales = 0, transactions = 0;
  for (const o of orders) {
    if (o.date <= through) { sales += o.net; transactions += 1; }
  }
  return { sales, transactions };
}

function monthLabel(through) {
  const name = MONTH[+through.slice(5, 7) - 1];
  const isLast = lastOut && through === lastOut.summary.asOf;
  const lastDay = monthEnd(through.slice(0, 7));
  return (isLast || through !== lastDay) ? `${name} ${+through.slice(8)}` : name;
}

function replayLabel(step, prev) {
  const when = monthLabel(step.through);
  if (step.wa.band === 'over' && (!prev || prev.wa.band !== 'over')) {
    return `${when}: Washington crosses its ${usd(byCode.WA.sales_threshold)} dollar line.`;
  }
  if (step.oh.band === 'over' && (!prev || prev.oh.band !== 'over')) {
    return `${when}: Ohio reaches ${byCode.OH.transaction_threshold} orders and goes over on order count.`;
  }
  if (!prev) {
    return `${when}: Washington is at ${usd(step.wa.sales)} (${pct(step.wa.exposure)} of its dollar line). Ohio has ${step.oh.transactions} of ${byCode.OH.transaction_threshold} orders.`;
  }
  if (step.last) {
    return `${when}: on this demo shop, sales are over the line for registering in Washington and Ohio.`;
  }
  const waBit = step.wa.band === 'over'
    ? `Washington is ${pct(step.wa.exposure)} of its dollar line`
    : `Washington is at ${usd(step.wa.sales)} (${pct(step.wa.exposure)} of its dollar line)`;
  const ohBit = step.oh.driver === 'transactions'
    ? `Ohio has ${step.oh.transactions} of ${byCode.OH.transaction_threshold} orders`
    : `Ohio is at ${usd(step.oh.sales)}`;
  return `${when}: ${waBit}. ${ohBit}.`;
}

function buildReplaySteps() {
  if (!parsed || !lastOut) return [];
  const waRes = lastOut.results.find(r => r.code === 'WA');
  const ohRes = lastOut.results.find(r => r.code === 'OH');
  if (!waRes || !ohRes) return [];
  const waOrders = parsed.orders.filter(o => o.state === 'WA' && !o.excluded && o.date >= waRes.window.start && o.date <= waRes.window.end);
  const ohOrders = parsed.orders.filter(o => o.state === 'OH' && !o.excluded && o.date >= ohRes.window.start && o.date <= ohRes.window.end);
  const months = [...new Set([...waOrders, ...ohOrders].map(o => o.date.slice(0, 7)))].sort();
  if (!months.length) return [];
  const cap = lastOut.summary.asOf;
  const steps = [];
  for (let i = 0; i < months.length; i++) {
    const ym = months[i];
    const through = monthEnd(ym, cap);
    const wa = { name: 'Washington', code: 'WA', stateRow: byCode.WA, ...score(accumulate(waOrders, through).sales, accumulate(waOrders, through).transactions, byCode.WA) };
    const ohAcc = accumulate(ohOrders, through);
    const oh = { name: 'Ohio', code: 'OH', stateRow: byCode.OH, ...score(ohAcc.sales, ohAcc.transactions, byCode.OH) };
    const step = { ms: i === 0 ? 0 : 850, through, wa, oh, last: i === months.length - 1 };
    step.label = replayLabel(step, steps[i - 1]);
    steps.push(step);
  }
  return steps;
}

function idleReplayChart() {
  const wa = byCode.WA, oh = byCode.OH;
  const rows = [
    { name: 'Washington', code: 'WA', stateRow: wa, sales: 0, transactions: 0, exposure: 0, driver: 'sales', band: 'under' },
    { name: 'Ohio', code: 'OH', stateRow: oh, sales: 0, transactions: 0, exposure: 0, driver: 'transactions', band: 'under' },
  ];
  // Show 0 of the line, with the test in the meta via a custom paint: reuse barItems by temporarily faking thresholds display
  const items = rows.map((r, i) => {
    const unit = compactLine(r.stateRow, r.driver);
    const what = r.code === 'OH' ? `0 of ${oh.transaction_threshold} orders` : `${usd(0)} of ${usd(wa.sales_threshold)}`;
    const lineLabel = i === 0 ? `<span class="bar-line-label" style="left:${LINE_AT}%">100%</span>` : '';
    return `<li class="bar-row under"><span class="visually-hidden">${r.name}: Under. No orders yet, 0% of ${unit}.</span>
      <span class="bar-name" aria-hidden="true">${r.name}</span>
      <span class="bar-status" aria-hidden="true">Under</span>
      <span class="bar-track" aria-hidden="true"><span class="bar-fill" style="width:0%"></span><span class="bar-line" style="left:${LINE_AT}%"></span>${lineLabel}</span>
      <span class="bar-amt" aria-hidden="true"><span class="bar-pct"><span class="bar-pct-num">0%</span> <span class="bar-unit">of ${unit}</span></span>
      <span class="bar-meta">${what}</span></span></li>`;
  });
  $('#rp-bars').classList.add('static');
  $('#rp-bars').innerHTML = items.join('');
  $('#rp-month').textContent = 'Press Play to add up 2026, month by month.';
}

function drawReplayStep(step, instant) {
  $('#rp-month').textContent = step.label;
  paintBars($('#rp-bars'), [step.wa, step.oh], { animate: !instant, staticFill: !!instant });
}

function setupReplay() {
  const root = $('#replay');
  const canReplay = isDemo && demoKind === 'shopify' && window.DemoKit;
  root.hidden = !canReplay;
  if (replayPlayer) { replayPlayer.reset(); replayPlayer = null; }
  if (!canReplay) return;
  const steps = parsed?.orders?.length
    ? buildReplaySteps()
    : (demoSnap.replaySteps || []).map(s => ({
      ...s,
      wa: { name: 'Washington', code: 'WA', stateRow: byCode.WA, ...s.wa },
      oh: { name: 'Ohio', code: 'OH', stateRow: byCode.OH, ...s.oh },
    }));
  if (!steps.length) { root.hidden = true; return; }
  idleReplayChart();
  const live = $('#rp-live');
  replayPlayer = window.DemoKit.player({
    steps,
    live,
    resetLabel: '',
    render(i, step, { instant }) { drawReplayStep(step, instant); },
    reset() { idleReplayChart(); },
  });
  window.DemoKit.bind(replayPlayer, {
    root,
    play: $('#rp-play'),
    reset: $('#rp-reset'),
    step: $('#rp-step'),
    playLabel: 'Play',
    pauseLabel: 'Pause',
    againLabel: 'Play again',
  });
  root.setAttribute('data-dk-state', 'idle');
}

function publicBase() {
  if (/^https?:$/.test(location.protocol)) {
    const path = location.pathname.endsWith('/') ? location.pathname : location.pathname.replace(/[^/]+$/, '');
    return `${location.origin}${path}`;
  }
  return PUBLIC_PAGE;
}

function rowsFromSummary(sum) {
  return (sum.rows || []).map(r => ({
    ...r,
    hideAmounts: !sum.includeDollars,
    noRegister: true,
    driver: 'sales',
    sales: r.sales ?? 0,
    transactions: r.transactions ?? 0,
    window: r.windowEnd ? { end: r.windowEnd, label: r.windowLabel || '', start: r.windowStart } : r.window,
    windowLabel: r.windowLabel || '',
  }));
}

function paintShare(out) {
  const card = $('#summary');
  if (!card) return;
  if (!isShared) lastSummary = buildSummary(out, { table, includeDollars, demo: isDemo });
  const sum = lastSummary;
  if (!sum) { card.hidden = true; return; }
  card.hidden = false;
  document.body.classList.toggle('shared', isShared);
  document.body.classList.toggle('no-amounts', isShared && !sum.includeDollars);
  const note = $('#shared-note');
  if (note) {
    note.hidden = !isShared;
    if (isShared) {
      note.textContent = sum.includeDollars
        ? 'A shared summary. This link includes dollar and order counts the sender chose to add — no invoice rows, names or emails.'
        : 'A shared summary. This link holds state codes, percentages and status only — no dollar amounts, invoice rows, names or emails.';
    }
  }
  // The card leads with the same quotable headline as the page; the past-year line is a smaller second line.
  const headEl = $('#summary-head');
  const subEl = $('#summary-sub');
  if (headEl) {
    const line = sum.headline || '';
    if (line) { headEl.hidden = false; headEl.textContent = line; }
    else { headEl.hidden = true; headEl.textContent = ''; }
  }
  if (subEl) { subEl.textContent = ''; subEl.hidden = true; }
  const jump = $('#share-jump');
  if (jump) jump.hidden = false;
  const pastLine = sum.pastLine || '';
  const past = $('#summary-past');
  if (past) {
    if (pastLine) { past.hidden = false; past.textContent = pastLine; }
    else { past.hidden = true; past.textContent = ''; }
  }
  const rp = $('#result-past');
  if (rp) {
    if (pastLine) { rp.hidden = false; rp.textContent = pastLine; }
    else { rp.hidden = true; rp.textContent = ''; }
  }
  const opt = $('#include-dollars');
  if (opt) opt.checked = !!sum.includeDollars;
  const priv = $('#summary-privacy');
  if (priv) {
    priv.textContent = isShared
      ? (sum.includeDollars
        ? 'This link includes the dollar and order counts the sender chose to add. Invoice rows, names and emails are never included.'
        : 'This link holds state codes, percentages and status only. Invoice rows, names and emails are never included.')
      : 'The link holds state codes, percentages and status only. Dollar amounts stay off unless you tick the box. Invoice rows, names and emails are never included.';
  }
  const href = shareUrl(encodeShare(sum), publicBase());
  window.__share = href;
  const off = $('#looks-off');
  if (off) off.href = issueUrl(sum, href);
  const btn = $('#share');
  if (btn) { btn.classList.remove('done'); btn.textContent = 'Copy summary link'; }
}

function renderShared(sum) {
  isShared = true;
  isDemo = !!sum.demo;
  demoKind = isDemo ? 'shopify' : null;
  lastOut = null;
  lastSummary = sum;
  parsed = null;
  files = [];
  renderFiles();
  $('#headline').textContent = sum.headline;
  $('#subhead').textContent = sum.subhead || '';
  const flag = $('#demo-flag');
  if (flag) flag.hidden = !sum.demo;
  const kicker = $('#file-kicker');
  if (kicker) { kicker.hidden = true; kicker.textContent = ''; }
  $('#eyebrow').textContent = sum.demo
    ? 'Shared demo summary · made-up orders · free, in your browser'
    : 'A shared summary · free, in your browser';
  $('#source-line').textContent = `As of ${prettyDate(sum.asOf)}, ${sum.marketplaceMode === 'include_all' ? 'counting marketplace sales everywhere (conservative)' : "applying each state's published rule on whether marketplace sales count toward the seller's own threshold"}. Thresholds are taken from each state's published page.`;
    $('#chart-cap').textContent = (sum.includeDollars
    ? "The black mark is each state's line. Percentages only, with the dollar and order counts the sender included."
    : "The black mark is each state's line. Percentages only — this link does not include dollar amounts.");
  const more = $('#more');
  if (more) more.hidden = true;
  paintBars($('#bars'), rowsFromSummary(sum), { staticFill: true });
  paintShare();
  setupReplay();
  $('#headline').focus();
}

async function copyShareLink() {
  if (!lastSummary) return;
  const href = shareUrl(encodeShare(lastSummary), publicBase());
  window.__share = href;
  if (!isShared) history.replaceState(null, '', `${location.pathname}${location.search}#s=${encodeShare(lastSummary)}`);
  let ok = false;
  try { await navigator.clipboard.writeText(href); ok = true; }
  catch {
    const t = document.createElement('textarea');
    t.value = href; document.body.appendChild(t); t.select();
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    t.remove();
  }
  const btn = $('#share');
  if (btn) { btn.textContent = ok ? 'Link copied' : 'Copy failed — use the address bar'; btn.classList.toggle('done', ok); }
  status(ok ? 'Summary link copied. It holds state codes, percentages and status only' + (lastSummary.includeDollars ? ', plus the dollar and order counts you included.' : '.') : 'Copy failed. You can copy the address bar instead.');
}

const shareBtn = $('#share');
if (shareBtn) shareBtn.addEventListener('click', () => { copyShareLink(); });
const printBtn = $('#print');
if (printBtn) printBtn.addEventListener('click', () => { window.print(); status('Print dialog opened. Choose Save as PDF if you want a file.'); });
const inc = $('#include-dollars');
if (inc) inc.addEventListener('change', () => {
  includeDollars = !!inc.checked;
  if (isShared || !lastOut) return;
  paintShare(lastOut);
  const btn = $('#share');
  if (btn) { btn.classList.remove('done'); btn.textContent = 'Copy summary link'; }
});

// Auto-load a shared summary, or the Shopify demo shop on first visit (or ?sample=etsy / shopify).
const qs = new URLSearchParams(location.search);
if (qs.get('asof')) $('#asof').value = qs.get('asof');
else if (!$('#asof').value) $('#asof').value = todayLocal();
if (qs.get('open')) document.querySelectorAll('details.block').forEach(d => (d.open = true));
const shareMatch = /^#s=(.+)$/.exec(location.hash);
if (shareMatch) {
  const sum = decodeShare(decodeURIComponent(shareMatch[1]), table);
  if (sum) renderShared(sum);
  else {
    history.replaceState(null, '', location.pathname + location.search);
    const sample = qs.get('sample') || 'shopify';
    const btn = document.querySelector(`[data-sample*="${sample}"]`);
    const note = 'That shared link is damaged or from a newer version. Showing the demo shop instead.';
    const isEtsy = btn && /etsy/i.test(btn.dataset.sample);
    const go = !btn ? Promise.resolve()
      : isEtsy ? loadSample(btn.dataset.sample, btn.textContent, { focus: false, demo: 'etsy' })
      : Promise.resolve(applyDemoSnapshot({ focus: false }));
    go.then(() => status(note, true));
  }
} else {
  const sample = qs.get('sample') || 'shopify';
  if (sample === 'etsy') {
    const btn = document.querySelector('[data-sample*="etsy"]');
    if (btn) loadSample(btn.dataset.sample, btn.textContent, { focus: false, demo: 'etsy' });
  } else {
    applyDemoSnapshot({ focus: false });
  }
}
