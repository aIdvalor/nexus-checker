import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseOrders } from '../src/parse.js';
import { computeExposure } from '../src/nexus.js';
import { projectCrossing, pastCrossings, monthYear } from '../src/pace.js';
import { evaluate } from '../src/nexus.js';

const table = JSON.parse(readFileSync(new URL('../data/thresholds.json', import.meta.url)));
const row = code => table.states.find(s => s.code === code);
const SH = 'Name,Financial Status,Created at,Total,Taxes,Shipping Province,Shipping Country,Billing Province,Refunded Amount';
const ET = 'Sale Date,Order ID,Ship State,Ship Country,Order Total,Sales Tax,Status';
const o = (date, net, state = 'TX', id = date + net) => ({ id, date, net, gross: net, refunded: 0, state, stateKind: 'state', rawState: state, us: true, marketplace: false, marketplaceUnknown: false, excluded: null });
function monthly(from, to, perMonth, state = 'TX') {
  const out = []; let [y, m] = from.split('-').map(Number);
  while (`${y}-${String(m).padStart(2, '0')}` <= to) { out.push(o(`${y}-${String(m).padStart(2, '0')}-15`, perMonth, state)); m++; if (m > 12) { m = 1; y++; } }
  return out;
}

test('refunds: partial nets dollars, full refund keeps the transaction at $0, cancelled+refunded excluded', () => {
  const csv = [SH,
    '#1,partially_refunded,2026-03-01,110,10,CA,US,,55',
    '#2,refunded,2026-03-02,110,10,CA,US,,110',
    '#3,refunded,2026-03-03,110,10,CA,US,,',
    '#4,partially_refunded,2026-03-04,110,10,CA,US,,'].join('\n');
  const { orders } = parseOrders(csv);
  const by = Object.fromEntries(orders.map(x => [x.id, x]));
  assert.equal(by['#1'].net, 50);
  assert.equal(by['#2'].net, 0); assert.equal(by['#2'].fullyRefunded, true);
  assert.equal(by['#3'].net, 0, 'refunded status with no amount is a full refund');
  assert.equal(by['#4'].net, 100); assert.equal(by['#4'].refundUnknown, true);
  const out = computeExposure(orders, table, { asOf: '2026-11-16' });
  const ca = out.results.find(r => r.code === 'CA');
  assert.equal(ca.transactions, 4, 'fully refunded orders still count as transactions');
  assert.equal(ca.sales, 150);
  assert.deepEqual(out.summary.refunds, { partial: ['#1'], full: ['#2', '#3'], unknownAmount: ['#4'] });
});

test('refunds: Etsy refunded status without an adjusted total nets to $0', () => {
  const { orders } = parseOrders([ET, '03/01/26,9,NY,United States,110,10,Refunded', '03/02/26,10,NY,United States,110,10,Completed'].join('\n'));
  assert.deepEqual(orders.map(x => x.net), [0, 100]);
});

test('import check: ship-to state only, billing never used; missing ship-to listed by order', () => {
  const { orders } = parseOrders([SH, '#1,paid,2026-03-01,100,0,,US,CA,', '#2,paid,2026-03-02,100,0,WA,US,CA,'].join('\n'));
  const out = computeExposure(orders, table, { asOf: '2026-11-16' });
  assert.deepEqual(out.summary.missingShipTo, ['#1']);
  assert.equal(out.results.find(r => r.code === 'CA').transactions, 0);
  assert.equal(out.results.find(r => r.code === 'WA').transactions, 1);
  assert.deepEqual(out.summary.dateRange, ['2026-03-01', '2026-03-02']);
});

test('pace: growing Texas seller crosses within 12 months', () => {
  const p = projectCrossing(row('TX'), monthly('2025-11', '2026-10', 30000), '2026-11-16', '2025-11-15');
  // Rolling 12-month total ~ $360k-$390k at a flat $30k/mo never reaches $500k.
  assert.equal(p, null, 'flat trend on a rolling window never crosses');
  const grow = [...monthly('2025-11', '2026-07', 25000), ...monthly('2026-08', '2026-11', 80000)];
  const g = projectCrossing(row('TX'), grow, '2026-11-16', '2025-11-15');
  assert.ok(g && g.months >= 1 && g.months <= 12, JSON.stringify(g));
  assert.match(g.label, /^[A-Z][a-z]{2} 20\d\d$/);
});

test('pace: calendar-year state projects within the year, or from next 1 Jan', () => {
  // CA: $500k, current or prior calendar year. $42k/mo → $462k by mid-Nov, crossing in Dec.
  const orders = monthly('2026-01', '2026-11', 42000, 'CA');
  const p = projectCrossing(row('CA'), orders, '2026-11-16', '2026-01-15');
  assert.ok(p, 'should project');
  assert.ok(p.months <= 2, `months ${p.months}`);
  assert.equal(monthYear('2026-12-31'), 'Dec 2026');
});

test('pace edge cases: no data, under 3 months of data, flat zero trend, already over', () => {
  const r = row('CA');
  assert.equal(projectCrossing(r, [], '2026-11-16', null), null, 'no data');
  assert.equal(projectCrossing(r, monthly('2026-10', '2026-11', 200000, 'CA'), '2026-11-16', '2026-10-15'), null, 'under 3 months');
  assert.equal(projectCrossing(r, monthly('2026-01', '2026-06', 10000, 'CA'), '2026-11-16', '2026-01-15'), null, 'nothing in the last 3 months');
  const over = computeExposure(monthly('2026-01', '2026-11', 60000, 'CA'), table, { asOf: '2026-11-16' }).results.find(x => x.code === 'CA');
  assert.equal(over.band, 'over'); assert.equal(over.pace, null, 'already over: no projection');
  const slow = projectCrossing(r, monthly('2026-01', '2026-11', 1000, 'CA'), '2026-11-16', '2026-01-15');
  assert.equal(slow, null, 'beyond the 12-month horizon');
});

test('past years: flags a prior calendar year that crossed the line', () => {
  const orders = [...monthly('2024-01', '2024-12', 50000, 'CA'), ...monthly('2026-01', '2026-03', 1000, 'CA')];
  assert.deepEqual(pastCrossings(row('CA'), orders, '2026-11-16', evaluate), [2024]);
  const out = computeExposure(orders, table, { asOf: '2026-11-16' });
  assert.deepEqual(out.results.find(x => x.code === 'CA').pastYears, [2024]);
  assert.deepEqual(pastCrossings(row('CA'), monthly('2026-01', '2026-03', 1000, 'CA'), '2026-11-16', evaluate), []);
});

test('pace: a crossing that misses this calendar year and needs >12 months is not shown', () => {
  assert.equal(projectCrossing(row('CA'), monthly('2026-01', '2026-11', 40000, 'CA'), '2026-11-16', '2026-01-15'), null);
});

test('demo shop Shopify file: Texas is on pace, California crossed in 2024, headline stays Washington and Ohio', () => {
  const csv = readFileSync(new URL('../samples/demo-shopify-orders.csv', import.meta.url), 'utf8');
  const { orders } = parseOrders(csv);
  assert.equal(orders.some(o => o.marketplace), true, 'amazon channel still present');
  const out = computeExposure(orders, table, { marketplaceMode: 'state_rules' });
  assert.equal(out.summary.asOf, '2026-11-13');
  assert.equal(out.summary.dateRange[0].slice(0, 4), '2024');
  assert.ok(out.summary.refunds.partial.length > 0 && out.summary.refunds.full.length > 0, 'refunds still netted');
  assert.deepEqual(out.results.filter(r => r.band === 'over').map(r => r.code), ['WA', 'OH']);
  const tx = out.results.find(r => r.code === 'TX');
  const rowTX = row('TX');
  assert.ok(tx.band !== 'over', 'Texas is under the line now');
  assert.ok(tx.sales < rowTX.sales_threshold, `Texas sales ${tx.sales} vs ${rowTX.sales_threshold}`);
  assert.ok(tx.pace && tx.pace.months >= 1 && tx.pace.months <= 12, JSON.stringify(tx.pace));
  assert.match(tx.pace.label, /^[A-Z][a-z]{2} 20\d\d$/);
  const ca = out.results.find(r => r.code === 'CA');
  const rowCA = row('CA');
  assert.deepEqual(ca.pastYears, [2024]);
  assert.ok(ca.band !== 'over', 'California is not currently over');
  assert.ok(ca.sales < rowCA.sales_threshold, `California current sales ${ca.sales} vs ${rowCA.sales_threshold}`);
  const etsy = parseOrders(readFileSync(new URL('../samples/demo-etsy-orders.csv', import.meta.url), 'utf8'));
  const eOut = computeExposure(etsy.orders, table, { marketplaceMode: 'state_rules' });
  assert.equal(eOut.results.filter(r => r.band === 'over').length, 0, 'Etsy demo stays under in every state');
});

test('demo Shopify snapshot matches live compute under state rules', async () => {
  const snap = JSON.parse(readFileSync(new URL('../data/demo-shopify-view.json', import.meta.url)));
  const csv = readFileSync(new URL('../samples/demo-shopify-orders.csv', import.meta.url), 'utf8');
  const { orders } = parseOrders(csv);
  const live = computeExposure(orders, table, { asOf: snap.out.summary.asOf, marketplaceMode: 'state_rules' });
  assert.equal(snap.out.summary.asOf, '2026-11-13');
  assert.equal(live.summary.asOf, snap.out.summary.asOf);
  assert.equal(live.summary.ordersRead, snap.out.summary.ordersRead);
  assert.equal(live.summary.ordersRead, 11539);
  assert.equal(live.summary.refunds.partial.length, snap.out.summary.refunds.partial.length);
  assert.equal(live.summary.refunds.full.length, snap.out.summary.refunds.full.length);
  assert.equal(live.summary.refunds.partial.length + live.summary.refunds.full.length, 380);
  const key = r => `${r.code}:${r.band}:${r.exposure}:${r.sales}:${r.transactions}:${r.driver}`;
  assert.deepEqual(live.results.map(key), snap.out.results.map(key));
  const wa = live.results.find(r => r.code === 'WA');
  const oh = live.results.find(r => r.code === 'OH');
  const ga = live.results.find(r => r.code === 'GA');
  assert.equal(wa.band, 'over');
  assert.equal(oh.band, 'over');
  assert.equal(ga.band, 'near');
  assert.equal(Math.round(wa.exposure * 100), 119);
  assert.equal(Math.round(oh.exposure * 100), 106);
  assert.equal(Math.round(ga.exposure * 100), 90);
  assert.ok(Array.isArray(snap.replaySteps) && snap.replaySteps.length === 11);
  assert.equal(snap.replaySteps.at(-1).label, 'November 13: on this demo shop, sales are over the line for registering in Washington and Ohio.');
  assert.equal(Math.round(snap.replaySteps.at(-1).wa.exposure * 100), 119);
  assert.equal(Math.round(snap.replaySteps.at(-1).oh.exposure * 100), 106);

});
