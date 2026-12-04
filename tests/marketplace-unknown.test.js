import { test } from 'node:test';
import assert from 'node:assert/strict';
import table from '../data/thresholds.json' with { type: 'json' };
import { parseOrders } from '../src/parse.js';
import { computeExposure } from '../src/nexus.js';

const headerNoSource = 'Name,Financial Status,Created at,Total,Taxes,Shipping Province,Shipping Country';
const headerWithSource = headerNoSource + ',Source';
const etsyHeader = 'Sale Date,Order ID,Ship State,Ship Country,Order Total,Sales Tax';

function csv(header, rows) {
  return [header, ...rows].join('\n');
}
function row(id, state, date, total, source) {
  const base = `${id},paid,${date},${total},0,${state},US`;
  return source === undefined ? base : `${base},${source}`;
}
function etsyRow(id, state, date, total) {
  return `${date},${id},${state},US,${total},0`;
}

const NO_TAX = ['AK', 'DE', 'MT', 'NH', 'OR'];

test('a Shopify file with no Source column treats orders as direct, so Georgia is near at 98% under both modes', () => {
  const rows = Array.from({ length: 196 }, (_, i) => row(`G${i + 1}`, 'GA', '2025-06-15', '100.00'));
  const parsed = parseOrders(csv(headerNoSource, rows));
  assert.equal(parsed.format, 'shopify');
  assert.equal(parsed.orders.length, 196);
  assert.ok(parsed.orders.every(o => o.marketplace === false && o.marketplaceUnknown === false));
  for (const mode of ['state_rules', 'include_all']) {
    const out = computeExposure(parsed.orders, table, { asOf: '2026-11-16', marketplaceMode: mode });
    const ga = out.results.find(r => r.code === 'GA');
    assert.equal(ga.cantTell, false, mode);
    assert.equal(ga.band, 'near', mode);
    assert.equal(ga.transactions, 196, mode);
    assert.equal(Math.round(ga.exposure * 100), 98, mode);
    // Other marketplace-excluding states get the same direct-sales treatment.
    for (const s of table.states.filter(s => s.has_sales_tax && !s.marketplace_sales_counted && s.code !== 'GA')) {
      const r = out.results.find(x => x.code === s.code);
      assert.equal(r.cantTell, false, `${s.code} ${mode}`);
    }
  }
});

test('the same 200 Georgia orders are over when marketplace sales are counted everywhere', () => {
  const rows = Array.from({ length: 200 }, (_, i) => row(`G${i + 1}`, 'GA', '2025-06-15', '10.00'));
  const parsed = parseOrders(csv(headerNoSource, rows));
  const out = computeExposure(parsed.orders, table, { asOf: '2026-11-16', marketplaceMode: 'include_all' });
  const ga = out.results.find(r => r.code === 'GA');
  assert.equal(ga.cantTell, false);
  assert.equal(ga.band, 'over');
  assert.equal(ga.transactions, 200);
});

test('a Shopify file with Source can tell: Georgia excludes marketplace sales and stays near on direct orders only', () => {
  const rows = [
    ...Array.from({ length: 180 }, (_, i) => row(`D${i + 1}`, 'GA', '2025-06-15', '10.00', 'web')),
    ...Array.from({ length: 20 }, (_, i) => row(`A${i + 1}`, 'GA', '2025-06-15', '10.00', 'amazon')),
  ];
  const parsed = parseOrders(csv(headerWithSource, rows));
  assert.equal(parsed.orders.filter(o => o.marketplaceUnknown).length, 0);
  assert.equal(parsed.orders.filter(o => o.marketplace).length, 20);
  const out = computeExposure(parsed.orders, table, { asOf: '2026-11-16', marketplaceMode: 'state_rules' });
  const ga = out.results.find(r => r.code === 'GA');
  assert.equal(ga.cantTell, false);
  assert.equal(ga.band, 'near');
  assert.equal(ga.transactions, 180);
  assert.equal(ga.marketplaceExcluded, 20);
});

test('an Etsy file stays all-marketplace, so Georgia excludes the orders under each state\'s rule', () => {
  const rows = Array.from({ length: 196 }, (_, i) => etsyRow(`E${i + 1}`, 'GA', '2025-06-15', '100.00'));
  const parsed = parseOrders(csv(etsyHeader, rows));
  assert.equal(parsed.format, 'etsy');
  assert.ok(parsed.orders.every(o => o.marketplace === true && o.marketplaceUnknown === false));
  const rules = computeExposure(parsed.orders, table, { asOf: '2026-11-16', marketplaceMode: 'state_rules' });
  const ga = rules.results.find(r => r.code === 'GA');
  assert.equal(ga.cantTell, false);
  assert.equal(ga.band, 'under');
  assert.equal(ga.transactions, 0);
  assert.equal(ga.sales, 0);
  assert.equal(ga.marketplaceExcluded, 196);
  const all = computeExposure(parsed.orders, table, { asOf: '2026-11-16', marketplaceMode: 'include_all' });
  const gaAll = all.results.find(r => r.code === 'GA');
  assert.equal(gaAll.cantTell, false);
  assert.equal(gaAll.band, 'near');
  assert.equal(gaAll.transactions, 196);
  assert.equal(Math.round(gaAll.exposure * 100), 98);
});

test('a Shopify file with a Source column but blank sources is ambiguous: Georgia shows the count-everywhere figure, not a 0% verdict', () => {
  const rows = Array.from({ length: 196 }, (_, i) => row(`G${i + 1}`, 'GA', '2025-06-15', '100.00', ''));
  const parsed = parseOrders(csv(headerWithSource, rows));
  assert.ok(parsed.orders.every(o => o.marketplaceUnknown && o.marketplace === false));
  const out = computeExposure(parsed.orders, table, { asOf: '2026-11-16', marketplaceMode: 'state_rules' });
  const ga = out.results.find(r => r.code === 'GA');
  assert.equal(ga.cantTell, true);
  assert.equal(ga.transactions, 196);
  assert.equal(ga.sales, 19600);
  assert.equal(Math.round(ga.exposure * 100), 98);
  assert.notEqual(ga.band, 'under'); // count-everywhere figure is near, not a 0% under
});

test('no-sales-tax states are listed for bookkeeping and never scored', () => {
  const rows = Array.from({ length: 20 }, (_, i) => row(`O${i + 1}`, 'OR', '2025-06-15', '100.00'));
  const parsed = parseOrders(csv(headerNoSource, rows));
  const out = computeExposure(parsed.orders, table, { asOf: '2026-11-16', marketplaceMode: 'state_rules' });
  assert.ok(!out.results.some(r => NO_TAX.includes(r.code)));
  assert.deepEqual(out.noTax.map(n => n.code).sort(), NO_TAX);
  const or = out.noTax.find(n => n.code === 'OR');
  assert.equal(or.orders, 20);
  assert.equal(or.sales, 2000);
  assert.ok(out.noTax.filter(n => n.code !== 'OR').every(n => n.orders === 0 && n.sales === 0));
  const ak = out.noTax.find(n => n.code === 'AK');
  assert.match(ak.note, /No statewide sales tax/i);
  assert.match(ak.note, /local/i);
});
