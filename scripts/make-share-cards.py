#!/usr/bin/env python3
"""Render the two 1200x630 share cards (EN and ID) into site/assets/.

The card is a brand card, not a frame from the edit: a busy frame reads as noise
at WhatsApp's square thumbnail. Everything that has to survive the centre
630px square crop sits inside it; the two twin-frame outlines stay outside.

Usage: python3 scripts/make-share-cards.py
Requires: Google Chrome (headless) and Pillow.
"""
from __future__ import annotations

import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
LOCKUP = ROOT / "brand" / "lockup-dark.svg"
OUT = ROOT / "site" / "assets"

CARDS = {
    "og-card.jpg": {
        "headline": "From raw take to<br><em>final edit.</em>",
        "descriptor": "Cuts retakes. Captions word by word. Adds visuals.",
        "chip": "final",
    },
    "og-card-id.jpg": {
        "headline": "Dari rekaman ke<br><em>edit final.</em>",
        "descriptor": "Retake dipotong. Caption per kata. Visual ditambahkan.",
        "chip": "final",
    },
}

TEMPLATE = """<!doctype html>
<meta charset="utf-8">
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { width: 1200px; height: 630px; overflow: hidden; }
  .card { position: relative; width: 1200px; height: 630px; background: #071A24; color: #FCFFFF; overflow: hidden;
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif; }
  .frame { position: absolute; width: 360px; height: 203px; border-radius: 26px; }
  .l1 { left: -170px; top: 218px; border: 3px solid rgba(5,147,198,.7); transform: rotate(-8deg); }
  .l2 { left: -104px; top: 298px; border: 3px solid rgba(252,255,255,.15); transform: rotate(-8deg); }
  .r1 { right: -170px; top: 208px; border: 3px solid rgba(252,255,255,.15); transform: rotate(7deg); }
  .r2 { right: -104px; top: 288px; border: 3px solid rgba(5,147,198,.7); transform: rotate(7deg); }
  .chip { position: absolute; left: 104px; top: 80px; height: 44px; padding: 0 16px; border-radius: 10px;
    background: #D83995; color: #150008; font-weight: 700; font-size: 25px; line-height: 44px; letter-spacing: -.01em; }
  .center { position: absolute; left: 50%; top: 0; width: 640px; height: 630px; transform: translateX(-50%);
    display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; }
  .lockup { width: 438px; height: auto; display: block; }
  h1 { margin-top: 34px; font: 400 63px/1.02 Georgia, 'Times New Roman', serif; letter-spacing: -.045em; }
  h1 em { font-style: italic; }
  .rule { width: 54px; height: 4px; background: #0593C6; margin: 26px 0 20px; border-radius: 2px; }
  p { font-size: 20px; line-height: 1.4; font-weight: 500; letter-spacing: -.012em; color: #a9c8d6; }
</style>
<div class="card">
  <div class="frame l1"></div><div class="frame l2"></div>
  <div class="frame r1"></div><div class="frame r2"><span class="chip">__CHIP__</span></div>
  <div class="center">
    <img class="lockup" src="__LOCKUP__">
    <h1>__HEADLINE__</h1>
    <div class="rule"></div>
    <p>__DESCRIPTOR__</p>
  </div>
</div>
"""


def chrome() -> str:
    for candidate in (
        os.environ.get("CHROME"),
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        shutil.which("google-chrome"),
        shutil.which("chromium"),
        shutil.which("chromium-browser"),
    ):
        if candidate and Path(candidate).exists():
            return candidate
    raise SystemExit("Google Chrome not found; set CHROME to the browser binary.")


def main() -> int:
    if not LOCKUP.exists():
        raise SystemExit(f"missing lockup: {LOCKUP}")
    out = OUT
    out.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="kembar-cards-") as tmp:
        tmpdir = Path(tmp)
        for name, values in CARDS.items():
            html = tmpdir / f"{name}.html"
            shot = tmpdir / f"{name}.png"
            markup = (
                TEMPLATE.replace("__LOCKUP__", LOCKUP.as_uri())
                .replace("__CHIP__", values["chip"])
                .replace("__HEADLINE__", values["headline"])
                .replace("__DESCRIPTOR__", values["descriptor"])
            )
            html.write_text(markup, encoding="utf-8")
            subprocess.run(
                [
                    chrome(),
                    "--headless=new",
                    "--disable-gpu",
                    "--hide-scrollbars",
                    "--force-device-scale-factor=2",
                    "--window-size=1200,630",
                    f"--screenshot={shot}",
                    html.as_uri(),
                ],
                check=True,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
            image = Image.open(shot).convert("RGB")
            if image.size != (2400, 1260):
                raise SystemExit(f"unexpected render size {image.size} for {name}")
            image = image.resize((1200, 630), Image.LANCZOS)
            target = out / name
            image.save(target, "JPEG", quality=92, optimize=True)
            # Older page previews can still request og.jpg or og-id.jpg.
            shutil.copyfile(target, out / name.replace("og-card", "og"))
            print(f"wrote {target.relative_to(ROOT)} ({target.stat().st_size} bytes)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
