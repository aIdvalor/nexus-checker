// Pure exposure calculation: normalised orders + threshold table → per-state results.
import { windowsFor } from './periods.js';
import { projectCrossing, pastCrossings } from './pace.js';

export const NEAR_RATIO = 0.7;
const cents = n => Math.round(n * 100) / 100;
const passes = (value, threshold, op) => (op === 'gt' ? value > threshold : value >= threshold);

/**
 * @param {import('./parse.js').Order[]} orders
 * @param {{states: any[]}} table thresholds.json
 * @param {{asOf?: string, marketplaceMode?: 'include_all'|'state_rules', nearRatio?: number}} [opts]
 *   include_all (default, conservative): every order counts everywhere.
 *   state_rules: marketplace-facilitated orders are dropped in states whose threshold excludes them.
 */
export function computeExposure(orders, table, opts = {}) {
  const marketplaceMode = opts.marketplaceMode ?? 'include_all';
  const nearRatio = opts.nearRatio ?? NEAR_RATIO;
  const live = orders.filter(o => !o.excluded);
  const inferred = live.reduce((max, o) => (o.date > max ? o.date : max), '');
  const asOf = opts.asOf || inferred;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(asOf)) {
    throw new Error('An as-of date is required when the file has no dated orders.');
  }
  const summary = {
    asOf, marketplaceMode, ordersRead: orders.length,
    excluded: orders.length - live.length,
    nonUS: live.filter(o => !o.us).length,
    unmapped: live.filter(o => o.us && o.stateKind === 'unknown' && o.rawState).map(o => o.rawState),
    missingShipTo: live.filter(o => o.us && !o.rawState).map(o => o.id),
    refunds: {
      partial: live.filter(o => o.refunded > 0 && !o.fullyRefunded).map(o => o.id),
      full: live.filter(o => o.fullyRefunded).map(o => o.id),
      unknownAmount: live.filter(o => o.refundUnknown).map(o => o.id),
    },
    dateRange: live.length ? [live.reduce((a, o) => (o.date < a ? o.date : a), live[0].date), inferred] : null,
    territories: live.filter(o => o.us && o.stateKind === 'other').length,
  };
  const byState = new Map();
  for (const o of live) {
    if (!o.us || o.stateKind !== 'state') continue;
    if (!byState.has(o.state)) byState.set(o.state, []);
    byState.get(o.state).push(o);
  }
  const results = [];
  const noTax = [];
  for (const row of table.states) {
    const list = byState.get(row.code) ?? [];
    if (!row.has_sales_tax) {
      // Always listed for bookkeeping, even at zero; never scored or alerted.
      noTax.push({ code: row.code, name: row.name, orders: list.length, sales: cents(list.reduce((s, o) => s + o.net, 0)), note: row.notes });
      continue;
    }
    const dropMarketplace = marketplaceMode === 'state_rules' && !row.marketplace_sales_counted;
    const unknown = dropMarketplace ? list.filter(o => o.marketplaceUnknown) : [];
    const counted = dropMarketplace ? list.filter(o => !o.marketplace && !o.marketplaceUnknown) : list;
    const windows = windowsFor(row.measurement_period, asOf, { quarterStartMonth: row.code === 'NY' ? 3 : 1 });
    const inWindow = (orders, w) => orders.filter(o => o.date >= w.start && o.date <= w.end);
    const pick = ev => ev.find(e => e.met) ?? ev.reduce((a, b) => (b.exposure > a.exposure ? b : a));
    const evals = windows.map(w => evaluate(row, inWindow(counted, w), w));
    // Report the window that is met, else the one with the highest exposure.
    const best = pick(evals);
    const bandOf = e => (e.met ? 'over' : e.exposure >= nearRatio ? 'near' : 'under');
    let cantTell = false;
    let display = best;
    let displayEvals = evals;
    if (unknown.length) {
      const countedPlus = list.filter(o => !o.marketplace || o.marketplaceUnknown);
      const bestPlus = pick(windows.map(w => evaluate(row, inWindow(countedPlus, w), w)));
      cantTell = bandOf(best) !== bandOf(bestPlus);
      if (cantTell) {
        // Never report a confident 0% when the file is ambiguous: show the
        // count-everywhere figure and let the UI flag that it may include marketplace sales.
        displayEvals = windows.map(w => evaluate(row, inWindow(list, w), w));
        display = pick(displayEvals);
      }
    }
    results.push({
      code: row.code, name: row.name, dataStatus: row.status,
      ...display,
      band: bandOf(display),
      cantTell,
      marketplaceExcluded: dropMarketplace ? list.filter(o => o.marketplace && !o.marketplaceUnknown).length : 0,
      allWindows: displayEvals,
      pace: display.met ? null : projectCrossing(row, cantTell ? list : counted, asOf, summary.dateRange?.[0] ?? null),
      pastYears: pastCrossings(row, cantTell ? list : counted, asOf, evaluate),
    });
  }
  results.sort((a, b) => (b.met - a.met) || (b.exposure - a.exposure) || a.name.localeCompare(b.name));
  return { summary, results, noTax };
}

export function evaluate(row, orders, window) {
  const sales = cents(orders.reduce((s, o) => s + o.net, 0));
  const transactions = orders.length;
  const salesRatio = sales / row.sales_threshold;
  const salesMet = passes(sales, row.sales_threshold, row.sales_comparison);
  let txnRatio = null, txnMet = false;
  if (row.transaction_threshold) {
    txnRatio = transactions / row.transaction_threshold;
    txnMet = passes(transactions, row.transaction_threshold, row.transaction_comparison);
  }
  let met, exposure, driver;
  if (row.logic === 'and') {
    met = salesMet && txnMet; exposure = Math.min(salesRatio, txnRatio);
    driver = salesRatio <= txnRatio ? 'sales' : 'transactions'; // the binding (lower) test
  } else if (row.logic === 'or') {
    met = salesMet || txnMet; exposure = Math.max(salesRatio, txnRatio);
    driver = salesMet ? 'sales' : txnMet ? 'transactions' : salesRatio >= txnRatio ? 'sales' : 'transactions';
  } else {
    met = salesMet; exposure = salesRatio; driver = 'sales';
  }
  // A state can be "met" exactly at 100% only under a >= rule; keep the ratio honest for display.
  return { window, sales, transactions, salesRatio, txnRatio, met, exposure, driver };
}
