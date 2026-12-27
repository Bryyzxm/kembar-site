"""Store ONLY Sandbox merchant credentials via hidden terminal prompts."""
from getpass import getpass
import os
from pathlib import Path
import sys

if __name__ == '__main__':
    if not sys.stdin.isatty():
        sys.exit('Run in your local terminal.')
    dest = Path(__file__).resolve().parents[1] / '.dev.vars.sandbox'
    if dest.exists():
        sys.exit('Sandbox configuration already exists. Existing file preserved.')
    merchant = getpass('DOKU Sandbox Client ID (hidden): ').strip()
    secret = getpass('DOKU Sandbox Secret Key (hidden): ').strip()
    if not merchant.startswith('MCH-') or not secret or any(c.isspace() for c in merchant + secret):
        sys.exit('Expected a Sandbox MCH- identifier and key without whitespace.')
    with open(dest, 'x', opener=lambda path, flags: os.open(path, flags, 0o600)) as out:
        out.write(f'DOKU_IS_PRODUCTION=false\nDOKU_CLIENT_ID={merchant}\nDOKU_SECRET_KEY={secret}\n')
    print('Sandbox configuration saved locally.')
