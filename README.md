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

## Where to go next

- **Live demo:** [replay the made-up Shopify demo shop](https://aidvalor.github.io/nexus-checker/#replay).
- **Try your own case:** [drop in your Shopify or Etsy export](https://aidvalor.github.io/nexus-checker/). The file stays in your browser.
- **Method:** [how the checker decides if you're over a state's line](https://aidvalor.github.io/nexus-checker/method.html), in plain language.
- **Under the hood:** [how it reads your export, where the thresholds come from, tests and evals](docs/how-it-works.md).
- **Limits:** [what the checker does not cover](docs/how-it-works.md#limits).
