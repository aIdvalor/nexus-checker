// Pure shareable exposure summary. The hash holds state codes, percentages and
// status only. Dollar and order counts enter the string only when the visitor
// opts in. Invoice rows, names and emails never do.
import { windowPhrase } from './periods.js';

export const SHARE_VERSION = 1;
export const DISCLAIMER = 'Not tax or legal advice';
export const ISSUE_NEW = 'https://github.com/aIdvalor/nexus-checker/issues/new';
// Intended public page after Vlad says yes. Copied links use the current origin when the page is local.
export const PUBLIC_PAGE = 'https://aidvalor.github.io/nexus-checker/';

const BANDS = new Set(['over', 'near', 'under']);
const MODES = new Set(['state_rules', 'include_all']);
const CODE = /^[A-Z]{2}$/;
const YEAR = /^(19|20)\d{2}$/;
const YM = /^\d{4}-\d{2}$/;
const ISO = /^\d{4}-\d{2}-\d{2}$/;

const list = names => names.length <= 2 ? names.join(' and ') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
const pct = n => Math.round(Number(n) * 100);
const b64 = {
  enc: s => {
    const bytes = new TextEncoder().encode(s);
    let bin = '';
    for (const n of bytes) bin += String.fromCharCode(n);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  },
  dec: c => {
    const b = String(c || '').replace(/-/g, '+').replace(/_/g, '/');
    const pad = b.length % 4 === 0 ? '' : '='.repeat(4 - (b.length % 4));
    const bin = atob(b + pad);
    const bytes = Uint8Array.from(bin, ch => ch.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  },
};

export function nameOf(table, code) {
  return table?.states?.find(s => s.code === code)?.name || code;
}

/** States that belong on the one-headline card: over, near, on pace, or a past-year flag. */
export function selectRows(results = []) {
  const picked = results.filter(r => r && (r.band === 'over' || r.band === 'near' || r.pace || (r.pastYears && r.pastYears.length)));
  if (picked.length) return picked;
  const closest = results.find(r => r && r.exposure > 0 && !r.cantTell);
  return closest ? [closest] : [];
}

function cleanYears(v) {
  if (!Array.isArray(v)) return [];
  return [...new Set(v.map(Number).filter(y => YEAR.test(String(y))))].sort();
}

function cleanPace(p) {
  if (!p || typeof p !== 'object') return null;
  const months = Math.round(Number(p.months));
  if (!Number.isFinite(months) || months < 1 || months > 12) return null;
  const label = String(p.label || '').trim();
  if (!/^[A-Z][a-z]{2} 20\d{2}$/.test(label)) return null;
  return { months, label, basis: 'last 3 months' };
}

function cleanWindowLabel(s) {
  if (s && typeof s === 'object') s = windowPhrase(s);
  const t = String(s || '').trim();
  if (!t || t.length > 40) return '';
  if (!/^(in 20\d{2}( so far)?|[A-Z][a-z]{2} \d{1,2}, 20\d{2}(–[A-Z][a-z]{2} \d{1,2}, 20\d{2})?|[A-Z][a-z]{2} 20\d{2}(–[A-Z][a-z]{2} 20\d{2})?)$/.test(t)) return '';
  return t;
}


function cleanRow(raw, { includeDollars, codes } = {}) {
  const code = String(raw?.code || raw?.c || '').toUpperCase();
  if (!CODE.test(code) || (codes && !codes.has(code))) return null;
  const band = BANDS.has(raw.band) ? raw.band : (BANDS.has(raw.b) ? raw.b : null);
  if (!band) return null;
  const exposurePct = Number.isFinite(Number(raw.exposurePct)) ? Math.round(Number(raw.exposurePct))
    : Number.isFinite(Number(raw.e)) ? Math.round(Number(raw.e))
    : Number.isFinite(Number(raw.exposure)) ? pct(raw.exposure) : null;
  if (exposurePct == null || exposurePct < 0 || exposurePct > 999) return null;
  const row = {
    code,
    band,
    exposurePct,
    exposure: exposurePct / 100,
    pastYears: cleanYears(raw.pastYears || raw.past || []),
    pace: band === 'over' ? null : cleanPace(raw.pace || (Array.isArray(raw.n) ? { months: raw.n[0], label: raw.n[1] } : null)),
    cantTell: !!(raw.cantTell || raw.u),
    windowLabel: cleanWindowLabel(raw.windowLabel || raw.w || raw.window),
  };
  const end = String(raw.windowEnd || raw.we || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(end)) row.windowEnd = end;
  if (includeDollars) {
    const sales = Number(raw.sales ?? raw.s);
    const transactions = Number(raw.transactions ?? raw.t);
    if (Number.isFinite(sales) && sales >= 0) row.sales = Math.round(sales * 100) / 100;
    if (Number.isFinite(transactions) && transactions >= 0) row.transactions = Math.round(transactions);
  }
  return row;
}

export function sanitizeShare(raw = {}, table) {
  const codes = table?.states ? new Set(table.states.map(s => s.code)) : null;
  const includeDollars = raw.includeDollars === true || raw.includeDollars === 1 || raw.$ === 1;
  const asOf = ISO.test(raw.asOf) ? raw.asOf : null;
  const marketplaceMode = MODES.has(raw.marketplaceMode) ? raw.marketplaceMode
    : (MODES.has(raw.mode) ? raw.mode : 'state_rules');
  const rows = (raw.rows || []).map(r => cleanRow(r, { includeDollars, codes })).filter(Boolean);
  return {
    v: SHARE_VERSION,
    asOf,
    marketplaceMode,
    includeDollars,
    demo: !!(raw.demo === true || raw.demo === 1),
    rows,
  };
}

export function toSharePayload(out, opts = {}) {
  const includeDollars = !!opts.includeDollars;
  const rows = selectRows(out?.results || []).map(r => {
    const row = {
      code: r.code,
      band: r.cantTell ? 'under' : r.band,
      exposure: r.exposure,
      exposurePct: pct(r.exposure),
      pastYears: r.pastYears || [],
      pace: r.band === 'over' ? null : r.pace,
      cantTell: !!r.cantTell,
      windowLabel: windowPhrase(r.window),
      windowEnd: r.window?.end || null,
    };
    if (r.cantTell) row.band = r.band === 'over' ? 'over' : (r.band === 'near' ? 'near' : 'under');
    if (includeDollars) {
      row.sales = r.sales;
      row.transactions = r.transactions;
    }
    return row;
  });
  return sanitizeShare({
    asOf: out?.summary?.asOf,
    marketplaceMode: out?.summary?.marketplaceMode || opts.marketplaceMode,
    includeDollars,
    demo: !!opts.demo,
    rows,
  }, opts.table);
}

export function headlineFrom(rows = []) {
  const over = rows.filter(r => !r.cantTell && r.band === 'over');
  const near = rows.filter(r => !r.cantTell && r.band === 'near');
  const unsure = rows.filter(r => r.cantTell);
  const names = over.map(r => r.name).filter(Boolean);
  const closeBit = r => {
    const w = r.windowLabel || windowPhrase(r.window) || '';
    return `${r.name} (${r.exposurePct}%${w ? ' ' + w : ''})`;
  };
  let head, sub;
  if (over.length) {
    head = `Over the line in ${over.length} state${over.length > 1 ? 's' : ''}: ${list(names)}.`;
    sub = [near.length ? `Close: ${closeBit(near[0])}.` : '',
      unsure.length ? `${list(unsure.map(r => r.name))} ${unsure.length > 1 ? 'are' : 'is'} shown counting every order and may include marketplace sales.` : '']
      .filter(Boolean).join(' ');
  } else if (near.length) {
    head = 'Not over the line in any state yet.';
    sub = `Close: ${closeBit(near[0])}.`;
    if (unsure.length) sub += ` ${list(unsure.map(r => r.name))} ${unsure.length > 1 ? 'are' : 'is'} shown counting every order and may include marketplace sales.`;
  } else if (unsure.length) {
    head = 'Not over the line in any state yet.';
    sub = `${list(unsure.map(r => r.name))} ${unsure.length > 1 ? 'are' : 'is'} shown counting every order and may include marketplace sales.`;
  } else {
    head = 'Not over the line in any state yet.';
    sub = '';
  }
  const paced = rows.filter(r => !r.cantTell && r.band !== 'over' && r.pace).sort((a, b) => a.pace.months - b.pace.months);
  if (paced.length) {
    const p = paced[0].pace;
    const when = `about ${p.months} month${p.months === 1 ? '' : 's'}`;
    sub = sub.includes(paced[0].name)
      ? sub.replace(/\.$/, `, ${when} away at this pace (estimate).`)
      : `${sub} Next: ${paced[0].name} in ${when} (estimate).`.trim();
  }
  return { headline: head, subhead: sub };
}

export function pastLine(rows = []) {
  const past = rows.filter(r => r.pastYears?.length);
  if (!past.length) return '';
  return past.map(r => {
    const years = list(r.pastYears.map(String));
    const verb = r.band === 'over' ? 'also crossed' : 'crossed';
    return `${r.name || r.code} ${verb} in ${years}`;
  }).join('. ') + '. Ask your accountant about back tax.';
}

export function withNames(payload, table) {
  const rows = (payload.rows || []).map(r => ({ ...r, name: nameOf(table, r.code) }));
  const { headline, subhead } = headlineFrom(rows);
  return { ...payload, rows, headline, subhead, pastLine: pastLine(rows), disclaimer: DISCLAIMER };
}

export function buildSummary(out, opts = {}) {
  const payload = toSharePayload(out, opts);
  return withNames(payload, opts.table);
}

/** Compact, versioned, URL-safe. Identifying fields and (by default) dollar amounts never enter the string. */
export function encodeShare(payload) {
  const p = sanitizeShare(payload);
  const rows = p.rows.map(r => {
    const a = [r.code, r.band, r.exposurePct, r.pace ? [r.pace.months, r.pace.label] : null, r.pastYears, r.cantTell ? 1 : 0];
    if (p.includeDollars) a.push(r.sales ?? null, r.transactions ?? null);
    if (r.windowLabel || r.windowEnd) a.push(r.windowLabel || null, r.windowEnd || null);
    return a;
  });
  const arr = [SHARE_VERSION, p.asOf, p.marketplaceMode, p.includeDollars ? 1 : 0, p.demo ? 1 : 0, rows];
  return b64.enc(JSON.stringify(arr));
}

export function decodeShare(code, table) {
  try {
    const a = JSON.parse(b64.dec(code));
    if (!Array.isArray(a) || a[0] !== SHARE_VERSION || a.length !== 6) return null;
    const includeDollars = a[3] === 1;
    const rows = (a[5] || []).map(r => {
      if (!Array.isArray(r) || r.length < 6) return null;
      const raw = { c: r[0], b: r[1], e: r[2], n: r[3], past: r[4], u: r[5] };
      if (includeDollars) { raw.s = r[6]; raw.t = r[7]; raw.w = r[8]; raw.we = r[9]; }
      else { raw.w = r[6]; raw.we = r[7]; }
      return raw;
    });
    const p = sanitizeShare({
      asOf: a[1], marketplaceMode: a[2], includeDollars, demo: a[4] === 1, rows,
    }, table);
    if (!p.asOf || !p.rows.length) return null;
    if (looksIdentifying(JSON.stringify(p))) return null;
    return table ? withNames(p, table) : p;
  } catch {
    return null;
  }
}

export function shareUrl(code, base) {
  const root = base || PUBLIC_PAGE;
  const slash = root.endsWith('/') ? root : root + '/';
  return `${slash}#s=${code}`;
}

/** Public GitHub issue form. Nothing is submitted from the page; the visitor opens the form themselves. */
export function issueUrl(summary, link) {
  const over = (summary.rows || []).filter(r => r.band === 'over').map(r => r.code).join(', ') || 'none';
  const title = `[looks off] ${over}`;
  const seen = `${summary.headline || ''}${summary.subhead ? ' ' + summary.subhead : ''}${summary.pastLine ? ' ' + summary.pastLine : ''}`.trim();
  const q = new URLSearchParams({
    template: 'looks-off.yml',
    title,
    report_link: link,
    what_you_saw: seen.slice(0, 200),
  });
  return `${ISSUE_NEW}?${q.toString()}`;
}

/** True if a string looks like it carries a name, email, invoice or order row. Used in tests. */
export function looksIdentifying(s) {
  const t = String(s || '');
  if (/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(t)) return true;
  if (/\b(mailto:|buyer\d+|demo item|invoice|order id|#\d{4,})\b/i.test(t)) return true;
  if (/\b[A-Z0-9._%+-]+@example\.com\b/i.test(t)) return true;
  return false;
}
