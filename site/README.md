# kembar landing page

Static page for `kembar`, the desktop editor, two locales (English at `/`, Indonesian at `/id/`),
with an early-access WhatsApp group link. The static pages use the billing API for pricing, accounts and available installers.

Contract: `../docs/SPEC.md`.
Brand assets and rules: `../brand/README.md`.

## What the page says

The page sells one product, not a repository:

- **Product.** One long take in. It removes the retakes, captions one word at a time, and puts the
  real page on screen at the word that names it.
- **Buyer.** Solo talking-head creators who post weekly and already pay for something.
- **Status.** Early access opens in batches. The current price and capacity come from
  `/v1/pricing`. Only `can_buy: true` shows the public checkout link.
- **Installers.** The first release targets Apple Silicon on macOS 15 or later.
  Windows 11 x64 follows separately. Each download link requires a corresponding
  entry from `/v1/releases`. Visitors can join the waitlist while access is closed.
- **Trial.** One free export without a watermark. The user connects their own API
  or coding agent. Provider charges can apply during the trial.

Run `node scripts/test-release-pages.mjs` from the repository root with billing's
development dependencies and Playwright Chromium installed. The browser test uses
local fixtures for pricing and installers. Run `node scripts/test-analytics.mjs`
to check the landing page measurement controls.

## Interactive comparison

The hero compares `kembar-raw.mp4` (70.8 s, left) and `kembar-edit.mp4` (34 s, right).
The first view uses stills. At 680 CSS pixels and below, the interactive hero opens
on the edit alone. Raw, Compare and Edit select the view; Reset restores the edit.
Switching out of single-track playback restores stills. In Compare, the divider
is draggable and Play starts both silent videos at normal speed, with the
edit driving the clock. The same elapsed time can show different speech after cuts.
Move the divider all the way to either side before pressing Play to watch that video
alone, including the full raw take. During two-track playback, dragging the tear
preserves the time and play/pause state. The edit still drives the strip and its
preview, even when the raw side fills the screen. Moving the divider in single-track
mode returns to stills. Reset restores the original split and highlight.

Hover or scrub the strip to inspect a thumbnail and timecode. Keyboard users can
focus either range, use the arrows or Home/End and dismiss the preview with Escape.
Check that a vertical touch scroll leaves the comparison unchanged. With reduced
motion enabled the opening and section transitions are skipped; Play still works.

The background is a local WebP resize of the cloud layer referenced by `sky-tear.html`.
Check rights for that illustration before publishing. The Cut example shows the
repeated phrase around 25.29 s and the pause from 26.03 to 27.07 s. Style illustrates
three references with frames from one video. The approval choices only affect this
demo. The Visuals timeline runs once when selected, unless the
visitor requests less motion. Without JS, both prints, all four feature sections,
the still examples, FAQ and the WhatsApp group link are available.

The static pages no longer load the optional glass bundles in `assets/glass/`.
No build is required. Check the English and Indonesian pages at desktop and phone
widths, test both sliders with arrows and Home/End, and confirm the WhatsApp link opens
`https://chat.whatsapp.com/FOxcIVLGKVr0ABbTK3qUU3` in the same tab.

## Where the images come from

The source files are `kembar-master-cf8b903a (2).mp4` (edit) and `2026-11-20 13-31-53.mp4`
(raw). Both web copies run at 30 fps, H.264, with faststart and no audio. The edit is
576×1024 and the raw copy is 450×800. The player loads the selected files as blobs
on first play so seeking works even without byte ranges. `assets/site.js` lists the eleven still times.
Use the same order for `kembar-highlights.jpg`. Sample 25 evenly spaced frames per
video for the playback strips. Scale the original edit to 720×1280 and crop `720:450:0:132` for the three cards
at 6, 16 and 26 seconds, and for `kembar-timeline.mp4` from 13.9 to 18.1 seconds.

Regenerate the share cards from the repository root:

```
python3 scripts/make-share-cards.py
```

The cards are brand cards, not frames from the edit (a busy frame reads as noise at WhatsApp's
square thumbnail). Everything that has to survive the centre 630px square crop sits inside it; the
twin-frame outlines on the sides get cropped harmlessly. `scripts/make-share-cards.py` renders an
HTML card with headless Chrome at 2x and downsizes it to 1200×630 JPEG. It needs Chrome and Pillow,
and writes `site/assets/og-card.jpg` (EN) and `site/assets/og-card-id.jpg` (ID).

If an already-shared card changes, give the new file a new name and update `og:image` and
`twitter:image` in both pages: social platforms cache by URL and keep showing the old image when
the filename stays the same.

## Deploy

The page is a Cloudflare **Worker** named `kembar`, connected to `Bryyzxm/kembar-site`, serving
`site/` as static assets at `https://kembar.web.id`. Push to `main` and the Worker builds; `_headers`
is read from this folder.

Still open:

- **`http://` does not redirect to `https://`.** Turn on Always Use HTTPS in SSL/TLS, Edge Certificates.
- **`www.kembar.web.id` does not resolve.** Add it as a second custom domain on the Worker, then a
  301 redirect rule from `www` to the apex.
- **The WhatsApp group link is not clicked on the live page yet.** Open the page, tap the button, and
  confirm the group opens.

Both pages link to `https://chat.whatsapp.com/FOxcIVLGKVr0ABbTK3qUU3` with no `target="_blank"`, so
the phone opens the WhatsApp app directly when it is installed and a desktop browser offers WhatsApp
Desktop or WhatsApp Web. Change the invite link in both pages if the group changes. When optional
measurement is enabled on a build, a click on `.join-whatsapp` is sent to the relay as the `submit`
event, with the UTM or referrer channel. Never collect email addresses on the page anymore.

Canonical, `hreflang`, `og:url`, `og:image`, `sitemap.xml` and `robots.txt` all use
`https://kembar.web.id`.

## How the languages work

`/` is English and carries a small script: if the browser's first language is Indonesian and the
visitor has never chosen a language, it sends them to `/id/`. `/id/` never redirects, so it stays
linkable and indexable, and the `English` / `Bahasa Indonesia` links write a `kembar_lang` cookie
that stops the redirect from overriding a deliberate choice.
