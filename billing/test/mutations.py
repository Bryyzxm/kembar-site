"""Run focused fault checks in disposable copies with the project's installed dependencies."""
from pathlib import Path
import shutil
import subprocess
import tempfile
import sys

ROOT = Path(__file__).resolve().parents[1]
(ROOT/'.wrangler').mkdir(exist_ok=True)
faults = [
    ('ambiguous checkout','payment.js',"rejected?'failed':'reconciliation_required'","'failed'",'ambiguous checkout HTTP','only an explicit rejection may release the order'),
    ('unverified status','payment.js',"'unverified_http_'+code","'unverified'",'unverified status 404','distinguish an unsigned not-found response'),
    ('early duration','access.js','early?24:168','early?168:168','owner grants','early proof must end in 24 hours'),
    ('early revoke','access.js',"revoked_at IS NULL AND expires_at>?`,...ids,now","expires_at>?`,...ids,now" ,'owner grants','trial_running'),
    ('paid precedence','access.js',"!live(e)&&e?.status!=='unactivated'","e?.status!=='unactivated'",'early access allows','early_access'),
    ('dashboard scope','accounts.js','if(dashboard&&![','if(false&&dashboard&&![','dashboard handoff','200 !== 403'),
    ('owner entitlement','access.js',"env.ADMIN_UNLIMITED==='true'","env.ADMIN_UNLIMITED==='false'",'only the configured verified owner',"'trial' !== 'admin'"),
    ('owner isolation','access.js',"if(!owner||owner.id!==user.id||user.email!==env.ADMIN_EMAIL)return state;","if(env.ADMIN_UNLIMITED!=='true')return state;",'only the configured verified owner',"'active'"),
    ('plus alias','accounts.js',"name.includes('+')","false",'reject alias registration','200 !== 400'),
    ('gmail dots','accounts.js',"name.includes('.')","false",'reject alias registration','200 !== 400'),
    ('old alias session','accounts.js',"if(emailAlias(user.email))","if(false)",'an alias session','200 !== 403'),
    ('staging closed','accounts.js',"if(!tester(env,email))fail","if(false)fail",'closed staging','429 !== 403'),
    ('order owner','payment.js','FROM orders o WHERE account_id=? AND (? IS NULL OR order_id=?)','FROM orders o WHERE ? IS NOT NULL AND (? IS NULL OR order_id=?)','another verified account','orders must be scoped to the signed-in account'),
    ('status signature','payment.js',"!timingSafeEqual(res.headers.get('signature'),await sign(","false&&!timingSafeEqual(res.headers.get('signature'),await sign(",'server-side reconciliation','invalid signature must block settlement'),
    ('checkout scope','accounts.js','if(checkout && ![','if(false && ![','desktop handoff','200 !== 403'),
    ('last slot','pricing.js','sold+reserved<capacity','sold+reserved<=capacity','100 sold','0 !== 1'),
    ('third device','access.js','AND id!=?)<2','AND id!=?)<3','verified checkout','200 !== 409'),
    ('trial owner','access.js','AND installation=? RETURNING completed','AND installation!=? RETURNING completed','concurrent devices','200 !== 409'),
    ('OTP attempts','accounts.js','attempts<5 AND sent>? RETURNING nonce','attempts<6 AND sent>? RETURNING nonce','OTP cooldown','200 !== 401'),
    ('renewal grace','access.js','30*day>=Date.now()','32*day>=Date.now()','expired term','149000 !== 199000'),
    ('checkout origin','payment.js','!hosted.includes(redirect.origin)','false','wrong environment hosted','200 !== 502'),
    ('late payment review','payment.js','AND review_required=0 THEN redirect','THEN redirect','late payment while','https://sandbox.doku.com/checkout-link-v2/test'),
    ('checkout expiry','payment.js',"verifiedStatus && detail.status==='ORDER_EXPIRED'","false && detail.status==='ORDER_EXPIRED'",'checkout expiry confirmed','confirmed abandoned checkout must close'),
    ('provider lifetime','payment.js','Math.abs(expires-Date.parse(order.deadline))>60000','false','confirms DOKU Jakarta','200 !== 502'),
    ('selected channel settlement','payment.js',"if(expected&&channelId!==expected)return review(env,id,'wrong_channel');","if(false)return review(env,id,'wrong_channel');",'signed success webhook with a missing channel','wrong_channel'),
    ('notification endpoint allowlist','helpers/sandbox.js','value === SANDBOX_NOTIFICATION_URL','true','approved HTTPS notification endpoint','Missing expected exception'),
    ('amount validation','payment.js',"if(mismatch)return review(env,id,'wrong_amount');","if(false)return review(env,id,'wrong_amount');",'uncertain payment holds','1 !== 0'),
    ('partial refund','payment.js',"if(kind!=='full_refund')return review(env,id,kind);","if(kind!=='full_refund' && kind!=='partial_refund')return review(env,id,kind);",'partial refunds and disputes','partial refund cannot revoke'),
    ('method pause','payment.js','failures>=2 AND excluded.failures=1','failures>=20 AND excluded.failures=1','sweep backs off','VIRTUAL_ACCOUNT_BCA'),
    ('test budget','pricing.js','w.budget_idr>=g.amount','w.budget_idr+100000>=g.amount','private wave','wave budget cannot be overspent'),
    ('test isolation','pricing.js',"order_id=? AND kind='purchase' AND test_wave IS NULL`,id)","order_id=? AND kind='purchase'`,id)",'private wave','private test must not hold slots'),
    ('QRIS PTEN approval','channels.js',"e.activation!=='Approved by PTEN'","!e.activation",'QRIS pending cannot','UPDATING'),
    ('QRIS activation evidence','channels.js',"!proof(e.activationEvidence)","false",'QRIS only uses PTEN','missing activationEvidence'),
    ('QRIS rehearsal evidence','channels.js',"!proof(e.rehearsal)","false",'QRIS only uses PTEN','missing rehearsal'),
    ('Personal eligibility','channels.js','if(live&&c.wave<=0)continue;','if(false)continue;','catalog and method-specific','Personal gate'),
    ('public release approval','channels.js','||!proof(e.releaseApproval)','||false','catalog and method-specific','missing releaseApproval'),
    ('retry limit','payment.js','AND check_attempts<5\n','AND check_attempts<50\n','sweep backs off','6 !== 5'),
    ('environment binding','environment.js',"WHERE name=?',name)","WHERE name!=?',name)",'environment rejects','503 !== 200'),
    ('refund term','schema.sql',"WHEN o.status='paid' THEN strftime",'WHEN 1 THEN strftime','out of order renewal','63072000000'),
    ('sandbox checkpoint','helpers/sandbox.js',"['paid','expired','refunded'].includes(status)",'true','runner restart','Missing expected exception'),
]
for name, source, before, after, target, expected in faults:
    if before == after or (len(sys.argv)>1 and name not in sys.argv[1:]):
        continue
    with tempfile.TemporaryDirectory(dir=ROOT/'.wrangler') as copy:
        work=Path(copy)
        for folder in ('test','src'):
            shutil.copytree(ROOT/folder, work/folder)
        shutil.copy(ROOT/'schema.sql', work)
        file=work/source if source=='schema.sql' else work/'src'/source
        if not file.exists():
            file=work/'test'/source
        text=file.read_text(encoding='utf-8')
        assert text.count(before)==1, name
        file.write_text(text.replace(before,after),encoding='utf-8')
        suite=('test/qris.test.js' if name.startswith('QRIS ') else 'test/sandbox.test.js' if source.startswith('helpers/') else 'test/environment.test.js' if source=='environment.js' else 'test/matrix.test.js' if source=='channels.js' else 'test/commerce.test.js')
        run=subprocess.run(['node','--test','--test-reporter=spec','--test-name-pattern',target,suite],cwd=work,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True)
        assert run.returncode and 'AssertionError' in run.stdout and expected in run.stdout, (name,run.stdout[-1300:])
        print(name,'detected',expected)
