// Estimates only: pace projection and past-year crossings. Pure functions.
import { windowsFor, addDays } from './periods.js';

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_DAYS = 365.25 / 12;
const ROLLING = new Set(['trailing_12_months', 'prior_12_full_calendar_months', 'prior_4_completed_quarters', '12_months_ending_sep_30']);
export const MIN_MONTHS = 3;
export const HORIZON_MONTHS = 12;

const daysBetween = (a, b) => (Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000;
export function addMonths(ymd, n) {
  return addDays(ymd, Math.round(n * MONTH_DAYS));
}
export const monthYear = ymd => `${MON[Number(ymd.slice(5, 7)) - 1]} ${ymd.slice(0, 4)}`;

/** Months until `current` reaches `threshold` growing at `perMonth`; null if never. */
function monthsTo(current, threshold, perMonth) {
  if (current >= threshold) return 0;
  if (!(perMonth > 0)) return null;
  return (threshold - current) / perMonth;
}

/**
 * Trailing 3-month run-rate projection for one state.
 * @param {object} row thresholds.json row
 * @param {{date:string,net:number}[]} orders the orders that count in this state (all dates)
 * @param {string} asOf
 * @param {string|null} dataStart earliest order date across the files
 * @returns {{months:number, date:string, label:string, basis:string}|null}
 */
export function projectCrossing(row, orders, asOf, dataStart) {
  if (!dataStart || daysBetween(dataStart, asOf) < MIN_MONTHS * MONTH_DAYS - 3) return null;
  const recentStart = addDays(asOf, -Math.round(MIN_MONTHS * MONTH_DAYS) + 1);
  const recent = orders.filter(o => o.date >= recentStart && o.date <= asOf);
  const rate = { sales: recent.reduce((s, o) => s + o.net, 0) / MIN_MONTHS, transactions: recent.length / MIN_MONTHS };
  if (!(rate.sales > 0) && !(rate.transactions > 0)) return null;
  const tests = [['sales', row.sales_threshold]];
  if (row.transaction_threshold && row.logic !== 'sales_only') tests.push(['transactions', row.transaction_threshold]);
  const valueOf = (list, k) => (k === 'sales' ? list.reduce((s, o) => s + o.net, 0) : list.length);
  const y = Number(asOf.slice(0, 4));
  let rolling = ROLLING.has(row.measurement_period);
  let monthsFor;
  if (rolling) {
    // A rolling total grows by (recent pace − the window's average pace) each month.
    const w = windowsFor(row.measurement_period, asOf)[0];
    const end = w.end < asOf ? w.end : asOf;
    const inW = orders.filter(o => o.date >= addDays(end, -365) && o.date <= end);
    monthsFor = k => {
      const cur = valueOf(inW, k);
      const m = monthsTo(cur, k === 'sales' ? row.sales_threshold : row.transaction_threshold, rate[k] - cur / 12);
      return m;
    };
  } else {
    // Calendar-year tests: this year's running total, or a fresh total from next 1 Jan.
    const ytd = orders.filter(o => o.date >= `${y}-01-01` && o.date <= asOf);
    const left = (Date.parse(`${y}-12-31T00:00:00Z`) - Date.parse(asOf + 'T00:00:00Z')) / 86400000 / MONTH_DAYS;
    monthsFor = k => {
      const th = k === 'sales' ? row.sales_threshold : row.transaction_threshold;
      const m = monthsTo(valueOf(ytd, k), th, rate[k]);
      if (m != null && m <= left) return m;
      const next = monthsTo(0, th, rate[k]);
      return next == null ? null : left + next;
    };
  }
  const ms = tests.map(([k]) => monthsFor(k));
  let months;
  if (row.logic === 'and') months = ms.some(m => m == null) ? null : Math.max(...ms);
  else months = ms.filter(m => m != null).reduce((a, b) => Math.min(a, b), Infinity);
  if (months == null || !Number.isFinite(months) || months > HORIZON_MONTHS) return null;
  const n = Math.max(1, Math.round(months));
  const date = addMonths(asOf, months);
  return { months: n, date, label: monthYear(date), basis: 'last 3 months' };
}

/**
 * Calendar years before the as-of year in which the state's line was crossed.
 * Rolling-window states are approximated by calendar years.
 * @param {(row:any, orders:any[], window:any)=>{met:boolean}} evaluate
 */
export function pastCrossings(row, orders, asOf, evaluate) {
  const asY = Number(asOf.slice(0, 4));
  const years = [...new Set(orders.map(o => Number(o.date.slice(0, 4))))].filter(y => y < asY).sort();
  return years.filter(y => {
    const w = { start: `${y}-01-01`, end: `${y}-12-31`, label: `calendar year ${y}` };
    return evaluate(row, orders.filter(o => o.date >= w.start && o.date <= w.end), w).met;
  });
}
