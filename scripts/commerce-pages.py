"""Generate static route shells. Keep the landing pages' analytics guard verbatim."""
from pathlib import Path
import re
site=Path(__file__).resolve().parent.parent/'site'
guard=re.search(r'<script>.*?</script>', (site/'id/index.html').read_text(encoding='utf-8'),re.S)[0]
assert 'kembar_test' in guard
for path in ['buy','buy/id','pricing','login','renew','payment/status','account','admin','download','privacy','terms','refund','help','ai','requirements','installation']:
    folder=site/path
    folder.mkdir(exist_ok=True,parents=True)
    (folder/'index.html').write_text(f'''<!doctype html>
<html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer"><meta name="robots" content="noindex">
<title>Kembar · {path.title()}</title>{guard}
<link rel="icon" href="/assets/favicon.svg"><link rel="stylesheet" href="/assets/commerce.css">
<script type="module" src="/assets/commerce.js"></script></head>
<body class="shop"><nav><a href="/id/"><img src="/assets/lockup-light.svg" alt="kembar" width="110"></a></nav>
<main id="commerce" aria-live="polite"><p>Memuat…</p></main><footer></footer></body></html>
''', encoding='utf-8')
