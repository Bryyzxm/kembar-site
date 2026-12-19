# kembar landing page

Static page for `kembar`, the hosted editor, two locales (English at `/`, Indonesian at `/id/`),
with an early-access form. No build step, no framework, no server.

Contract: `../docs/SPEC.md`.
Brand assets and rules: `../brand/README.md`.

## What the page says

The page sells one product, not a repository:

- **Product.** One long take in. It removes the retakes, captions one word at a time, and puts the
  real page on screen at the word that names it.
- **Buyer.** Solo talking-head creators who post weekly and already pay for something.
- **Status.** Early access, opened in small groups. No price is shown and there is no checkout, so
  the page cannot promise either.
- **No open-source copy.** There is no mention of a local install, a licence, a terminal or a
  coding agent. Those belong to the repository's README, not this page.

## Interactive comparison

The hero compares two excerpts from the same project. `assets/site.js` also maps the
comparison and highlights ranges to eleven stills; their timecodes refer to the raw or
rendered source, not the montage. The initial comparison does not load video. Play
starts two muted excerpts: `raw-excerpt.mp4` (7.60–20.30 s in the original take) and `hero.mp4`
(the five highlights below). These show different moments in the same project:
the unbroken false start and retake on the left, edited highlights on the right.
The rail then seeks within the 12.7 s montage. Moving the paper edge returns to stills.
The 53.5 s / 33.9 s labels describe the complete take and cut (`paper-edit.md`).
`review.json` records approval of cut 1 and edit 3.

The background is a local WebP resize of the cloud layer referenced by `sky-tear.html`.
Check rights for that illustration before publishing. The editorial examples are
separate from that backdrop: the paper edit supplies the false start at 7.60 s and
the gap from 10.36 to 12.36 s. Style illustrates three references with frames from
one video and properties of the 50/50 profile in `style.json`. The approval choices
only affect this demo. The Visuals counter runs once when selected, unless the
visitor requests less motion. Without JS, both prints, all four feature sections,
the still examples, FAQ and native form are available.

The static pages no longer load the optional glass bundles in `assets/glass/`.
No build is required. Check the English and Indonesian pages at desktop and phone
widths, test both sliders with arrows and Home/End, and check that an invalid email
stays on the page. Avoid sending test addresses to the live list.

## Where the images come from

Every proof frame is a frame from one real edit made by the editor:

`/Users/bryyzxm/video_edit/edits/video-20261115-110838-2`

The edit is a 50/50 split, 9:16, 34 seconds, rendered from `render-normalized.mp4`. The take it came
from is `.source-cfr.mp4` in the same folder. The UI around the frames demonstrates editor states; the frames themselves are real.

Regenerate with `ffmpeg` (the frame times are chosen for the card each one shows):

```
E=/Users/bryyzxm/video_edit/edits/video-20261115-110838-2

# the hero video: five moments, hard cut, no audio, 640x1138, about 950 KB
ffmpeg -i $E/render-normalized.mp4 -filter_complex "\
[0:v]trim=14.9:18.2,setpts=PTS-STARTPTS,scale=640:-2,fps=30[a];\
[0:v]trim=0.9:4.2,setpts=PTS-STARTPTS,scale=640:-2,fps=30[b];\
[0:v]trim=7.9:9.6,setpts=PTS-STARTPTS,scale=640:-2,fps=30[c];\
[0:v]trim=22.2:24.6,setpts=PTS-STARTPTS,scale=640:-2,fps=30[d];\
[0:v]trim=29.6:31.6,setpts=PTS-STARTPTS,scale=640:-2,fps=30[e];\
[a][b][c][d][e]concat=n=5:v=1:a=0[out]" -map "[out]" \
  -c:v libx264 -profile:v main -pix_fmt yuv420p -crf 30 -preset slow -movflags +faststart -an hero.mp4

# the poster is the first frame of that video, so playback starts without a jump
ffmpeg -i hero.mp4 -frames:v 1 -q:v 5 hero.jpg

# share cards: the brand card, not a frame from the edit (a busy frame reads as
# noise at WhatsApp's square thumbnail). Content stays inside the centre 630px
# square, because WhatsApp crops the 1200x630 image to that square.
magick -background none assets/lockup-light.svg -resize 560x /tmp/lockup560.png
python3 - <<'PY'
from PIL import Image, ImageDraw, ImageFont
BG, INK = (247, 245, 240), (7, 26, 36)
lockup = Image.open('/tmp/lockup560.png').convert('RGBA')
font = ImageFont.truetype('/System/Library/Fonts/Helvetica.ttc', 32, index=0)
def card(tagline, out):
    img = Image.new('RGB', (1200, 630), BG)
    lw, lh = lockup.size
    x, y = (1200 - lw) // 2, 240
    img.paste(lockup, (x, y), lockup)
    d = ImageDraw.Draw(img)
    bb = d.textbbox((0, 0), tagline, font=font)
    d.text(((1200 - (bb[2] - bb[0])) / 2 - bb[0], y + lh + 50), tagline, font=font, fill=INK)
    img.save(out, quality=92, optimize=True)
card('The edit that looks like you.', 'assets/og.jpg')
card('Edit yang kelihatan kamu yang bikin.', 'assets/og-id.jpg')
PY

# the three cards
ffmpeg -ss 3.0  -i $E/render-normalized.mp4 -frames:v 1 -vf "crop=1080:675:0:60" -q:v 3 card-page.jpg
ffmpeg -ss 14.9 -i $E/render-normalized.mp4 -frames:v 1 -vf "crop=1080:675:0:60" -q:v 3 card-motion.jpg
ffmpeg -ss 30.1 -i $E/render-normalized.mp4 -frames:v 1 -vf "crop=1080:675:0:60" -q:v 3 card-counter.jpg

# the two strips: 8 frames each, 155x276, tiled to 1240x276
for t in 2 9 16 23 30 37 44 51; do ffmpeg -ss $t -i $E/.source-cfr.mp4 -frames:v 1 -q:v 2 "src/%02d.jpg"; done
for t in 1.0 4.2 8.6 11.9 14.9 18.6 23.3 30.0; do ffmpeg -ss $t -i $E/render-normalized.mp4 -frames:v 1 -q:v 2 "ren/%02d.jpg"; done
ffmpeg -framerate 1 -i src/%02d.jpg -vf "scale=155:276,tile=8x1" -frames:v 1 -q:v 4 proof-before.jpg
ffmpeg -framerate 1 -i ren/%02d.jpg -vf "scale=155:276,tile=8x1" -frames:v 1 -q:v 4 proof-after.jpg
sips -Z 720 -s formatOptions 46 proof-before.jpg --out proof-before-sm.jpg
sips -Z 720 -s formatOptions 46 proof-after.jpg  --out proof-after-sm.jpg
```

The loop above overwrites `src/01.jpg` every time as written; give each iteration its own filename
(the shipped files were made with a counter).

## Deploy

The page is a Cloudflare **Worker** named `kembar`, connected to `Bryyzxm/kembar-site`, serving
`site/` as static assets at `https://kembar.web.id`. Push to `main` and the Worker builds; `_headers`
is read from this folder.

Still open:

- **`http://` does not redirect to `https://`.** Turn on Always Use HTTPS in SSL/TLS, Edge Certificates.
- **`www.kembar.web.id` does not resolve.** Add it as a second custom domain on the Worker, then a
  301 redirect rule from `www` to the apex.
- **The early-access list is wired but unproven.** Submit an address on the live page and confirm the
  Buttondown email arrives.

The form posts to `https://buttondown.com/api/emails/embed-subscribe/bryyzxm` in both pages, with
`data-connect` set to the same username. Replace both if the account changes. Never point it at
`buttondown.email`: Indonesian ISP DNS resolves that domain to the Kominfo block page, so the form
fails silently for local visitors. Keep the native POST target configured in both pages.

**UTM tags.** Every signup is tagged. The hidden `tag` field is filled from `?utm_source=` on load,
so `kembar.web.id/?utm_source=tiktok` lands as `utm:tiktok` in Buttondown. Without a UTM the tag
falls back to the referrer host, then `direct`.

Canonical, `hreflang`, `og:url`, `og:image`, `sitemap.xml` and `robots.txt` all use
`https://kembar.web.id`.

## How the languages work

`/` is English and carries a small script: if the browser's first language is Indonesian and the
visitor has never chosen a language, it sends them to `/id/`. `/id/` never redirects, so it stays
linkable and indexable, and the `English` / `Bahasa Indonesia` links write a `kembar_lang` cookie
that stops the redirect from overriding a deliberate choice.
