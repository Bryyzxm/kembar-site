"""Render the closed production configuration without an R2 binding."""
from pathlib import Path
import tomllib
import sys

root = Path(__file__).resolve().parents[1]
text = (root/'wrangler.toml').read_text(encoding='utf-8')
start, stop = text.index('[[r2_buckets]]'), text.index('[triggers]')
without = text[:start]+text[stop:]
config = tomllib.loads(text)
del config['r2_buckets']
values = config['vars']
required = dict(BILLING_ENV='production', SALES_PAUSED='true', CHECKOUT_DISABLED='true',
                DOKU_PRODUCTION_VERIFIED='', DOKU_PRIVATE_WAVE='', DOKU_METHODS_15M='', DOKU_LONG_METHODS='')
if tomllib.loads(without) != config or not required.items() <= values.items():
    sys.exit('Refusing a non-closed Worker configuration')
print(without, end='')
