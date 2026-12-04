# Publish checklist

Do not create a remote, push, or enable Pages until Vladyslav says yes in his own words. An agent's relay is not approval.

## Suggested public shape

- GitHub repo: `aIdvalor/nexus-checker` (matches the local folder and the other short product names).
- GitHub Pages: deploy from `main`, site root (`/`), at `https://aidvalor.github.io/nexus-checker/`.
- No server is required. The promise is that the file never leaves the device; keep it a static Pages site.
- Fast-forward only. Never force-push. If a stale `GITHUB_TOKEN` is set in the environment, push with `env -u GITHUB_TOKEN git push`.

## Scrub before the first public commit

- **Leave out `docs/private/`.** It holds a pricing plan and an interview-angle note. The tree already calls this out in the README; drop the folder (or keep it out of the public history) before any push.
  - [x] `scripts/export-public.sh [OUT]` builds a clean copy of HEAD without `docs/private/`. Publish from a fresh repo initialised in that folder so private files are not in the public history. It never touches remotes.
- **Samples are synthetic.** `samples/demo-*.csv` are made-up shops, not real sellers or buyers. Re-read them once before publishing.
- **No keys or tokens** belong in this repo. The public demo must never call a model or any outside service. The home and method pages already ship a CSP with `connect-src 'self'`. Official state source links are user-clicked navigations, not background fetches.
- **Names and claims.** Do not add employer names except a single career line, if any. Do not claim experience in ads, payments, or developer tools. Do not name Index retailers.
- [x] `LICENSE` (MIT) added 2026-11-20, matching package.json.
- [x] Generated state FAQ pages now carry the same CSP meta as `index.html` (2026-11-20).

## After a yes, and after the first push

- Confirm the Pages build and that `/` shows the Shopify demo result without a click.
- Confirm `npm test` and `npm run test:e2e` still pass against the published tree.
- Only then is it a candidate for the GitHub profile gallery; until it is public, Fieldframe keeps that pin slot.
