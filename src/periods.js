// Measurement windows. All dates are "YYYY-MM-DD" strings; windows are inclusive.
const pad = n => String(n).padStart(2, '0');
const ymd = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
const lastDay = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate(); // m is 1-12
function addDays(s, n) {
  const d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
// Month arithmetic on (year, month 1-12).
function shiftMonth(y, m, delta) { const t = y * 12 + (m - 1) + delta; return [Math.floor(t / 12), (t % 12) + 1]; }

/**
 * @param {string} period measurement_period code from thresholds.json
 * @param {string} asOf "YYYY-MM-DD"
 * @param {{quarterStartMonth?: number}} [opts] NY sales-tax quarters start in March.
 * @returns {{start:string,end:string,label:string}[]} candidate windows; the state test is met if any is met.
 */
export function windowsFor(period, asOf, opts = {}) {
  const y = Number(asOf.slice(0, 4)), m = Number(asOf.slice(5, 7)), d = Number(asOf.slice(8, 10));
  const prior = { start: ymd(y - 1, 1, 1), end: ymd(y - 1, 12, 31), label: `calendar year ${y - 1}` };
  switch (period) {
    case 'current_or_prior_calendar_year':
      return [{ start: ymd(y, 1, 1), end: asOf, label: `calendar year ${y} to date` }, prior];
    case 'prior_calendar_year':
      return [prior];
    case 'trailing_12_months': {
      const start = addDays(ymd(y - 1, m, Math.min(d, lastDay(y - 1, m))), 1);
      return [{ start, end: asOf, label: '12 months ending on the as-of date' }];
    }
    case 'prior_12_full_calendar_months': {
      const [sy, sm] = shiftMonth(y, m, -12), [ey, em] = shiftMonth(y, m, -1);
      return [{ start: ymd(sy, sm, 1), end: ymd(ey, em, lastDay(ey, em)), label: '12 full calendar months before the as-of month' }];
    }
    case 'prior_4_completed_quarters': {
      const q0 = opts.quarterStartMonth ?? 1;
      // Start month of the quarter containing asOf.
      const offset = ((m - q0) % 3 + 3) % 3;
      const [qy, qm] = shiftMonth(y, m, -offset);
      const [sy, sm] = shiftMonth(qy, qm, -12), [ey, em] = shiftMonth(qy, qm, -1);
      return [{ start: ymd(sy, sm, 1), end: ymd(ey, em, lastDay(ey, em)), label: 'the four completed quarters before the as-of quarter' }];
    }
    case '12_months_ending_sep_30': {
      const endY = asOf >= ymd(y, 9, 30) ? y : y - 1;
      return [{ start: ymd(endY - 1, 10, 1), end: ymd(endY, 9, 30), label: `12 months ending 30 Sep ${endY}` }];
    }
    default:
      throw new Error(`Unknown measurement period: ${period}`);
  }
}
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** True when the window has already ended by the as-of date (a completed year or period). */
export function windowClosed(w, asOf) {
  return !!(w && asOf && w.end && asOf > w.end);
}

/** "Nov 13, 2026" — visitor-facing date, US order. */
export function prettyDate(iso) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso || '';
  return `${MON[+iso.slice(5, 7) - 1]} ${+iso.slice(8, 10)}, ${iso.slice(0, 4)}`;
}

function lastDayOfMonth(iso) {
  const y = +iso.slice(0, 4), m = +iso.slice(5, 7);
  return new Date(Date.UTC(y, m, 0)).getUTCDate() === +iso.slice(8, 10);
}

function monthYearOrDate(iso, isStart) {
  const mon = MON[+iso.slice(5, 7) - 1];
  const y = iso.slice(0, 4);
  const day = +iso.slice(8, 10);
  if (isStart && day === 1) return `${mon} ${y}`;
  if (!isStart && lastDayOfMonth(iso)) return `${mon} ${y}`;
  return `${mon} ${day}, ${y}`;
}

/**
 * Short visitor-facing window: "in 2025", "in 2026 so far", "Nov 2025–Oct 2026".
 * Use this instead of "current year" or "X to go" on a completed period.
 */
export function windowPhrase(w) {
  if (!w) return '';
  const cal = String(w.label || '').match(/^calendar year (\d{4})( to date)?$/);
  if (cal) return cal[2] ? `in ${cal[1]} so far` : `in ${cal[1]}`;
  if (w.start && w.end) {
    const a = monthYearOrDate(w.start, true);
    const b = monthYearOrDate(w.end, false);
    return a === b ? a : `${a}–${b}`;
  }
  return w.label || '';
}

export { addDays };
