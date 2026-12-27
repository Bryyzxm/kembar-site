"""Run focused fault checks in disposable copies with the project's installed dependencies."""
from pathlib import Path
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[1]
(ROOT/'.wrangler').mkdir(exist_ok=True)
for name, source, before, after, target, expected in [
    ('checkout scope','accounts.js','if(checkout && ![','if(false && ![','desktop handoff','200 !== 403'),
    ('last slot','pricing.js','sold+reserved<capacity','sold+reserved<=capacity','100 sold','0 !== 1'),
    ('third device','access.js','AND id!=?)<2','AND id!=?)<3','verified checkout','200 !== 409'),
    ('trial owner','access.js','AND installation=? RETURNING completed','AND installation!=? RETURNING completed','concurrent devices','200 !== 409'),
    ('OTP attempts','accounts.js','attempts<5 AND sent>? RETURNING nonce','attempts<6 AND sent>? RETURNING nonce','OTP cooldown','200 !== 401'),
    ('renewal grace','access.js','30*day>=Date.now()','32*day>=Date.now()','expired term','149000 !== 199000'),
    ('checkout origin','payment.js','redirect.origin!==hosted','false','wrong environment hosted','200 !== 502'),
    ('late payment review','payment.js','AND review_required=0 THEN redirect','THEN redirect','late payment while','https://sandbox.doku.com/checkout-link-v2/test'),
    ('checkout expiry','payment.js',"verifiedStatus && detail.status==='ORDER_EXPIRED'","false && detail.status==='ORDER_EXPIRED'",'checkout expiry confirmed','confirmed abandoned checkout must close'),
    ('provider lifetime','payment.js','Math.abs(expires-Date.parse(order.deadline))>60000','false','confirms DOKU Jakarta','200 !== 502'),
]:
    with tempfile.TemporaryDirectory(dir=ROOT/'.wrangler') as copy:
        work=Path(copy)
        for folder in ('test','src'):
            shutil.copytree(ROOT/folder, work/folder)
        shutil.copy(ROOT/'schema.sql', work)
        file=work/'src'/source
        text=file.read_text(encoding='utf-8')
        assert text.count(before)==1, name
        file.write_text(text.replace(before,after),encoding='utf-8')
        run=subprocess.run(['node','--test','--test-reporter=spec','--test-name-pattern',target,'test/commerce.test.js'],cwd=work,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True)
        assert run.returncode and 'AssertionError' in run.stdout and expected in run.stdout, (name,run.stdout[-1300:])
        print(name,'detected',expected)
