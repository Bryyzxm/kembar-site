# Agent rules for kembar-site

Production `https://kembar.web.id` is a live Cloudflare zone with Cloudflare Web Analytics enabled.
Every normal browser load there counts as a real visit/page view. Agents testing the site must not
pollute those numbers.

- Prefer a local preview (`python3 -m http.server 8765 --directory site` or the existing
  `http://127.0.0.1:8765` server) or the Worker's `https://kembar.bryyzxm.workers.dev/` URL. The
  workers.dev URL serves the same deployment and is outside the `kembar.web.id` analytics zone.
- If a test must load the production domain in a browser, open
  `https://kembar.web.id/?kembar_test=1` (or `/id/?kembar_test=1`). The page sets a persistent
  `kembar_test=1` cookie in that browser profile and blocks Cloudflare's Web Analytics beacon on
  every later load from that profile too.
- Agent browsers (BrowserOS neo/BrowserClaw, OpenCode's browser, Playwright/headless Chrome) are
  already detected or opted out by the site guard. Do not clear that cookie to "test the real
  visitor path".
- `curl` checks do not execute JavaScript, so they do not create Web Analytics visits, but keep
  them minimal because they still count as zone requests. Verification of deployed content should
  use `https://kembar.bryyzxm.workers.dev/` or include `?kembar_test=1` on the production domain.

The guard lives in the inline `<script>` at the top of `site/index.html` and `site/id/index.html`.
Keep it in both pages. Real visitors (no `kembar_test` cookie/query, not automation) are left alone
and still load Cloudflare's automatic beacon normally.
