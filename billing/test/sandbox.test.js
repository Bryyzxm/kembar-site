import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  credentials,
  SANDBOX_NOTIFICATION_URL,
  sandboxNotificationUrl,
} from './helpers/sandbox.js';
import { sandboxBrowserOptions } from './helpers/sandbox-browser.js';
import { BNI_SIMULATOR, driveSandboxBni } from './helpers/sandbox-drive.js';

test('only an explicitly headed live Sandbox run opens visible browser windows', () => {
  assert.deepEqual(sandboxBrowserOptions(false, false), { headless: true });
  assert.deepEqual(sandboxBrowserOptions(false, true), { headless: true });
  assert.deepEqual(sandboxBrowserOptions(true, false), { headless: true });
  assert.deepEqual(sandboxBrowserOptions(true, true), { headless: false });
});

function sandbox(t) {
  const dir = mkdtempSync(join(tmpdir(), 'kembar-config-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, 'test'));
  copyFileSync(new URL('./configure-sandbox.py', import.meta.url), join(dir, 'test/configure-sandbox.py'));
  const file = join(dir, '.dev.vars.sandbox');
  function configure(id, key) {
    const result = spawnSync(
      'python3',
      [
        '-c',
        `
import getpass, json, runpy, sys
answers = iter(json.load(sys.stdin))
sys.stdin.isatty = lambda: True
getpass.getpass = lambda prompt: next(answers)
runpy.run_path('test/configure-sandbox.py', run_name='__main__')
`,
      ],
      { cwd: dir, input: JSON.stringify([id, key]), encoding: 'utf8' },
    );
    assert.ifError(result.error);
    if (key) assert.ok(!result.stdout.includes(key) && !result.stderr.includes(key));
    return result;
  }
  return { dir, file, configure };
}

for (const [id, key] of [
  ['BRN-1234-5678', 'mock+key#suffix='],
  ['MCH-1234-5678', "mock'key#suffix="],
]) {
  test('Sandbox saves and reloads ' + id.slice(0, 4) + ' without rewriting credentials', (t) => {
    const { dir, file, configure } = sandbox(t);
    const result = configure(' ' + id + ' ', key);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(statSync(file).mode & 0o777, 0o600);
    assert.deepEqual(credentials(dir), { DOKU_CLIENT_ID: id, DOKU_SECRET_KEY: key });
    const saved = readFileSync(file);
    assert.match(configure('MCH-1234', 'replacement').stderr, /already exists/);
    assert.deepEqual(readFileSync(file), saved);
  });
}

test('Sandbox rejects invalid entries without writing a file and identifies the field', (t) => {
  const { file, configure } = sandbox(t);
  for (const id of ['OTHER-123', 'BRN-', 'MCH-1 2', 'MCH-0001-TEST']) {
    const result = configure(id, 'dummy-key');
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Client ID/);
    assert.equal(existsSync(file), false);
  }
  for (const key of ['', 'bad key']) {
    const result = configure('BRN-123', key);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Secret Key/);
    assert.equal(existsSync(file), false);
  }
});

test('Sandbox runner accepts BRN- but preserves environment, fixture and file permission checks', (t) => {
  const { dir, file } = sandbox(t);
  function write(path, id, production = 'false') {
    writeFileSync(
      path,
      'DOKU_IS_PRODUCTION=' + production + '\nDOKU_CLIENT_ID=' + id + '\nDOKU_SECRET_KEY=mock\n',
      { mode: 0o600 },
    );
  }
  write(join(dir, '.dev.vars'), 'BRN-123');
  assert.equal(credentials(dir).DOKU_CLIENT_ID, 'BRN-123');
  write(file, 'BRN-123', 'true');
  assert.throws(() => credentials(dir), /DOKU_IS_PRODUCTION/);
  for (const id of ['OTHER-123', 'BRN-', 'MCH-1 2', 'MCH-0001-TEST']) {
    write(file, id);
    assert.throws(() => credentials(dir), /Client ID/);
  }
  writeFileSync(file, 'DOKU_IS_PRODUCTION=false\nDOKU_CLIENT_ID=BRN-123\n');
  assert.throws(() => credentials(dir), /Secret Key/);
  write(file, 'MCH-123');
  chmodSync(file, 0o644);
  assert.throws(() => credentials(dir), /owner-only/);
});

test('Sandbox runner only accepts the approved HTTPS notification endpoint and exact webhook path', () => {
  assert.equal(sandboxNotificationUrl(), SANDBOX_NOTIFICATION_URL);
  for (const value of [
    'http://kembar-doku-sandbox.bryyzxm.workers.dev/webhook/doku',
    'https://kembar-billing-staging.bryyzxm.workers.dev/webhook/doku',
    'https://kembar-doku-sandbox.bryyzxm.workers.dev/other',
    SANDBOX_NOTIFICATION_URL + '?redirect=1',
    SANDBOX_NOTIFICATION_URL + '#fragment',
    'https://user@kembar-doku-sandbox.bryyzxm.workers.dev/webhook/doku',
    ' ' + SANDBOX_NOTIFICATION_URL,
  ]) {
    assert.throws(() => sandboxNotificationUrl(value), /approved HTTPS Sandbox Notification URL/);
  }
});

test('isolated staging ingress verifies exact bytes, has no public read and expires signed events',async()=>{
 const {default:ingress}=await import('./staging-webhook.js');
 const {signDoku,dokuEnv,dokuNotification}=await import('./helpers/doku.js');
 const writes=[],env=dokuEnv(undefined,{NOTIFICATIONS:{put:(...args)=>writes.push(args)}});
 const id='kb'+'a'.repeat(27), signed=signDoku(dokuNotification(id));
 const send=(options,path='/webhook/doku')=>ingress.fetch(new Request('https://fixture.invalid'+path,options),env);
 const post={method:'POST',...signed};
 assert.equal((await send({})).status,404);
 assert.equal((await send(post,'/v1/checkout')).status,404);
 assert.equal((await send({...post,body:signed.body+' '})).status,403);
 env.DOKU_IS_PRODUCTION='true';assert.equal((await send(post)).status,503);
 assert.equal(writes.length,0);
 env.DOKU_IS_PRODUCTION='false';assert.equal((await send(post)).status,200);
 const [key,value,opts]=writes[0];assert.equal(key,id+'-SUCCESS');assert.equal(opts.expirationTtl,1800);
 assert.equal(JSON.parse(value).body,signed.body);assert.equal(JSON.parse(value).headers.signature,signed.headers.signature);
});
import {pendingInvoice} from './helpers/sandbox.js';
test('runner restart cannot lose an uncertain invoice',t=>{
 const {dir}=sandbox(t),first=pendingInvoice(dir),id='kb'+'a'.repeat(27);
 first.begin(id,'QRIS',15);
 const next=pendingInvoice(dir);
 assert.equal(next.read().id,id);assert.throws(()=>next.begin(id,'QRIS',15),/outstanding/);
 assert.throws(()=>next.finish(id,'pending'),/Unconfirmed/);assert.throws(()=>next.finish('other','paid'),/Unconfirmed/);
 next.finish(id,'expired');assert.equal(first.read(),null);
});

test('BNI simulator checks the exact invoice, amount, VA, Credit and origin before a single Flag', async () => {
  const invoice = 'kb' + 'b'.repeat(27);
  const va = '1234567890123456';
  const hosted = 'Invoice Number: ' + invoice + '\nTotal Payment\nIDR 149.000\nVirtual Account\nBNI\nVirtual Account Number\n' + va;
  const bill = 'VA Number\n' + va + '\nBilling Amount\nIDR 149000\nPayment Amount';
  const state = { status: 'pending', confirmed: false, deadline: Date.now() + 60000 };
  const search = ['#paymentsimulatorform-virtual_account', va];
  function run(options = {}) {
    let reads = 0, checks = 0, number, paid;
    const writes = [];
    const page = {
      url: () => options.origin || 'https://staging.doku.com/checkout',
      locator: () => ({ innerText: async () => options.checkout ?? hosted }),
    };
    const simulator = {
      url: () => options.redirect && reads ? 'https://example.org/' : options.bank || BNI_SIMULATOR,
      locator: selector => ({
        fill: async value => {
          writes.push([selector, value]);
          if (selector === search[0]) number = value;
          else paid = value;
        },
        inputValue: async () => selector === search[0] ? number : options.paid || paid,
        innerText: async () => {
          if (selector !== 'body') return options.direction || 'Credit';
          return reads++ ? options.confirmation || bill : options.inquiry || bill;
        },
        press: async () => {},
        click: async () => writes.push(selector),
        waitFor: async () => {},
      }),
      getByRole: (role, { name }) => ({
        count: async () => options.buttons ?? 1,
        click: async options => assert.equal(options.trial, true),
        evaluate: async () => { writes.push(name); return true; },
      }),
    };
    const attempt = driveSandboxBni(page, simulator, () => checks++ && options.late ? options.late : state,
      { invoice, actions: options.actions || ['inquiry', 'pay', 'pay'], write() {} });
    return { writes, attempt };
  }
  const expected = [search, '#searchva', ['#paymentsimulatorform-total_paid', '149000'], 'Flag'];
  for (const origin of ['https://sandbox.doku.com/checkout', 'https://staging.doku.com/checkout']) {
    const { attempt, writes } = run({ origin });
    await attempt;
    assert.deepEqual(writes, expected);
  }
  for (const checkout of [hosted.replace('149.000', '1.149.000'), hosted.replace('149.000', '149.000,01'),
    hosted.replace('149.000', '148.000'),
    hosted.replace('IDR 149.000', 'USD 80\nItem price IDR 149.000'),
    hosted + '\nInvoice Number: another', hosted.replace('BNI', 'BCA'),
    hosted.replace('BNI', 'BCA') + '\nOther options\nVirtual Account BNI',
    hosted.replace('BNI', 'BCA') + '\nOther options\nVirtual Account BNI\nVirtual Account Number\n' + va, hosted.replace(invoice, 'other'),
    hosted + ' 9999999999999999', hosted.replace(va, '')]) {
    const { attempt, writes } = run({ checkout });
    await assert.rejects(attempt, /Checkout/, 'reject a different order before inquiry');
    assert.deepEqual(writes, []);
  }
  for (const options of [{origin:'https://example.org'}, {bank:BNI_SIMULATOR+'?other'}]) {
    const { attempt, writes } = run(options);
    await assert.rejects(attempt, /origin/);
    assert.deepEqual(writes, []);
  }
  for (const options of [{ inquiry: bill.replace(va, '9876543210987654') },
      { confirmation: bill.replace(va, '9876543210987654') }, { confirmation: bill.replace('149000','149000.90') },
      { direction: 'Debit Only' }, { redirect: true }, { late: {...state, deadline: Date.now()} },
      { late: {...state, status:'paid'} }, { buttons: 2 }, { paid: '149001' }]) {
    const { attempt, writes } = run(options);
    await assert.rejects(attempt, /Simulator|origin|Checkout/, 'reject a changed payment before Flag');
    assert.deepEqual(writes.slice(0,2), expected.slice(0,2));
    assert.ok(!writes.includes('Flag'));
  }
  const { attempt, writes } = run({ actions:['pay','finish'] });
  await attempt;
  assert.deepEqual(writes, []);
});

test('only a definitive Checkout rejection for this invoice clears its checkpoint', t=>{
  const {dir}=sandbox(t), checkpoint=pendingInvoice(dir), id='kb'+'e'.repeat(27);
  checkpoint.begin(id,'QRIS',15);
  for(const code of [200,401,403,404,409,429,500,502,503,504,undefined]){
    assert.throws(()=>checkpoint.reject(id,code,{message:'CHANNEL INACTIVE'}),/Unconfirmed/);
    assert.equal(checkpoint.read().id,id);
  }
  assert.throws(()=>checkpoint.reject('other',400,{message:'CHANNEL INACTIVE'}),/Unconfirmed/);
  checkpoint.reject(id,400,{message:'CHANNEL INACTIVE'});
  assert.equal(checkpoint.read(),null);
});

import { payable, wallets, matchBill, matchDana } from './helpers/sandbox-wallet.js';
test('wallet simulator requires a pending order, approved origin, invoice, amount and deadline',()=>{
  assert.deepEqual([...wallets.keys()],['QRIS','EMONEY_DOKU','EMONEY_DANA','EMONEY_OVO','EMONEY_SHOPEE_PAY','EMONEY_LINKAJA']);
  const state={status:'pending',deadline:Date.now()+60000,confirmed:false};
  const url=wallets.get('EMONEY_OVO').url;
  payable(url,state,url);
  for (const wrong of [url+'?other',url+'#x',url.replace('sandbox','staging'),url.replace('ovo','shopeepay')])
    assert.throws(()=>payable(wrong,state,url),/payable/);
  for (const wrong of [url.replace('sandbox','api'),url.replace('https','http'),url.replace('//','//other@'),url.replace('doku.com','doku.com.invalid')])
    assert.throws(()=>payable(wrong,state),/payable/);
  for (const change of [{status:'processing'},{confirmed:true},{deadline:0},{deadline:Date.now()},{deadline:NaN}])
    assert.throws(()=>payable(url,{...state,...change},url),/payable/);
  const invoice='kb'+'f'.repeat(27);
  for(const [kind,bill] of [['hosted','Total Payment\nIDR 149.000'],['simulator','Transaction Amount:\nIDR 149000']]){
    const text='Invoice Number:\n'+invoice+'\n'+bill;
    matchBill(text,invoice,kind);
    for(const bad of [text.replace(invoice,'other'),text.replace('149','148'),text.replace('IDR','USD'),
        text.replace('149','1149'),text+'.50',text+'\n'+bill,text+'\nInvoice Number: other',text.replace('149','-149')])
      assert.throws(()=>matchBill(bad,invoice,kind),/invoice or amount/);
  }
  const dana='DANA Balance\nPrice\nRp 149.000\nTotal Amount\nRp 149.000\nPAY';
  matchDana(dana);
  for(const bad of [dana.replace('DANA','OVO'),dana.replaceAll('149','148'),dana.replaceAll('149','1149'),dana.replaceAll('Rp','USD'),dana+'\nTotal Amount\nRp 15',dana.replace('000\nPAY','000,01\nPAY')])
    assert.throws(()=>matchDana(bad),/total/);
});

import { checkoutMethods } from '../src/channels.js';
test('wallet contracts cannot rename the notification channel', () => {
  for (const code of ['QRIS','EMONEY_DOKU','EMONEY_DANA','EMONEY_OVO','EMONEY_SHOPEE_PAY','EMONEY_LINKAJA']) {
    for (const channel of [code, 'OTHER', [code], code.toLowerCase(), code + '_SNAP']) {
      const contract = {minutes:15,min:10000,max:149000,fee:3000,kinds:['purchase'],active:true,channel,sandbox:'fixture'};
      const env = {DOKU_IS_PRODUCTION:'false',BILLING_ENV:'staging',DOKU_METHODS_15M:code,DOKU_CONTRACTS:JSON.stringify({[code]:contract})};
      if(code==='QRIS'){
        assert.equal(checkoutMethods(env,'purchase',149000).length,0,'QRIS unavailable in staging');
        Object.assign(contract,{activation:'Approved by PTEN',activationEvidence:'fixture',rehearsal:'fixture',personal:true,staging:'fixture',review:'fixture'});
        Object.assign(env,{BILLING_ENV:'production',DOKU_IS_PRODUCTION:'true',DOKU_CONTRACTS:JSON.stringify({[code]:contract})});
      }
      assert.equal(checkoutMethods(env,'purchase',149000,code==='QRIS').length, channel===code ? 1 : 0, 'exact channel for '+code);
    }
  }
});

test('wallet status-only paid preserves recovery until verified webhook or explicit acknowledgement',t=>{
  const {dir}=sandbox(t), checkpoint=pendingInvoice(dir), id='kb'+'a'.repeat(27);
  checkpoint.begin(id,'EMONEY_DANA',15);
  checkpoint.finish(id,'paid',{statusOnly:true});
  assert.equal(pendingInvoice(dir).read()?.id,id,'paid status must retain the invoice for a late webhook');
  assert.throws(()=>checkpoint.begin('kb'+'b'.repeat(27),'QRIS',15),/outstanding/);
  checkpoint.finish(id,'paid');
  assert.equal(checkpoint.read(),null);
});

test('wallet unpaid expiry waits for signed confirmation across delayed provider updates', async()=>{
  const {waitForExpiry}=await import('./helpers/sandbox.js');
  for(const [statuses,expected,attempts] of [
    [['pending','processing','expired'],'expired',3],
    [['paid','expired'],'paid',1],
    [['pending','pending','pending','pending','pending','pending','expired'],'pending',6],
  ]){
    let reads=0;
    const delays=[];
    const state=await waitForExpiry(10000,async()=>({status:statuses[reads++]}),async ms=>delays.push(ms),()=>1000);
    assert.equal(state.status,expected);
    assert.equal(reads,attempts);
    assert.deepEqual(delays,[70000,...Array(reads-1).fill(60000)]);
  }
});

test('wallet checkout with an ambiguous 400 does not allow a second Sandbox invoice', t=>{
  const {dir}=sandbox(t), checkpoint=pendingInvoice(dir), id='kb'+'e'.repeat(27);
  checkpoint.begin(id,'QRIS',15);
  for(const payload of [null,{}, {message:'duplicate invoice'}, {message:'CHANNEL INACTIVE',response:{order:{}}},
    {message:'payment method temporarily unavailable'}, {message:'order already processed'}]){
    assert.throws(()=>checkpoint.reject(id,400,payload),/Unconfirmed/);
    assert.equal(checkpoint.read().id,id);
  }
  checkpoint.reject(id,400,{message:'CHANNEL INACTIVE'});
  assert.equal(checkpoint.read(),null);
});

test('wallet bill rejects repeated or inconsistent labels, even with a different case',()=>{
  const invoice='kb'+'1'.repeat(27);
  const text='Invoice Number: '+invoice+'\nTotal Payment\nIDR 149.000';
  for(const extra of ['\ntotal payment USD 150','\nTOTAL PAYMENT FREE','\nInvoice Number:','\nInvoice Number:other']){
    assert.throws(()=>matchBill(text+extra,invoice,'hosted'),/invoice or amount/);
  }
  assert.throws(()=>matchDana('DANA Balance\nTotal Amount Rp 149.000\nPAY\ntotal amount Rp 200'),/total/);
});
