import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseOrders } from '../src/parse.js';
import { computeExposure } from '../src/nexus.js';

const table = JSON.parse(readFileSync(new URL('../data/thresholds.json', import.meta.url)));
const { cases } = JSON.parse(readFileSync(new URL('./cases.json', import.meta.url)));
const close = (a, b) => Math.abs(a - b) < 1e-9;

for (const c of cases) {
  test(`${c.file}${c.marketplaceMode ? ` [${c.marketplaceMode}]` : ''}${c.asOf ? ` @${c.asOf}` : ''}: ${c.why}`, () => {
    const text = readFileSync(new URL(`./fixtures/${c.file}`, import.meta.url), 'utf8');
    if (c.throws) { assert.throws(() => parseOrders(text), new RegExp(c.throws)); return; }
    const parsed = parseOrders(text);
    if (c.format) assert.equal(parsed.format, c.format, 'format');
    if (c.warnings) assert.deepEqual(parsed.warnings, c.warnings, 'warnings');
    const { orders } = parsed;
    const out = computeExposure(orders, table, { asOf: c.asOf, marketplaceMode: c.marketplaceMode });
    const by = Object.fromEntries(out.results.map(r => [r.code, r]));
    for (const [code, exp] of Object.entries(c.expect ?? {})) {
      const r = by[code]; assert.ok(r, `missing ${code}`);
      for (const [k, v] of Object.entries(exp)) {
        const got = k === 'windowStart' ? r.window.start : k === 'windowEnd' ? r.window.end : r[k];
        if (typeof v === 'number') assert.ok(close(got, v), `${code}.${k}: expected ${v}, got ${got}`);
        else assert.deepEqual(got, v, `${code}.${k}`);
      }
    }
    for (const code of c.absent ?? []) assert.ok(!by[code], `${code} should not be scored`);
    for (const [code, exp] of Object.entries(c.noTax ?? {})) {
      const r = out.noTax.find(x => x.code === code); assert.ok(r, `noTax missing ${code}`);
      for (const [k, v] of Object.entries(exp)) assert.equal(r[k], v, `noTax ${code}.${k}`);
    }
    for (const [k, v] of Object.entries(c.summary ?? {})) assert.deepEqual(out.summary[k], v, `summary.${k}`);
    if (c.first) assert.equal(out.results[0].code, c.first, 'sort order');
  });
}

test('empty orders require an as-of date', () => {
  assert.throws(() => computeExposure([], table, {}), /as-of date is required/i);
  const out = computeExposure([], table, { asOf: '2026-11-16' });
  assert.equal(out.summary.asOf, '2026-11-16');
  assert.equal(out.results.every(r => r.sales === 0 && r.transactions === 0 && r.band === 'under'), true);
});
