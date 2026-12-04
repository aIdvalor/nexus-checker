// Generates per-state FAQ pages from data/thresholds.json. Usage: node scripts/build-pages.mjs [CODE ...]
// Default: a small sample set. Pages are static HTML with FAQPage structured data.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
const table = JSON.parse(readFileSync(new URL('../data/thresholds.json', import.meta.url)));
const codes = process.argv.slice(2).length ? process.argv.slice(2) : ['TX', 'CA', 'NY', 'CO', 'PA', 'TN', 'LA', 'FL', 'IL', 'GA'];
const usd = n => n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const slug = s => s.toLowerCase().replace(/[^a-z]+/g, '-');
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const PERIOD = {
  current_or_prior_calendar_year: 'the current calendar year or the previous calendar year',
  prior_calendar_year: 'the previous calendar year',
  trailing_12_months: 'the previous 12 months',
  prior_12_full_calendar_months: 'the preceding twelve calendar months',
  prior_4_completed_quarters: 'the four most recently completed quarters',
  '12_months_ending_sep_30': 'the 12-month period ending on 30 September',
};
const BASIS = { gross: 'gross sales (taxable and exempt)', retail: 'retail sales (not sales for resale)', taxable: 'taxable sales only' };

function rule(s) {
  const dollars = `${s.sales_comparison === 'gt' ? 'more than' : ''} ${usd(s.sales_threshold)} in sales`.trim();
  if (s.logic === 'sales_only') return dollars;
  const txns = `${s.transaction_comparison === 'gt' ? 'more than' : ''} ${s.transaction_threshold}${s.transaction_comparison === 'gte' ? ' or more' : ''} separate transactions`.trim();
  return s.logic === 'and' ? `${dollars} and ${txns}` : `${dollars}, or ${txns}`;
}

function faqs(s) {
  const out = [
    [`What is the economic nexus threshold in ${s.name}?`,
     `A remote seller has economic nexus in ${s.name} with ${rule(s)} into the state, measured over ${PERIOD[s.measurement_period]}. ${s.logic === 'and' ? 'Both tests must be met.' : s.logic === 'or' ? 'Meeting either test is enough.' : `${s.name} has no transaction-count test.`}`],
    [`Do marketplace sales count toward the ${s.name} threshold?`,
     `${s.marketplace_note} Even where they do not count, the marketplace generally collects and remits the tax on those orders itself.`],
    [`Which sales count?`, `${s.name} counts ${BASIS[s.includable_sales]}. ${s.notes || ''}`.trim()],
    [`Does crossing the threshold mean I owe ${s.name} sales tax?`,
     `Crossing the line generally means you need to register and start collecting on future sales. When, and how far back, depends on ${s.name}'s rules. Physical presence (inventory, employees, events) can create an obligation at any sales level. This page is not tax or legal advice; check with the ${s.name} tax agency or a tax professional.`],
    [`How can I check my own sales against this line?`,
     `Export your orders from Shopify or Etsy and open them in the free checker. It runs in your browser and does not upload your file.`],
  ];
  return out;
}

function page(s) {
  const q = faqs(s);
  const ld = { '@context': 'https://schema.org', '@type': 'FAQPage', dateModified: s.last_verified,
    mainEntity: q.map(([n, a]) => ({ '@type': 'Question', name: n, acceptedAnswer: { '@type': 'Answer', text: a } })) };
  const review = s.status === 'needs_review'
    ? `<p class="notice notice-advice"><strong>Needs review.</strong> We could not fully confirm this row on the official page on ${s.last_verified}: ${esc(s.open_questions.join(' '))}</p>` : '';
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; connect-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(s.name)} economic nexus threshold for online sellers (checked ${s.last_verified})</title>
<meta name="description" content="${esc(`${s.name}: ${rule(s)}, measured over ${PERIOD[s.measurement_period]}. Marketplace rules, sources and a free in-browser checker.`)}">
<link rel="canonical" href="./${slug(s.name)}.html">
<link rel="stylesheet" href="../web/style.css">
<script type="application/ld+json">${JSON.stringify(ld)}</script>
</head>
<body>
<header class="wrap">
  <div class="topbar">
    <a class="brand" href="../index.html">Sales-tax nexus checker</a>
    <nav aria-label="Site">
      <a href="../index.html">Checker</a>
      <a href="../method.html">How it works</a>
    </nav>
  </div>
  <p class="eyebrow">States / ${esc(s.name)}</p>
  <h1>${esc(s.name)} economic nexus threshold</h1>
  <p class="lede">${esc(rule(s))}, measured over ${PERIOD[s.measurement_period]}.</p>
  <p class="notice notice-advice"><strong>Not tax or legal advice.</strong> Published economic-nexus line only. Physical presence and local rules are not covered.</p>
  ${review}
</header>
<main class="wrap">
  <section class="block" style="padding:4px 18px 10px">
    <dl class="prose">
      <dt><strong>Sales line</strong></dt><dd>${s.sales_comparison === 'gt' ? 'More than ' : ''}${usd(s.sales_threshold)}${s.sales_comparison === 'gte' ? ' or more' : ''}</dd>
      <dt><strong>Transaction line</strong></dt><dd>${s.transaction_threshold ? `${s.transaction_comparison === 'gt' ? 'More than ' : ''}${s.transaction_threshold}${s.transaction_comparison === 'gte' ? ' or more' : ''} (${s.logic === 'and' ? 'both lines must be met' : 'either line is enough'})` : 'None'}</dd>
      <dt><strong>Measured over</strong></dt><dd>${PERIOD[s.measurement_period]}</dd>
      <dt><strong>Marketplace sales</strong></dt><dd>${s.marketplace_sales_counted ? 'Count toward the line' : 'Do not count toward the seller\'s own line'}</dd>
    </dl>
  </section>
  ${q.map(([n, a]) => `<section class="prose"><h2>${esc(n)}</h2><p>${esc(a)}</p></section>`).join('\n  ')}
  <p><a class="btn btn-primary" href="../index.html">Check your ${esc(s.name)} exposure free</a></p>
  <section class="prose">
    <h2>Sources</h2>
    <ul>
      <li><a href="${esc(s.source_url)}" rel="noopener">${esc(s.name)} official guidance</a> (checked ${s.last_verified})</li>
      <li><a href="${esc(s.secondary_source.url)}" rel="noopener">${esc(s.secondary_source.name)}</a></li>
    </ul>
  </section>
</main>
<footer class="wrap foot"><div class="foot-row"><p>Not tax or legal advice. Last checked ${s.last_verified}. Thresholds change; if this date is old, check the source.</p><nav aria-label="Footer"><a href="../index.html">Checker</a> <a href="../method.html">How it works</a></nav></div></footer>
</body>
</html>
`;
}
mkdirSync(new URL('../pages/', import.meta.url), { recursive: true });
for (const code of codes) {
  const s = table.states.find(r => r.code === code);
  if (!s || !s.has_sales_tax) { console.error(`skip ${code}: no sales-tax row`); continue; }
  const f = new URL(`../pages/${slug(s.name)}.html`, import.meta.url);
  writeFileSync(f, page(s));
  console.log('wrote', f.pathname);
}
