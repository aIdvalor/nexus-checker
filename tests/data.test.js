// Guards on the threshold table itself.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { windowsFor, windowClosed, windowPhrase, prettyDate } from '../src/periods.js';
const t = JSON.parse(readFileSync(new URL('../data/thresholds.json', import.meta.url)));

test('51 rows: 50 states + DC, 5 without a state sales tax', () => {
  assert.equal(t.states.length, 51);
  assert.deepEqual(t.states.filter(s => !s.has_sales_tax).map(s => s.code).sort(), ['AK', 'DE', 'MT', 'NH', 'OR']);
});
test('every taxing row is complete, dated and sourced from an official site', () => {
  for (const s of t.states.filter(s => s.has_sales_tax)) {
    assert.ok(s.sales_threshold > 0, s.code);
    assert.ok(['sales_only', 'or', 'and'].includes(s.logic), s.code);
    if (s.logic !== 'sales_only') assert.ok(s.transaction_threshold > 0, s.code);
    assert.doesNotThrow(() => windowsFor(s.measurement_period, '2026-11-14'), s.code);
    assert.match(s.source_url, /^https:\/\/[^/]*(\.gov|\.us|ct\.gov|ksrevenue\.org|floridarevenue\.com|mass\.gov|louisiana\.gov|arsstc\.org)\//, s.code);
    assert.match(s.last_verified, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(['verified', 'needs_review'].includes(s.status), s.code);
    if (s.status === 'needs_review') assert.ok(s.open_questions.length > 0, s.code);
    assert.equal(typeof s.marketplace_sales_counted, 'boolean', s.code);
  }
});
test('AND-rule states are exactly CT and NY', () => {
  assert.deepEqual(t.states.filter(s => s.logic === 'and').map(s => s.code).sort(), ['CT', 'NY']);
});

test('window phrases name the year or the actual months, and mark completed periods as closed', () => {
  const asOf = '2026-11-13';
  const current = windowsFor('current_or_prior_calendar_year', asOf);
  assert.equal(windowPhrase(current[0]), 'in 2026 so far');
  assert.equal(windowClosed(current[0], asOf), false);
  assert.equal(windowPhrase(current[1]), 'in 2025');
  assert.equal(windowClosed(current[1], asOf), true);
  const tx = windowsFor('prior_12_full_calendar_months', asOf)[0];
  assert.equal(windowPhrase(tx), 'Nov 2025–Oct 2026');
  assert.equal(windowClosed(tx, asOf), true);
  assert.equal(prettyDate('2026-11-13'), 'Nov 13, 2026');
});
