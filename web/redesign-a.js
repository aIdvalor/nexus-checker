// Direction A only. Display-text polish on top of app.js (the single source of every result):
// card title (Example shop / Your file), headline and coverage for "nothing crossed", softer back-tax wording,
// a link from the "Close:" line to the full list. Reads the DOM and one render event. Sends nothing anywhere.
const $ = id => document.getElementById(id);
const NONE = 'No state thresholds crossed in this file.';
const watch = (node, fn, opts = { childList: true, characterData: true, subtree: true }) => { if (node) { new MutationObserver(fn).observe(node, opts); fn(); } };

// 1) Card title follows the eyebrow that app.js sets on every paint.
function title() {
  const t = ($('eyebrow').textContent || '').trim();
  const own = /^Your file/i.test(t), shared = /shared/i.test(t);
  $('card-title').textContent = own ? (/^Your files/i.test(t) ? 'Your files' : 'Your file') : shared ? 'Shared summary' : 'Example shop';
  $('card-replay').hidden = own;
  $('coverage').hidden = !own || !$('coverage').textContent;
}
watch($('eyebrow'), title);

// 2) Headline: say what was checked, not "all clear".
function headline() {
  const h = $('headline'); if (h.textContent.trim() === 'Not over the line in any state yet.') h.textContent = NONE;
}
watch($('headline'), headline);

// 3) Back-tax wording, in the card, the share card and the per-state rows.
const SOFT = [[/Ask your accountant about back tax/g, 'Worth asking a tax pro about earlier periods'], [/ask your accountant about back tax/g, 'worth asking a tax pro about earlier periods']];
function soften(root) {
  if (!root) return;
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) { let t = n.nodeValue; for (const [re, to] of SOFT) t = t.replace(re, to); if (t !== n.nodeValue) n.nodeValue = t; }
}
for (const id of ['result-past', 'summary-past', 'bars', 'registered-list']) watch($(id), () => soften($(id)));

// 4) "Close: Georgia (90% in 2025)" links to the full list.
function linkClose() {
  const s = $('subhead'); if (s.querySelector('a')) return;
  const m = /^(Close(?:st)?: )([A-Z][A-Za-z .]+?)( \(| at )(.*)$/.exec(s.textContent);
  if (!m) return;
  const a = document.createElement('a'); a.href = '#bars'; a.textContent = m[2]; a.setAttribute('aria-label', `${m[2]}: see every state`);
  s.replaceChildren(m[1], a, m[3] + m[4]);
}
watch($('subhead'), linkClose);

// 5) What the file covered, beside the headline, so a partial export is not read as an all-clear.
document.addEventListener('nx:painted', ev => {
  const { isDemo, files } = ev.detail, c = $('coverage');
  if (isDemo || !files.length) { c.textContent = ''; c.hidden = true; return; }
  if (!files.some(f => f.orders > 0)) { // header row only: say so, instead of an all-clear
    $('headline').textContent = 'No orders found in this file.'; $('subhead').textContent = 'Check that you exported orders (not products or customers), then add the file again.';
    c.textContent = `Read ${files.map(f => (f.format === 'etsy' ? 'Etsy' : 'Shopify')).join(' and ')} headers and 0 orders.`; c.hidden = false; return;
  }
  const bits = files.map(f => `${f.format === 'etsy' ? 'Etsy' : 'Shopify'}, ${f.orders.toLocaleString()} order${f.orders === 1 ? '' : 's'}${f.range ? `, ${f.range}` : ''}`);
  c.textContent = `Covers ${bits.join(' and ')}. Only the orders in ${files.length > 1 ? 'these files' : 'this file'} are counted, so a partial export can miss sales.`;
  c.hidden = false;
});
