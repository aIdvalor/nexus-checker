// Writes the eval fixtures in tests/fixtures. Every buyer is synthetic; amounts are chosen so the
// expected results in tests/cases.json can be checked by hand.
import { writeFileSync, mkdirSync } from 'node:fs';
const DIR = new URL('../tests/fixtures/', import.meta.url);
mkdirSync(DIR, { recursive: true });

const SHOPIFY_COLS = ['Name', 'Email', 'Financial Status', 'Paid at', 'Fulfillment Status', 'Currency', 'Subtotal', 'Shipping',
  'Taxes', 'Total', 'Discount Code', 'Discount Amount', 'Created at', 'Lineitem quantity', 'Lineitem name', 'Lineitem price',
  'Billing Province', 'Billing Country', 'Shipping Province', 'Shipping Country', 'Cancelled at', 'Refunded Amount', 'Source', 'Shipping Province Name'];
const ETSY_COLS = ['Sale Date', 'Order ID', 'Buyer User ID', 'Full Name', 'Number of Items', 'Payment Method', 'Date Shipped', 'Ship City',
  'Ship State', 'Ship Zipcode', 'Ship Country', 'Currency', 'Order Value', 'Discount Amount', 'Shipping', 'Sales Tax', 'Order Total',
  'Status', 'Adjusted Order Total', 'Order Type'];
const esc = v => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
const csv = (cols, rows) => [cols.join(','), ...rows.map(r => cols.map(c => esc(r[c] ?? '')).join(','))].join('\n') + '\n';

let n = 1000;
function shop({ date, state, total, taxes = 0, refunded = '', status = 'paid', source = 'web', country = 'US', cancelled = '', lines = 1, billingOnly = false, refundedRaw = null, item = 'Sample item A', createdAt = null }) {
  const name = `#${++n}`;
  const first = { Name: name, Email: `buyer${n}@example.com`, 'Financial Status': status, 'Paid at': `${date} 10:00:00 -0800`,
    'Fulfillment Status': 'fulfilled', Currency: 'USD', Subtotal: (total - taxes).toFixed(2), Shipping: '0.00', Taxes: taxes.toFixed(2),
    Total: total.toFixed(2), 'Created at': createdAt ?? `${date} 09:30:00 -0800`, 'Lineitem quantity': 1, 'Lineitem name': item,
    'Lineitem price': (total - taxes).toFixed(2), 'Billing Province': state, 'Billing Country': country,
    'Shipping Province': billingOnly ? '' : state, 'Shipping Country': billingOnly ? '' : country,
    'Cancelled at': cancelled, 'Refunded Amount': refundedRaw != null ? refundedRaw : (refunded === '' ? '' : refunded.toFixed(2)), Source: source };
  const rows = [first];
  for (let i = 1; i < lines; i++) rows.push({ Name: name, Email: first.Email, 'Created at': first['Created at'], 'Lineitem quantity': 1, 'Lineitem name': `Sample item ${String.fromCharCode(65 + i)}`, 'Lineitem price': '0.00' });
  return rows;
}
let e = 3000000000;
function etsy({ date, state, total, tax = 0, status = 'Completed', adjusted = '', country = 'United States' }) {
  const [y, m, d] = date.split('-');
  return [{ 'Sale Date': `${m}/${d}/${y.slice(2)}`, 'Order ID': ++e, 'Buyer User ID': `buyer_${e % 10000}`, 'Full Name': 'Sample Buyer',
    'Number of Items': 1, 'Payment Method': 'Etsy Payments', 'Ship City': 'Sampletown', 'Ship State': state, 'Ship Zipcode': '00000',
    'Ship Country': country, Currency: 'USD', 'Order Value': (total - tax).toFixed(2), 'Discount Amount': '0', Shipping: '0', 'Sales Tax': tax.toFixed(2),
    'Order Total': total.toFixed(2), Status: status, 'Adjusted Order Total': adjusted === '' ? '' : adjusted.toFixed(2), 'Order Type': 'online' }];
}
const times = (k, f) => Array.from({ length: k }, (_, i) => f(i)).flat();
const write = (file, cols, rows) => writeFileSync(new URL(file, DIR), csv(cols, rows));

write('01-shopify-basic.csv', SHOPIFY_COLS, [
  ...times(3, () => shop({ date: '2026-04-02', state: 'CA', total: 110, taxes: 10 })),
  ...shop({ date: '2026-04-03', state: 'WA', total: 1080, taxes: 80 })]);
write('02-shopify-multiline.csv', SHOPIFY_COLS, [
  ...shop({ date: '2026-06-01', state: 'TX', total: 330, taxes: 30, lines: 3 }),
  ...shop({ date: '2026-06-01', state: 'TX', total: 50 })]);
write('03-or-transactions.csv', SHOPIFY_COLS, [
  ...times(200, () => shop({ date: '2026-02-10', state: 'GA', total: 10 })),
  ...times(199, () => shop({ date: '2026-02-10', state: 'VA', total: 10 }))]);
write('04-and-rules.csv', SHOPIFY_COLS, [
  ...times(150, () => shop({ date: '2026-01-15', state: 'CT', total: 1000 })),
  ...times(101, () => shop({ date: '2026-04-10', state: 'NY', total: 5000 }))]);
write('05-ny-boundary.csv', SHOPIFY_COLS, [
  ...times(100, () => shop({ date: '2026-04-10', state: 'NY', total: 6000 })),
  ...shop({ date: '2026-09-15', state: 'NY', total: 6000 })]);
write('06-etsy-basic.csv', ETSY_COLS, [
  ...times(5, () => etsy({ date: '2026-06-01', state: 'TX', total: 108.25, tax: 8.25 })),
  ...etsy({ date: '2026-06-02', state: 'TX', total: 108.25, tax: 8.25, status: 'Canceled' })]);
write('07-etsy-marketplace.csv', ETSY_COLS, [
  ...times(2, () => etsy({ date: '2025-05-01', state: 'FL', total: 60000 })),
  ...etsy({ date: '2026-05-01', state: 'CA', total: 1000 })]);
write('08-shopify-refunds.csv', SHOPIFY_COLS, [
  ...shop({ date: '2026-03-01', state: 'CA', total: 110, taxes: 10, refunded: 55, status: 'partially_refunded' }),
  ...shop({ date: '2026-03-02', state: 'CA', total: 220, taxes: 20, refunded: 220, status: 'refunded' }),
  ...shop({ date: '2026-03-03', state: 'CA', total: 1000, status: 'voided' }),
  ...shop({ date: '2026-03-04', state: 'CA', total: 500, refunded: 500, status: 'refunded', cancelled: '2026-03-04 12:00:00 -0800' })]);
write('09-state-variants.csv', ETSY_COLS, [
  ...['New York', 'ny', ' NY ', 'District of Columbia', 'D.C.', 'Washington DC', 'texas', 'Narnia', 'PR']
    .flatMap(s => etsy({ date: '2026-07-01', state: s, total: 100 })),
  ...etsy({ date: '2026-07-01', state: 'ON', total: 100, country: 'Canada' })]);
write('10-calendar-windows.csv', SHOPIFY_COLS, [
  ...times(2, () => shop({ date: '2025-03-01', state: 'AZ', total: 60000 })),
  ...shop({ date: '2024-06-01', state: 'AZ', total: 90000 }),
  ...times(2, () => shop({ date: '2026-03-01', state: 'MI', total: 80000 })),
  ...shop({ date: '2024-06-01', state: 'FL', total: 150000 })]);
write('11-trailing-12.csv', SHOPIFY_COLS, [
  ...shop({ date: '2025-11-14', state: 'TN', total: 60000 }),
  ...shop({ date: '2025-11-15', state: 'TN', total: 60000 })]);
write('12-ct-window.csv', SHOPIFY_COLS, times(210, () => shop({ date: '2025-09-30', state: 'CT', total: 500 })));
write('13-quarters.csv', SHOPIFY_COLS, [
  ...times(150, () => shop({ date: '2026-10-05', state: 'MN', total: 1000 })),
  ...times(50, () => shop({ date: '2026-09-30', state: 'MN', total: 1000 })),
  ...shop({ date: '2025-10-01', state: 'MO', total: 100001 })]);
write('14-no-sales-tax.csv', SHOPIFY_COLS, [
  ...times(10, () => shop({ date: '2026-05-01', state: 'OR', total: 1000 })),
  ...shop({ date: '2026-05-01', state: 'DE', total: 500 }),
  ...shop({ date: '2026-05-01', state: 'AK', total: 200 }),
  ...shop({ date: '2026-05-01', state: 'CA', total: 100 })]);
write('15-equality.csv', SHOPIFY_COLS, [
  ...shop({ date: '2026-05-01', state: 'IL', total: 100000 }),
  ...shop({ date: '2026-05-01', state: 'CA', total: 500000 }),
  ...shop({ date: '2026-05-01', state: 'TX', total: 500000 })]);
write('16-shopify-marketplace-source.csv', SHOPIFY_COLS, [
  ...times(2, () => shop({ date: '2026-02-01', state: 'AZ', total: 60000, source: 'amazon' })),
  ...shop({ date: '2026-02-01', state: 'AZ', total: 30000, source: 'web' })]);
write('17-etsy-adjusted.csv', ETSY_COLS, etsy({ date: '2026-08-01', state: 'CA', total: 216.5, tax: 16.5, adjusted: 108.25 }));
writeFileSync(new URL('18-unrecognised.csv', DIR), 'date,amount,where\n2026-01-01,10,CA\n');
write('19-default-asof.csv', SHOPIFY_COLS, [
  ...shop({ date: '2026-03-01', state: 'GA', total: 100 }),
  ...shop({ date: '2026-03-10', state: 'GA', total: 100 })]);
write('20-resolved-rules.csv', SHOPIFY_COLS, [
  ...shop({ date: '2026-05-01', state: 'CO', total: 100000 }),
  ...shop({ date: '2026-05-01', state: 'LA', total: 100000 }),
  ...shop({ date: '2026-05-01', state: 'TN', total: 100000 }),
  ...shop({ date: '2025-10-01', state: 'PA', total: 120000 })]);
write('21-empty-shopify.csv', SHOPIFY_COLS, []);
writeFileSync(new URL('22-empty-file.csv', DIR), '\n');
write('23-near-band.csv', SHOPIFY_COLS, [
  ...shop({ date: '2026-05-01', state: 'CA', total: 350000 }),
  ...shop({ date: '2026-05-01', state: 'WA', total: 69900 })]);
write('24-la-pa-marketplace.csv', SHOPIFY_COLS, [
  ...times(2, () => shop({ date: '2026-03-01', state: 'LA', total: 60000, source: 'amazon' })),
  ...shop({ date: '2026-03-01', state: 'LA', total: 30000, source: 'web' }),
  ...shop({ date: '2025-06-01', state: 'PA', total: 80000, source: 'amazon' }),
  ...shop({ date: '2025-06-01', state: 'PA', total: 25000, source: 'web' })]);
write('25-txn-only.csv', SHOPIFY_COLS, times(200, () => shop({ date: '2026-02-10', state: 'OH', total: 10 })));
write('26-no-tax-mt-nh.csv', SHOPIFY_COLS, [
  ...times(4, () => shop({ date: '2026-05-01', state: 'MT', total: 2500 })),
  ...shop({ date: '2026-05-01', state: 'NH', total: 8000 }),
  ...shop({ date: '2026-05-01', state: 'CA', total: 200 })]);
write('27-multiyear-current-prior.csv', SHOPIFY_COLS, [
  ...shop({ date: '2025-06-01', state: 'CO', total: 120000 }),
  ...shop({ date: '2026-04-01', state: 'CO', total: 40000 }),
  ...shop({ date: '2025-03-01', state: 'WA', total: 10000 }),
  ...shop({ date: '2026-08-01', state: 'WA', total: 150000 })]);
write('28-bad-dates.csv', SHOPIFY_COLS, [
  ...shop({ date: '2026-05-01', state: 'CA', total: 100 }),
  ...shop({ date: '2026-05-02', state: 'CA', total: 500, createdAt: 'not-a-date' }),
  ...shop({ date: '2026-05-03', state: 'CA', total: 700, createdAt: '' })]);
write('29-billing-and-parens.csv', SHOPIFY_COLS, [
  ...shop({ date: '2026-03-01', state: 'CA', total: 110, taxes: 10, refundedRaw: '($55.00)', status: 'partially_refunded', billingOnly: true })]);
write('30-tx-window.csv', SHOPIFY_COLS, [
  ...shop({ date: '2025-10-31', state: 'TX', total: 200000 }),
  ...shop({ date: '2025-11-01', state: 'TX', total: 100000 }),
  ...shop({ date: '2026-10-31', state: 'TX', total: 400000 }),
  ...shop({ date: '2026-11-01', state: 'TX', total: 200000 })]);
const bom = csv(SHOPIFY_COLS, shop({ date: '2026-06-01', state: 'NY', total: 300, item: 'Sample item, large' }));
writeFileSync(new URL('31-bom-quoted.csv', DIR), '\uFEFF' + bom);
write('32-etsy-headers-only.csv', ETSY_COLS, []);
console.log('fixtures written');
