"""Store ONLY Sandbox merchant credentials via hidden terminal prompts."""
from getpass import getpass
import os
import re
from pathlib import Path
import sys

if __name__ == '__main__':
    if not sys.stdin.isatty():
        sys.exit('Run in your local terminal.')
    dest = Path(__file__).resolve().parents[1] / '.dev.vars.sandbox'
    if dest.exists():
        sys.exit('Sandbox configuration already exists. Existing file preserved.')
    merchant = getpass('DOKU Sandbox Client ID (hidden): ').strip()
    if not re.fullmatch(r'(?:BRN|MCH)-[A-Za-z0-9_-]+', merchant) or merchant == 'MCH-0001-TEST':
        sys.exit('Invalid Sandbox Client ID. Paste the full BRN- or MCH- value without spaces.')
    secret = getpass('DOKU Sandbox Secret Key (hidden): ').strip()
    if not secret or any(c.isspace() for c in secret):
        sys.exit('Invalid Sandbox Secret Key. Paste a nonempty value without spaces.')
    # Protect literal # characters from the env parser's comment handling.
    if "'" not in secret:
        secret = f"'{secret}'"
    elif '"' not in secret and r'\n' not in secret:
        secret = f'"{secret}"'
    else:
        sys.exit('Cannot safely store this Secret Key in the Sandbox env file.')
    with open(dest, 'x', opener=lambda path, flags: os.open(path, flags, 0o600)) as out:
        out.write(f'DOKU_IS_PRODUCTION=false\nDOKU_CLIENT_ID={merchant}\nDOKU_SECRET_KEY={secret}\n')
    print('Sandbox configuration saved locally.')
