# Sales-tax nexus checker

**The problem:** Nothing sobers up a fast-growing Shopify or Etsy store quite like an unexpected multi-state sales-tax letter. Once your orders into a state cross its line, you may owe sales tax there even if you've never set foot in the state—and most small sellers only find out after the bill has grown teeth.

**The analogy:** It's a **dashboard fuel gauge for every state you ship to**—showing which states are safely green, which ones are creeping toward the line, and which ones you've already crossed, long before a tax notice lands in your mailbox.

**What this is & why it's exciting:** Drop in your store's order file and see your whole U.S. map in seconds—right in your browser, with nothing uploaded.

As of 13 November 2026, the made-up Shopify demo shop is over the line in 2 of the 45 states and DC checked: Washington and Ohio. Not tax or legal advice.

![Replay of the made-up Shopify demo shop: 2026 orders add up month by month toward Washington's dollar line and Ohio's order-count line, ending over the line in both. Synthetic example; the page does not call a model.](assets/demo-replay.gif)

**[Replay the demo](https://aidvalor.github.io/nexus-checker/#replay)** · **[Try your own case](https://aidvalor.github.io/nexus-checker/)** (your file stays in the browser; the page does not call a model)

A free, no-signup tool for small online sellers. Drop in one or more Shopify or Etsy order exports and see, state by state, how close you are to each state's published **economic-nexus** line: the sales or order count above which a remote seller generally has to register and collect sales tax.

**Not tax or legal advice.** It shows exposure against published thresholds and nothing else. It is not a filing product, does not calculate tax owed, and does not cover physical presence.

**Your orders stay in your browser.** There is no server, no account and no model call. The page reads the file locally. Besides the page's own files, it sends only anonymous visit-and-click counts to PostHog, never your files or what's in them.

## Why

Since *South Dakota v. Wayfair* (2018), every state with a sales tax has an economic-nexus rule, and they differ: dollar line only, dollars *or* orders, dollars *and* orders (Connecticut, New York), different measurement windows, and different treatment of marketplace sales. Small sellers mostly find out where they stand from a sales call, a trial that wants a store connection, or a questionnaire. This tool answers one question from a file they already have: *where am I under, near, or over the line?*

## How it works

1. **Parse** (`src/parse.js`). Detects a Shopify orders export or an Etsy sold-orders export from its columns. Shopify's one-row-per-line-item layout is folded into one order per `Name`.
   - Sales = order total minus sales tax charged (shipping in, discounts out).
   - Refunds come off at their pre-tax share. Shopify: `Refunded Amount`. Etsy: `Order Total − Adjusted Order Total`.
   - New: an import check line (orders read, duplicates dropped, missing ship-to state, refunds netted), refunds netted from dollars while a fully refunded order still counts as one transaction, an estimated pace projection from the last 3 months, an "I'm registered here" toggle kept in this browser's localStorage only, and a calm flag for lines crossed in earlier calendar years.
   - Voided orders, and orders cancelled *and* refunded, are dropped. Etsy `Canceled` orders are dropped. A fully refunded order still counts as one transaction (conservative).
   - States are normalised from codes, names, odd casing and D.C. spellings. Territories, military mail, non-US and unreadable states are reported, not scored.
   - Etsy orders are marketplace sales. A Shopify orders export with no `Source` (or channel) column is treated as the merchant's own store, so its orders are direct sales. When that column is present, Shopify orders are marketplace sales when the value is an Amazon, eBay, Walmart, Etsy or TikTok channel. If the column is present but blank, and that would change a state's result, the state is shown at the count-everywhere figure with a "may include marketplace sales" note, not as a 0% verdict.
2. **Measure** (`src/periods.js`). Builds each state's window from an as-of date: current-or-prior calendar year, prior calendar year, trailing 12 months, 12 full calendar months, the last four completed quarters (New York's quarters start in March), or Connecticut's 12 months ending 30 September.
3. **Compare** (`src/nexus.js`). Per state: sales ÷ dollar line and orders ÷ transaction line, combined by the state's rule (`or` → the higher, `and` → the lower), with "more than" vs "at least" respected. Bands: **over** (met), **near** (≥ 70%), **under**.
4. **Show** (`index.html`, `web/`). First visit opens on the Shopify demo shop, already computed, using each state's published rule on whether marketplace-facilitated sales count toward the seller's own threshold. The headline is cautious, in plain language, and labelled Demo data, with Not tax or legal advice next to it: sales are over the line for registering in Washington and Ohio. The same first screen shows an estimated pace for Texas (under the line now, on pace to cross) and a calm past-year flag on California (crossed in 2024). After a result is in, a one-headline summary card can be shared as a URL-hash link (state codes, percentages and status only; dollar and order counts stay off unless the visitor ticks a box; invoice rows, names and emails are never included), printed or saved as PDF, or reported through an optional public GitHub issue form. The form is opened by the visitor; nothing is sent automatically, a human reads each issue, and the copy asks for made-up details only. A 'Choose your Shopify or Etsy export' button sits under the answer, with 'stays on this device' as the supporting line. As-of date, marketplace treatment and threshold-check dates sit behind Details. A compact over/near/under tally and a line with the number of jurisdictions checked come next, then the bar chart: each row has a text status (Over, Near, Under), the unit next to each percentage so a dollar test cannot be mistaken for an order-count test, the state's published rule, a source link and the date it was checked, and a labelled 100% mark. On small screens each row stacks name and status, then the bar, then the amount. If a file cannot tell direct sales from marketplace sales and that would change a state's result, that state is shown at the count-everywhere figure with a note that it may include marketplace sales, not as a bold 0%. States with no sales tax (Alaska, Delaware, Montana, New Hampshire, Oregon) appear in a quiet section below the chart for bookkeeping, with sales and order counts, and are never alerted or counted in the over/near/under tally. A short click-to-play replay (`web/demo-kit.js` v0.1.0) adds the demo shop's 2026 orders up month by month toward Washington's dollar line and Ohio's order-count line. Then the per-state table, what was left out, the method, and sources, each behind a disclosure, and finally the full upload form (which can still switch to the conservative 'count marketplace sales everywhere' mode). You can add more than one export (Shopify plus Etsy, for example); each file keeps its own channel rules and the totals are combined by state. `method.html` is the standalone method page. The page never calls a model; a `Content-Security-Policy` with `connect-src 'self'` blocks outside fetches.

Required columns:

| Export | Required | Used if present |
| --- | --- | --- |
| Shopify orders | Name, Financial Status, Created at, Total, Taxes, Shipping Province, Shipping Country | Refunded Amount, Cancelled at, Source, Billing Province/Country |
| Etsy sold orders | Sale Date, Order ID, Ship State, Ship Country, Order Total, Sales Tax | Status, Adjusted Order Total |

## Data sourcing and dating policy

`data/thresholds.json` is the product. It is built by `scripts/build_thresholds.py` and has 51 rows (50 states and D.C.): **46 verified, 0 needs review, 5 with no state sales tax** (Alaska, Delaware, Montana, New Hampshire, Oregon; Alaska's local remote-seller rule is noted but not scored).

Each taxing row has the dollar line and comparison, the transaction line and comparison, `and`/`or` logic, the measurement period, which sales count (gross, retail or taxable), whether marketplace sales count, an official source URL, a dated secondary source, `last_verified`, `status` and any open questions.

- **Verified** means three things held on the `last_verified` date (2026-11-14). The official state page was fetched (`scripts/probe_sources.py`, which respects robots.txt) and contains the dollar threshold. The rule matches a dated secondary compilation (Sales Tax Institute's chart, as of 2026-08-01). And no open question is recorded for the row.
- **Needs review** means one of those failed. Those rows are still shown, labelled, with the secondary-source numbers, and every one lists its open question. A 2026-11-14 official-source pass resolved the previous ten review flags.
- The automated check confirms the dollar figure is on the page; it does not prove every field on the row. The full manual read of each page is part of the quarterly review.
- Recent changes reflected: Illinois dropped its 200-transaction test (2026-01-01), Kentucky repealed its 200-transaction test (2026-08-01), Utah (2025-07-01), Alaska's remote-seller code (2025-01-01).
- **Re-verify quarterly.** An undated or stale table is worse than none; the date is shown in the UI and on every state page.

## Run it

```bash
npm test                 # 71 unit tests: threshold-table guards, 36 eval cases over 32 fixture CSVs, refund/import/pace/past-year insights, marketplace / no-tax cases, multi-file merge / dedupe, the Shopify demo's Texas pace + 2024 California flag, and share-summary encode/decode privacy tests
npm run test:e2e         # Playwright no-network check (180 existing checks plus share/hash/axe checks at 390px and 1280px)
python3 -m http.server 8080   # then open http://localhost:8080 — the Shopify demo shop result is already on the first screen
npm run pages            # regenerate per-state FAQ pages (default sample: TX CA NY CO PA TN LA FL IL GA)
npm run data             # rebuild data/thresholds.json from the table + source-check results
```

Unit tests need only Node 20+ (`node:test`) and Python 3 for the data scripts. The e2e test needs `tests/e2e` (`npm install` there) and Chrome. The page needs a static server only because browsers block ES modules on `file://`. This repo is local-only until there is an explicit yes to publish; see `docs/PUBLISH-CHECKLIST.md`.

## Evals

`tests/fixtures/` holds 32 small CSVs in both formats; `tests/cases.json` holds the hand-worked expected result and the reason for each of the 36 cases. They cover: `or` rules tripped on order count alone, `and` rules (Connecticut near on orders despite 150% of dollars; New York at exactly 100 orders), marketplace sales under both settings (including Louisiana and Pennsylvania exclusions), partial, full, voided and parenthetical refunds, Etsy adjusted totals, multi-line Shopify orders, ship-to state only (billing is never used), state-name variants, territories and non-US rows, every window type and its boundary day (including Texas's 12 full calendar months, and current-vs-prior calendar years), the 70% near band, "more than" vs "at least" at exactly the line, no-sales-tax states, empty and unrecognised files, unreadable dates, a UTF-8 BOM with quoted fields, the default as-of date, a Shopify file with no Source column (Georgia near at 98% under both modes), an Etsy file, an ambiguous file with a blank Source column, and no-sales-tax states listed but not scored. Changing one rule in the table (for example Connecticut to `or`) fails the suite.

## Limits

- Economic nexus only. Physical presence (inventory, including marketplace warehouses, staff, events) creates nexus at any volume and is not visible in an order file.
- Counts all sales. Several states count only retail or only taxable sales, and the tool cannot tell taxable from exempt items, so it can overstate exposure. Washington counts all gross receipts, which can understate it for sellers with non-retail income.
- No local or home-rule rules (Colorado home-rule cities, Alaska boroughs, Louisiana parishes).
- No registration dates, lookback or amounts owed. "Over" means *look into it*, not *you owe*.
- Two export formats. Other platforms need a column mapping (planned).
- Alabama's "specified activities" condition is not modelled.

## Layout

```
index.html, web/          static UI (no framework, no build); web/demo-kit.js is vendored
src/                      pure modules: csv, states, parse, periods, nexus, files, pace, share
data/thresholds.json      threshold table (generated)
scripts/                  data build, source probe, fixture and sample generators, page generator
tests/                    node:test suites, fixtures and expected cases
samples/                  synthetic demo exports (no real sellers or buyers)
method.html               method: sourcing, gt/gte, windows, marketplace rules, limits
pages/                    generated per-state FAQ pages (sample of 10 states)
docs/screenshots/         UI captures
docs/private/             planning notes (pricing, interview angle); keep out of any public push
docs/PUBLISH-CHECKLIST.md what to scrub and how to host, when there is a yes to publish
```
