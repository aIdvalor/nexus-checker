import { test } from 'node:test';
import assert from 'node:assert/strict';
import table from '../data/thresholds.json' with { type: 'json' };
import { parseOrders } from '../src/parse.js';
import { computeExposure } from '../src/nexus.js';
import { ingestFile, findDuplicate, mergeFiles } from '../src/files.js';

const headerNoSource = 'Name,Financial Status,Created at,Total,Taxes,Shipping Province,Shipping Country';
const etsyHeader = 'Sale Date,Order ID,Ship State,Ship Country,Order Total,Sales Tax';

function csv(header, rows) {
  return [header, ...rows].join('\n');
}
function shopifyRow(id, state, date, total) {
  return `${id},paid,${date},${total},0,${state},US`;
}
function etsyRow(id, state, date, total) {
  return `${date},${id},${state},US,${total},0`;
}

const shopifyText = csv(headerNoSource, [
  ...Array.from({ length: 10 }, (_, i) => shopifyRow(`#S${i + 1}`, 'GA', '2025-06-15', '100.00')),
  ...Array.from({ length: 5 }, (_, i) => shopifyRow(`#O${i + 1}`, 'OR', '2025-06-15', '100.00')),
]);
const etsyText = csv(etsyHeader, [
  ...Array.from({ length: 8 }, (_, i) => etsyRow(`E${i + 1}`, 'GA', '2025-06-15', '100.00')),
]);

function ingested(name, text, size) {
  return ingestFile({ name, size: size ?? text.length, text });
}

test('merge of a Shopify (no Source) file and an Etsy file keeps each channel and adds up by state', () => {
  const shopify = ingested('shopify-orders.csv', shopifyText);
  const etsy = ingested('etsy-sold.csv', etsyText);
  assert.equal(shopify.ok, true);
  assert.equal(shopify.format, 'shopify');
  assert.ok(shopify.orders.every(o => o.marketplace === false && o.marketplaceUnknown === false));
  assert.equal(etsy.format, 'etsy');
  assert.ok(etsy.orders.every(o => o.marketplace === true));

  const merged = mergeFiles([shopify, etsy]);
  assert.equal(merged.fileCount, 2);
  assert.equal(merged.orders.length, 23);
  assert.deepEqual(merged.formats.sort(), ['etsy', 'shopify']);

  const rules = computeExposure(merged.orders, table, { asOf: '2026-11-16', marketplaceMode: 'state_rules' });
  const ga = rules.results.find(r => r.code === 'GA');
  assert.equal(ga.transactions, 10, 'Georgia counts only the Shopify direct orders under each state rule');
  assert.equal(ga.sales, 1000);
  assert.equal(ga.marketplaceExcluded, 8);
  assert.equal(ga.cantTell, false);
  const or = rules.noTax.find(n => n.code === 'OR');
  assert.equal(or.orders, 5);
  assert.equal(or.sales, 500);

  const all = computeExposure(merged.orders, table, { asOf: '2026-11-16', marketplaceMode: 'include_all' });
  const gaAll = all.results.find(r => r.code === 'GA');
  assert.equal(gaAll.transactions, 18);
  assert.equal(gaAll.sales, 1800);
  assert.equal(gaAll.marketplaceExcluded, 0);
});

test('a single file through merge matches parseOrders plus computeExposure', () => {
  const shopify = ingested('shopify-orders.csv', shopifyText);
  const merged = mergeFiles([shopify]);
  const direct = parseOrders(shopifyText);
  assert.equal(merged.fileCount, 1);
  assert.equal(merged.orders.length, direct.orders.length);
  const a = computeExposure(merged.orders, table, { asOf: '2026-11-16', marketplaceMode: 'state_rules' });
  const b = computeExposure(direct.orders, table, { asOf: '2026-11-16', marketplaceMode: 'state_rules' });
  const gaA = a.results.find(r => r.code === 'GA');
  const gaB = b.results.find(r => r.code === 'GA');
  assert.equal(gaA.transactions, gaB.transactions);
  assert.equal(gaA.sales, gaB.sales);
  assert.equal(gaA.band, gaB.band);
  assert.equal(gaA.marketplaceExcluded, gaB.marketplaceExcluded);
});

test('the same file added twice (same name and size) is a duplicate', () => {
  const first = ingested('shopify-orders.csv', shopifyText);
  const again = ingested('shopify-orders.csv', shopifyText);
  assert.equal(first.size, again.size);
  const dup = findDuplicate([first], again);
  assert.equal(dup.type, 'same-file');
  assert.equal(dup.existing.name, 'shopify-orders.csv');
});

test('an identical order-ID set on the same platform is a duplicate even with a different name', () => {
  const first = ingested('shopify-orders.csv', shopifyText, 1000);
  const copy = ingested('shopify-orders-copy.csv', shopifyText, 2000);
  const dup = findDuplicate([first], copy);
  assert.equal(dup.type, 'same-ids');
});

test('within one platform, overlapping order IDs are counted once when files are merged', () => {
  const a = ingested('shopify-a.csv', csv(headerNoSource, [
    shopifyRow('#S1', 'GA', '2025-06-15', '100.00'),
    shopifyRow('#S2', 'GA', '2025-06-15', '100.00'),
  ]), 100);
  const b = ingested('shopify-b.csv', csv(headerNoSource, [
    shopifyRow('#S2', 'GA', '2025-06-15', '100.00'),
    shopifyRow('#S3', 'GA', '2025-06-15', '100.00'),
  ]), 200);
  assert.equal(findDuplicate([a], b), null, 'partial overlap is not a whole-file duplicate');
  const merged = mergeFiles([a, b]);
  assert.equal(merged.orders.length, 3);
  assert.equal(merged.droppedWithin, 1);
  assert.match(merged.warnings[0], /1 duplicate order/);
  const out = computeExposure(merged.orders, table, { asOf: '2026-11-16', marketplaceMode: 'state_rules' });
  assert.equal(out.results.find(r => r.code === 'GA').transactions, 3);
});

test('the same order ID on Shopify and on Etsy is not deduped', () => {
  const shopify = ingested('shopify-orders.csv', csv(headerNoSource, [
    shopifyRow('1001', 'GA', '2025-06-15', '100.00'),
  ]), 100);
  const etsy = ingested('etsy-sold.csv', csv(etsyHeader, [
    etsyRow('1001', 'GA', '2025-06-15', '50.00'),
  ]), 200);
  assert.equal(findDuplicate([shopify], etsy), null);
  const merged = mergeFiles([shopify, etsy]);
  assert.equal(merged.orders.length, 2);
  assert.equal(merged.droppedWithin, 0);
  const all = computeExposure(merged.orders, table, { asOf: '2026-11-16', marketplaceMode: 'include_all' });
  const ga = all.results.find(r => r.code === 'GA');
  assert.equal(ga.transactions, 2);
  assert.equal(ga.sales, 150);
});

test('an unrecognised file is noted and does not block a good file in the same set', () => {
  const good = ingested('shopify-orders.csv', shopifyText);
  const bad = ingested('notes.txt', 'hello,world\n1,2\n', 12);
  assert.equal(bad.ok, false);
  assert.match(bad.error, /Unrecognised CSV/);
  const merged = mergeFiles([good, bad]);
  assert.equal(merged.fileCount, 1);
  assert.equal(merged.orders.length, good.orders.length);
  const out = computeExposure(merged.orders, table, { asOf: '2026-11-16', marketplaceMode: 'state_rules' });
  assert.equal(out.results.find(r => r.code === 'GA').transactions, 10);
});
