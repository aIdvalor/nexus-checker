import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseOrders } from '../src/parse.js';
import { computeExposure } from '../src/nexus.js';
import {
  buildSummary, encodeShare, decodeShare, shareUrl, issueUrl,
  looksIdentifying, selectRows, SHARE_VERSION, DISCLAIMER, PUBLIC_PAGE,
} from '../src/share.js';

const table = JSON.parse(readFileSync(new URL('../data/thresholds.json', import.meta.url)));
const shopify = () => parseOrders(readFileSync(new URL('../samples/demo-shopify-orders.csv', import.meta.url), 'utf8')).orders;

test('disclaimer is the required verbatim line', () => {
  assert.equal(DISCLAIMER, 'Not tax or legal advice');
});

test('demo summary headline matches the on-page story, with Texas pace and California 2024', () => {
  const out = computeExposure(shopify(), table, { marketplaceMode: 'state_rules' });
  const sum = buildSummary(out, { table, demo: true });
  assert.equal(sum.headline, 'Over the line in 2 states: Washington and Ohio.');
  assert.match(sum.subhead, /^Close: Georgia \(90% in 2025\)\. Next: Texas in about 5 months \(estimate\)\.$/);
  assert.equal(sum.pastLine, 'Ohio also crossed in 2025. California crossed in 2024. Ask your accountant about back tax.');
  const ga = sum.rows.find(r => r.code === 'GA');
  assert.equal(ga.windowLabel, 'in 2025');
  assert.equal(ga.windowEnd, '2025-12-31');
  const tx = sum.rows.find(r => r.code === 'TX');
  const ca = sum.rows.find(r => r.code === 'CA');
  assert.equal(tx.band, 'near');
  assert.ok(tx.pace && tx.pace.months === 5);
  assert.deepEqual(ca.pastYears, [2024]);
  assert.equal(ca.sales, undefined);
  assert.equal(sum.disclaimer, DISCLAIMER);
  assert.equal(sum.demo, true);
  assert.equal(sum.includeDollars, false);
});

test('default hash has state codes, percentages and status, never dollars, invoices, names or emails', () => {
  const out = computeExposure(shopify(), table, { marketplaceMode: 'state_rules' });
  const sum = buildSummary(out, { table, demo: true });
  const code = encodeShare(sum);
  const raw = Buffer.from(code.replace(/-/g, '+').replace(/_/g, '/') + '==', 'base64').toString('utf8');
  assert.equal(looksIdentifying(code), false);
  assert.equal(looksIdentifying(raw), false);
  assert.equal(/119046|375544|388432|buyer\d|@example\.com|Demo item|#1\d{3}/.test(raw), false);
  assert.match(raw, /"WA"/);
  assert.match(raw, /"TX"/);
  const back = decodeShare(code, table);
  assert.equal(back.headline, sum.headline);
  assert.equal(back.subhead, sum.subhead);
  assert.ok(back.rows.every(r => r.sales == null && r.transactions == null));
  assert.equal(decodeShare('not-a-code', table), null);
  assert.equal(decodeShare(code.replace('WzE', 'WzA'), table), null);
});

test('opt-in adds sales and order counts, and still never identifying fields', () => {
  const out = computeExposure(shopify(), table, { marketplaceMode: 'state_rules' });
  const sum = buildSummary(out, { table, includeDollars: true });
  const code = encodeShare(sum);
  const raw = Buffer.from(code.replace(/-/g, '+').replace(/_/g, '/') + '=======', 'base64').toString('utf8');
  assert.match(raw, /119046/);
  assert.equal(looksIdentifying(raw), false);
  const back = decodeShare(code, table);
  assert.equal(back.includeDollars, true);
  const wa = back.rows.find(r => r.code === 'WA');
  assert.ok(wa.sales > 100000);
  assert.equal(looksIdentifying(JSON.stringify(back)), false);
});

test('sanitize drops emails, invoice-like fields and unknown state codes', () => {
  const bad = encodeShare({
    v: SHARE_VERSION, asOf: '2026-11-13', marketplaceMode: 'state_rules',
    rows: [
      { code: 'WA', band: 'over', exposurePct: 119, email: 'buyer1001@example.com', name: 'Ada Lovelace', invoice: '#12504' },
      { code: 'ZZ', band: 'over', exposurePct: 200 },
    ],
  });
  const back = decodeShare(bad, table);
  assert.equal(back.rows.length, 1);
  assert.equal(back.rows[0].code, 'WA');
  assert.equal(JSON.stringify(back).includes('@'), false);
  assert.equal(JSON.stringify(back).includes('Lovelace'), false);
});

test('issue form URL is a public GitHub form, not an automatic send, and carries no invoices', () => {
  const out = computeExposure(shopify(), table, { marketplaceMode: 'state_rules' });
  const sum = buildSummary(out, { table });
  const href = shareUrl(encodeShare(sum), 'https://example.test/');
  assert.equal(href.startsWith('https://example.test/#s='), true);
  const url = issueUrl(sum, href);
  assert.match(url, /^https:\/\/github\.com\/aIdvalor\/nexus-checker\/issues\/new\?/);
  assert.match(url, /template=looks-off\.yml/);
  assert.equal(looksIdentifying(url), false);
  assert.equal(/buyer\d|@example|Demo item/.test(decodeURIComponent(url)), false);
  assert.ok(url.length < 2000);
});

test('selectRows keeps the card small: over, near, pace and past-year only', () => {
  const out = computeExposure(shopify(), table, { marketplaceMode: 'state_rules' });
  const rows = selectRows(out.results);
  assert.ok(rows.length <= 10, `too many rows: ${rows.length}`);
  assert.deepEqual(rows.filter(r => r.band === 'over').map(r => r.code), ['WA', 'OH']);
  assert.ok(rows.some(r => r.code === 'TX' && r.pace));
  assert.ok(rows.some(r => r.code === 'CA' && r.pastYears.includes(2024)));
  assert.equal(rows.some(r => r.code === 'VA'), false);
});

test('looksIdentifying catches emails and invoice-like strings', () => {
  assert.equal(looksIdentifying('buyer1001@example.com'), true);
  assert.equal(looksIdentifying('Order ID #12504'), true);
  assert.equal(looksIdentifying('WA 119 TX 75'), false);
});

test('intended public page is a path, not a paid plan', () => {
  assert.match(PUBLIC_PAGE, /^https:\/\/aidvalor\.github\.io\/nexus-checker\/$/);
});
