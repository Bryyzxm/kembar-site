import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {checkoutMethods} from '../src/channels.js';

const bni='VIRTUAL_ACCOUNT_BNI';
const methods='QRIS,'+bni;
const common={
  active:true,personal:true,minutes:15,kinds:['purchase'],min:10000,max:149000,fee:4000,
  staging:'fixture',review:'fixture',privatePayment:'fixture',settlement:'fixture',
  refund:'fixture',desktop:'fixture',releaseApproval:'fixture',
};
const approved={...common,channel:'QRIS',activation:'Approved by PTEN',activationEvidence:'fixture',rehearsal:'fixture'};
const bank={...common,channel:bni,sandbox:'fixture'};
const config=(qris,other=bank)=>({
  BILLING_ENV:'production',DOKU_IS_PRODUCTION:'true',DOKU_METHODS_15M:methods,
  DOKU_CONTRACTS:JSON.stringify({QRIS:qris,[bni]:other}),DOKU_PRODUCTION_VERIFIED:'QRIS:15,'+bni+':15',
});
const codes=(env,privateTest=false)=>checkoutMethods(env,'purchase',149000,privateTest).map(x=>x.code);

test('QRIS pending cannot be made payable by a Sandbox string or a private wave',()=>{
  for(const activation of ['UPDATING','Approved by DOKU','Rejected','Failed','ACTIVE',undefined]){
    const env=config({...approved,activation,sandbox:'fixture'});
    for(const privateTest of [false,true])assert.deepEqual(codes(env,privateTest),[bni],String(activation));
  }
});

test('QRIS only uses PTEN evidence in production, BNI still requires Sandbox',()=>{
  const env=config(approved);
  assert.deepEqual(codes(env),['QRIS',bni]);
  assert.deepEqual(codes({...env,CHECKOUT_DISABLED:'true'},true),[]);
  assert.deepEqual(codes({...env,DOKU_PRODUCTION_VERIFIED:bni+':15'}),[bni]);
  for(const key of Object.keys(approved)){
    const incomplete=config({...approved,[key]:undefined});
    assert.deepEqual(codes(incomplete),[bni],'missing '+key);
  }
  for(const change of [{activationEvidence:' '},{rehearsal:false},{channel:'QRIS_SNAP'},{active:false}]){
    assert.deepEqual(codes(config({...approved,...change}),true),[bni]);
  }
  const limited=config({...approved,releaseApproval:undefined,privatePayment:undefined});
  assert.deepEqual(codes(limited),[bni]);
  assert.deepEqual(codes(limited,true),['QRIS',bni]);
  assert.deepEqual(codes(config(approved,{...approved,channel:bni})),['QRIS']);
});

test('QRIS never appears on staging even if both credentials and evidence are mixed',()=>{
  const env={...config({...approved,sandbox:'fixture'}),BILLING_ENV:'staging',DOKU_IS_PRODUCTION:'false'};
  assert.deepEqual(codes(env),[bni]);
  assert.deepEqual(codes({...env,DOKU_CONTRACTS:'{}'}),[]);
  assert.deepEqual(codes({...env,BILLING_ENV:'production',DOKU_CONTRACTS:'{}'}).includes('QRIS'),false);
  assert.deepEqual(codes({...env,DOKU_IS_PRODUCTION:'true'}).includes('QRIS'),false);
});

test('QRIS Sandbox purchase and expiry stop before credentials or browser startup',t=>{
  const cwd=mkdtempSync(join(tmpdir(),'qris-offline-'));
  t.after(()=>rmSync(cwd,{recursive:true,force:true}));
  for(const command of ['--sandbox','--sandbox-expiry']){
    const runner=fileURLToPath(new URL('sandbox.mjs',import.meta.url));
    const result=spawnSync(process.execPath,[runner,command,'QRIS','15','--headed'],{
      cwd,encoding:'utf8',env:{PATH:process.env.PATH},timeout:10000,
    });
    assert.equal(result.status,1);
    assert.match(result.stderr,/QRIS.*--rehearse QRIS 15/);
    assert.deepEqual(readdirSync(cwd),[]);
  }
});

test('a stale QRIS quote cannot reserve stock after a status change and BNI still works',async t=>{
  const {dokuEnv}=await import('./helpers/doku.js');
  const {quote,reserve}=await import('../src/pricing.js');
  const env=dokuEnv(undefined,config(approved));
  const db=env.DB.raw,user={id:'buyer',email:'buyer@example.org'};
  t.after(()=>db.close());
  db.exec("UPDATE pricing_batches SET opened=1 WHERE id=1;INSERT INTO accounts VALUES('buyer','buyer@example.org','2026')");
  const q=await quote(env,user);
  assert.deepEqual(q.methods.map(m=>m.code),['QRIS',bni]);
  Object.assign(env,config({...approved,activation:'UPDATING',sandbox:'fixture'}));
  await assert.rejects(reserve(env,user,{...q,method:'QRIS',activation:'Approved by PTEN'}),/invalid_method/);
  for(const table of ['orders','reservations','entitlements','email_outbox']){
    assert.equal(db.prepare('SELECT count(*) n FROM '+table).get().n,0,table);
  }
  const order=await reserve(env,user,{...q,method:bni});
  assert.equal(order.method,bni);
  assert.equal(order.amount_idr,149000);
  assert.equal(order.payment_minutes,15);
  assert.equal(db.prepare('SELECT reserved FROM inventory WHERE id=1').get().reserved,1);
});

test('QRIS private test requires a grant and PTEN, stays off public inventory, and refunds once',async t=>{
  const {dokuEnv,dokuNotification}=await import('./helpers/doku.js');
  const {quote,reserve,pricing}=await import('../src/pricing.js');
  const {settle}=await import('../src/payment.js');
  const env=dokuEnv(undefined,{...config({...approved,activation:'UPDATING'}),SALES_PAUSED:'true',
    DOKU_PRIVATE_WAVE:'test',DOKU_PRODUCTION_VERIFIED:'',DOKU_METHODS_15M:'QRIS'});
  const db=env.DB.raw,user={id:'buyer',email:'buyer@example.org'};
  t.after(()=>db.close());
  db.exec("INSERT INTO accounts VALUES('buyer','buyer@example.org','2026')");
  assert.equal((await pricing(env)).can_buy,false);
  await assert.rejects(quote(env,user),/checkout_disabled/);
  db.exec(`INSERT INTO test_waves VALUES('test','2099-01-01',1,13999,'fixture');
    INSERT INTO test_grants VALUES('test','buyer','QRIS','purchase',10000,4000,0);`);
  env.DOKU_CONTRACTS=config(approved).DOKU_CONTRACTS;
  await assert.rejects(quote(env,user),/checkout_disabled/);
  db.exec("UPDATE test_waves SET budget_idr=14000");
  env.DOKU_CONTRACTS=config({...approved,activation:'Approved by DOKU'}).DOKU_CONTRACTS;
  await assert.rejects(quote(env,user),/checkout_disabled/);
  env.DOKU_CONTRACTS=config(approved).DOKU_CONTRACTS;
  const q=await quote(env,user);
  assert.equal(q.private_test,true);
  const o=await reserve(env,user,{...q,method:'QRIS'});
  assert.equal(o.test_cost,14000);
  const send=status=>settle(env,o,dokuNotification(o.order_id,{amount:10000,status,channelId:'QRIS'}));
  await send('SUCCESS');
  await send('SUCCESS');
  assert.equal(db.prepare('SELECT count(*) n FROM entitlements').get().n,1);
  assert.equal(db.prepare("SELECT count(*) n FROM email_outbox WHERE template='paid'").get().n,1);
  await send('REFUNDED');
  await send('REFUNDED');
  await send('SUCCESS');
  assert.equal(db.prepare('SELECT status FROM entitlements').get().status,'refunded');
  assert.equal(db.prepare('SELECT count(*) n FROM refunds').get().n,1);
  assert.equal((await pricing(env)).sold,0);
  assert.equal(db.prepare('SELECT count(*) n FROM reservations').get().n,0);
});
