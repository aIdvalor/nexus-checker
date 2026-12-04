// Synthetic demo exports for the UI (no real sellers or buyers). Deterministic seed.
import { writeFileSync } from 'node:fs';
let seed = 20261114;
const rnd = () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
// Rough population shares, so the shape looks like a real national seller.
const W = { CA: 11.7, TX: 9.1, FL: 6.8, NY: 5.8, PA: 3.9, IL: 3.8, OH: 3.6, GA: 3.4, NC: 3.3, MI: 3.0, NJ: 2.8, VA: 2.6, WA: 2.3,
  AZ: 2.2, TN: 2.1, MA: 2.1, IN: 2.0, MD: 1.9, MO: 1.8, WI: 1.8, CO: 1.8, MN: 1.7, SC: 1.6, AL: 1.5, LA: 1.4, KY: 1.4, OR: 1.3,
  OK: 1.2, CT: 1.1, UT: 1.0, IA: 1.0, NV: 0.9, AR: 0.9, MS: 0.9, KS: 0.9, NM: 0.6, NE: 0.6, ID: 0.6, WV: 0.5, HI: 0.4, NH: 0.4,
  ME: 0.4, MT: 0.3, RI: 0.3, DE: 0.3, SD: 0.3, ND: 0.2, AK: 0.2, DC: 0.2, VT: 0.2, WY: 0.2 };
const codes = Object.keys(W), total = codes.reduce((s, c) => s + W[c], 0);
const pickState = () => { let r = rnd() * total; for (const c of codes) { r -= W[c]; if (r <= 0) return c; } return 'CA'; };
const pad = n => String(n).padStart(2, '0');
const dateBetween = (a, b) => { const t = a + rnd() * (b - a); const d = new Date(t); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; };
const T0 = Date.UTC(2025, 0, 1), T1 = Date.UTC(2026, 10, 14);
const esc = v => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));

// Shopify: about $1.35M over 22.5 months, ~$115 average order, 10% via an Amazon channel, plus one bulk B2B buyer in WA.
{
  const cols = ['Name', 'Email', 'Financial Status', 'Created at', 'Currency', 'Subtotal', 'Shipping', 'Taxes', 'Total', 'Lineitem quantity', 'Lineitem name', 'Shipping Province', 'Shipping Country', 'Cancelled at', 'Refunded Amount', 'Source'];
  const rows = [cols.join(',')]; let n = 1000;
  const add = (date, st, sub, source = 'web') => {
    const ship = 8, tax = Math.round(sub * 0.07 * 100) / 100, tot = sub + ship + tax;
    const refund = rnd() < 0.03 ? (rnd() < 0.5 ? tot : Math.round(tot * 50) / 100) : 0;
    const fin = refund === 0 ? 'paid' : refund === tot ? 'refunded' : 'partially_refunded';
    rows.push([`#${++n}`, `buyer${n}@example.com`, fin, `${date} 12:00:00 -0800`, 'USD', sub.toFixed(2), ship.toFixed(2), tax.toFixed(2), tot.toFixed(2), 1, 'Demo item', st, 'US', '', refund ? refund.toFixed(2) : '', source].map(esc).join(','));
  };
  for (let i = 0; i < 11500; i++) add(dateBetween(T0, T1), pickState(), Math.round((40 + rnd() * 140) * 100) / 100, rnd() < 0.1 ? 'amazon' : 'web');
  for (const d of ['2026-02-03', '2026-04-14', '2026-06-09', '2026-08-18']) add(d, 'WA', 26000);
  // Targeted first-screen features: a 2024 California crossing (past-year flag)
  // and a late-2026 Texas ramp (under the $500k line now, on pace to cross).
  // No further rnd() calls, so the Etsy file and the rows above stay identical.
  const wholesale = (date, st, sub) => {
    const ship = 8, tax = Math.round(sub * 0.07 * 100) / 100, tot = sub + ship + tax;
    rows.push([`#${++n}`, `buyer${n}@example.com`, 'paid', `${date} 12:00:00 -0800`, 'USD', sub.toFixed(2), ship.toFixed(2), tax.toFixed(2), tot.toFixed(2), 1, 'Demo item', st, 'US', '', '', 'web'].map(esc).join(','));
  };
  // Calendar year 2024 in California: just over the $500,000 (more-than) line.
  // 2025 and 2026 stay under, so California is not currently over.
  for (const [d, sub] of [
    ['2024-02-14', 65000], ['2024-03-21', 58000], ['2024-05-08', 72000], ['2024-06-18', 61000],
    ['2024-08-06', 67000], ['2024-09-24', 59000], ['2024-10-16', 70000], ['2024-12-11', 63000],
  ]) wholesale(d, 'CA', sub);
  // 2026 California invoices, all before the last-3-month pace window, so California
  // shows as near (visible on the first screen) without also getting a projection.
  for (const d of [
    '2026-01-20', '2026-02-11', '2026-02-27', '2026-03-18', '2026-04-09', '2026-04-28',
    '2026-05-15', '2026-06-04', '2026-06-25', '2026-07-10', '2026-07-23', '2026-08-06',
  ]) wholesale(d, 'CA', 26000);
  // Texas: 12 invoices inside the prior-12-full-calendar-months window (ends 31 Oct 2026)
  // plus 3 in early November that lift the last-3-month run-rate only. Last date stays
  // 2026-11-13 so the demo as-of date, Washington 119% and Ohio 106% do not move.
  for (const d of [
    '2025-12-04', '2026-01-16', '2026-02-20', '2026-03-12', '2026-04-22',
    '2026-05-19', '2026-06-17', '2026-07-08', '2026-07-29',
    '2026-09-03', '2026-09-25', '2026-10-14',
    '2026-11-03', '2026-11-07', '2026-11-12',
  ]) wholesale(d, 'TX', 26000);
  writeFileSync('samples/demo-shopify-orders.csv', rows.join('\n') + '\n');
  console.log('shopify rows', rows.length - 1);
}
// Etsy: smaller handmade shop, all marketplace-facilitated.
{
  const cols = ['Sale Date', 'Order ID', 'Full Name', 'Number of Items', 'Ship State', 'Ship Country', 'Currency', 'Order Value', 'Shipping', 'Sales Tax', 'Order Total', 'Status', 'Adjusted Order Total'];
  const rows = [cols.join(',')]; let id = 3100000000;
  for (let i = 0; i < 5200; i++) {
    const [y, m, d] = dateBetween(T0, T1).split('-'); const v = Math.round((25 + rnd() * 70) * 100) / 100, tax = Math.round(v * 0.07 * 100) / 100, tot = v + 5 + tax;
    const cancelled = rnd() < 0.01;
    rows.push([`${m}/${d}/${y.slice(2)}`, ++id, 'Demo Buyer', 1, pickState(), 'United States', 'USD', v.toFixed(2), '5.00', tax.toFixed(2), tot.toFixed(2), cancelled ? 'Canceled' : 'Completed', ''].map(esc).join(','));
  }
  writeFileSync('samples/demo-etsy-orders.csv', rows.join('\n') + '\n');
  console.log('etsy rows', rows.length - 1);
}
