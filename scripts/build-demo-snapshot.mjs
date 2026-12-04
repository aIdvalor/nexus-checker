// Writes data/demo-shopify-view.json from the live demo file + computeExposure.
// Keep this in lockstep with the unit test in tests/insights.test.js.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { parseOrders } from '../src/parse.js';
import { computeExposure } from '../src/nexus.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const table = JSON.parse(readFileSync(join(root, 'data/thresholds.json'), 'utf8'));
const byCode = Object.fromEntries(table.states.map(s => [s.code, s]));
const orders = parseOrders(readFileSync(join(root, 'samples/demo-shopify-orders.csv'), 'utf8')).orders;
const out = computeExposure(orders, table, { marketplaceMode: 'state_rules' });

const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const usd = n => n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const pct = n => `${Math.round(n * 100)}%`;

function monthEnd(ym, cap) {
  if (cap && ym === cap.slice(0, 7)) return cap;
  const y = +ym.slice(0, 4), m = +ym.slice(5, 7);
  return new Date(y, m, 0).toISOString().slice(0, 10);
}
function accumulate(list, through) {
  let sales = 0, transactions = 0;
  for (const o of list) {
    if (o.date <= through) { sales += o.net; transactions += 1; }
  }
  return { sales, transactions };
}
function score(sales, transactions, s) {
  const salesPct = s.sales_threshold ? sales / s.sales_threshold : 0;
  const salesMet = s.sales_comparison === 'gt' ? sales > s.sales_threshold : sales >= s.sales_threshold;
  let exposure, driver, met;
  if (s.logic === 'sales_only' || !s.transaction_threshold) {
    exposure = salesPct; driver = 'sales'; met = salesMet;
  } else {
    const txnPct = transactions / s.transaction_threshold;
    const txnMet = s.transaction_comparison === 'gt' ? transactions > s.transaction_threshold : transactions >= s.transaction_threshold;
    if (s.logic === 'or') {
      driver = txnPct > salesPct ? 'transactions' : 'sales';
      exposure = Math.max(salesPct, txnPct);
      met = salesMet || txnMet;
    } else {
      driver = txnPct < salesPct ? 'transactions' : 'sales';
      exposure = Math.min(salesPct, txnPct);
      met = salesMet && txnMet;
    }
  }
  const band = met ? 'over' : exposure >= 0.7 ? 'near' : 'under';
  return { sales, transactions, exposure, driver, band };
}
function monthLabel(through, asOf) {
  const name = MONTH[+through.slice(5, 7) - 1];
  const isLast = through === asOf;
  const lastDay = monthEnd(through.slice(0, 7));
  return (isLast || through !== lastDay) ? `${name} ${+through.slice(8)}` : name;
}
function replayLabel(step, prev, asOf) {
  const when = monthLabel(step.through, asOf);
  if (step.wa.band === 'over' && (!prev || prev.wa.band !== 'over')) {
    return `${when}: Washington crosses its ${usd(byCode.WA.sales_threshold)} dollar line.`;
  }
  if (step.oh.band === 'over' && (!prev || prev.oh.band !== 'over')) {
    return `${when}: Ohio reaches ${byCode.OH.transaction_threshold} orders and goes over on order count.`;
  }
  if (!prev) {
    return `${when}: Washington is at ${usd(step.wa.sales)} (${pct(step.wa.exposure)} of its dollar line). Ohio has ${step.oh.transactions} of ${byCode.OH.transaction_threshold} orders.`;
  }
  if (step.last) {
    return `${when}: on this demo shop, sales are over the line for registering in Washington and Ohio.`;
  }
  const waBit = step.wa.band === 'over'
    ? `Washington is ${pct(step.wa.exposure)} of its dollar line`
    : `Washington is at ${usd(step.wa.sales)} (${pct(step.wa.exposure)} of its dollar line)`;
  const ohBit = step.oh.driver === 'transactions'
    ? `Ohio has ${step.oh.transactions} of ${byCode.OH.transaction_threshold} orders`
    : `Ohio is at ${usd(step.oh.sales)}`;
  return `${when}: ${waBit}. ${ohBit}.`;
}

function buildReplaySteps(allOrders, lastOut) {
  const waRes = lastOut.results.find(r => r.code === 'WA');
  const ohRes = lastOut.results.find(r => r.code === 'OH');
  const waOrders = allOrders.filter(o => o.state === 'WA' && !o.excluded && o.date >= waRes.window.start && o.date <= waRes.window.end);
  const ohOrders = allOrders.filter(o => o.state === 'OH' && !o.excluded && o.date >= ohRes.window.start && o.date <= ohRes.window.end);
  const months = [...new Set([...waOrders, ...ohOrders].map(o => o.date.slice(0, 7)))].sort();
  const cap = lastOut.summary.asOf;
  const steps = [];
  for (let i = 0; i < months.length; i++) {
    const through = monthEnd(months[i], cap);
    const wa = score(accumulate(waOrders, through).sales, accumulate(waOrders, through).transactions, byCode.WA);
    const ohAcc = accumulate(ohOrders, through);
    const oh = score(ohAcc.sales, ohAcc.transactions, byCode.OH);
    const step = { ms: i === 0 ? 0 : 850, through, wa, oh, last: i === months.length - 1 };
    step.label = replayLabel(step, steps[i - 1], cap);
    steps.push(step);
  }
  return steps;
}

const replaySteps = buildReplaySteps(orders, out);
const snap = {
  demo: true,
  kind: 'shopify',
  label: 'Shopify demo shop',
  file: 'samples/demo-shopify-orders.csv',
  out,
  replaySteps,
};
const dest = join(root, 'data/demo-shopify-view.json');
writeFileSync(dest, JSON.stringify(snap));
console.log('wrote', dest, 'bytes', Buffer.byteLength(JSON.stringify(snap)), 'asOf', out.summary.asOf, 'results', out.results.length, 'replaySteps', replaySteps.length, 'last', replaySteps.at(-1)?.label);
