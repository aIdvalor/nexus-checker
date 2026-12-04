// Turns a Shopify or Etsy order export into normalised orders.
import { parseCsv } from './csv.js';
import { normalizeState, isUS } from './states.js';

export const FORMATS = {
  shopify: { label: 'Shopify orders export', required: ['Name', 'Financial Status', 'Created at', 'Total', 'Taxes', 'Shipping Province', 'Shipping Country'],
    optional: ['Refunded Amount', 'Cancelled at', 'Source', 'Source Name', 'Channel', 'Sales Channel', 'Billing Province', 'Billing Country', 'Shipping Province Name'] },
  etsy: { label: 'Etsy sold orders export', required: ['Sale Date', 'Order ID', 'Ship State', 'Ship Country', 'Order Total', 'Sales Tax'],
    optional: ['Status', 'Adjusted Order Total'] },
};
// Shopify sales channels that are marketplace facilitators collecting tax themselves.
const MARKETPLACE_SOURCES = /amazon|ebay|walmart|etsy|tiktok/i;
const SOURCE_COLUMNS = ['Source', 'Source Name', 'Channel', 'Sales Channel'];
function sourceColumn(headers) {
  return SOURCE_COLUMNS.find(h => headers.includes(h)) ?? null;
}

const money = s => {
  if (s == null || String(s).trim() === '') return 0;
  const neg = /^\(.*\)$/.test(s.trim());
  const n = Number(String(s).replace(/[^0-9.\-]/g, ''));
  return Number.isFinite(n) ? (neg ? -Math.abs(n) : n) : 0;
};
const cents = n => Math.round(n * 100) / 100;

/** "2026-03-05 14:22:11 -0800" | "2026-03-05" | "03/05/26" | "03/05/2026" → "YYYY-MM-DD" */
export function parseDate(s) {
  if (!s) return null;
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/);
  if (m) {
    const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    return `${y}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  }
  return null;
}

export function detectFormat(headers) {
  const has = h => headers.includes(h);
  for (const [id, f] of Object.entries(FORMATS)) if (f.required.every(has)) return id;
  return null;
}

/**
 * @typedef {{id:string,date:string,state:string|null,stateKind:string,rawState:string,us:boolean,
 *   gross:number,refunded:number,net:number,marketplace:boolean,marketplaceUnknown:boolean,excluded:string|null}} Order
 * @returns {{format:string, orders:Order[], warnings:string[]}}
 */
export function parseOrders(text) {
  const table = parseCsv(text);
  const headers = table[0] ? table[0].map(h => h.trim()) : [];
  const format = detectFormat(headers);
  if (!format) {
    const lists = Object.values(FORMATS).map(f => `${f.label}: ${f.required.join(', ')}`).join(' | ');
    throw new Error(`Unrecognised CSV. Expected the columns of one of these exports — ${lists}`);
  }
  const rows = table.slice(1).map(r => Object.fromEntries(headers.map((k, j) => [k, (r[j] ?? '').trim()])));
  const orders = format === 'shopify' ? fromShopify(rows, headers) : fromEtsy(rows);
  const warnings = [];
  const bad = orders.filter(o => !o.date).length;
  if (bad) warnings.push(`${bad} order(s) had an unreadable date and were skipped.`);
  return { format, orders: orders.filter(o => o.date), warnings };
}

// Refunds in both exports include the tax refunded; scale to the pre-tax share.
function netOf(gross, total, refunded) {
  if (refunded <= 0) return gross;
  const share = total > 0 ? gross / total : 1;
  return Math.max(0, cents(gross - refunded * share));
}

function fromShopify(rows, headers) {
  // One row per line item; order-level fields are on the first row of each order.
  // A Shopify orders export is the merchant's own store. With no source/channel
  // column, treat every order as a direct (non-marketplace) sale.
  const sourceKey = sourceColumn(headers);
  const byName = new Map();
  for (const r of rows) {
    const o = byName.get(r['Name']) ?? {};
    for (const [k, v] of Object.entries(r)) if (o[k] == null || o[k] === '') o[k] = v;
    byName.set(r['Name'], o);
  }
  return [...byName.values()].map(r => {
    // Nexus follows where the goods ship to. Billing address is never used for the state.
    const rawState = r['Shipping Province'] || r['Shipping Province Name'] || '';
    const country = r['Shipping Country'] || r['Billing Country'] || '';
    const st = normalizeState(rawState);
    const total = money(r['Total']);
    const gross = cents(total - money(r['Taxes']));
    const fin = (r['Financial Status'] || '').toLowerCase();
    const hasAmount = r['Refunded Amount'] != null && r['Refunded Amount'] !== '';
    // A "refunded" order with no amount column is treated as fully refunded; a
    // "partially_refunded" one with no amount keeps its gross and is flagged.
    let refunded = Math.abs(money(r['Refunded Amount']));
    if (!hasAmount && fin === 'refunded') refunded = total;
    const refundUnknown = !hasAmount && fin === 'partially_refunded';
    let excluded = null;
    if (fin === 'voided') excluded = 'voided';
    else if (r['Cancelled at'] && fin === 'refunded') excluded = 'cancelled';
    const source = sourceKey ? (r[sourceKey] || '').trim() : '';
    // Ambiguous only when a source/channel column exists but this row is blank.
    const marketplaceUnknown = !!(sourceKey && !source);
    return { id: r['Name'], date: parseDate(r['Created at']), state: st.code, stateKind: st.kind, rawState,
      us: isUS(country), gross, refunded, net: netOf(gross, total, refunded), refundUnknown,
      fullyRefunded: refunded > 0 && refunded >= total,
      marketplace: !marketplaceUnknown && !!source && MARKETPLACE_SOURCES.test(source), marketplaceUnknown, excluded };
  });
}

function fromEtsy(rows) {
  return rows.map(r => {
    const rawState = r['Ship State'] || '';
    const st = normalizeState(rawState);
    const total = money(r['Order Total']);
    const gross = cents(total - money(r['Sales Tax']));
    const adj = r['Adjusted Order Total'];
    const status = (r['Status'] || '').toLowerCase();
    let refunded = adj != null && adj !== '' ? Math.max(0, cents(total - money(adj))) : 0;
    if ((adj == null || adj === '') && /refund/.test(status) && !/partial/.test(status)) refunded = total;
    return { id: r['Order ID'], date: parseDate(r['Sale Date']), state: st.code, stateKind: st.kind, rawState,
      us: isUS(r['Ship Country']), gross, refunded, net: netOf(gross, total, refunded), refundUnknown: (adj == null || adj === '') && /partial/.test(status) && /refund/.test(status),
      fullyRefunded: refunded > 0 && refunded >= total,
      marketplace: true, // Etsy is a marketplace facilitator in every US state with a sales tax.
      marketplaceUnknown: false,
      excluded: /cancel/.test(status) ? 'cancelled' : null };
  });
}
