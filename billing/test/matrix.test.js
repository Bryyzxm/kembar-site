import {test} from 'node:test';
import assert from 'node:assert/strict';
import {catalog,checkoutMethods} from '../src/channels.js';
import {dokuEnv,dokuNotification} from './helpers/doku.js';
import {reserve,quote,pricing} from '../src/pricing.js';
import {settle} from '../src/payment.js';
import {count} from './helpers/d1.js';

test('catalog and method-specific production evidence',()=>{
 assert.equal(catalog.size,30);
 assert.deepEqual(Array.from({length:9},(_,n)=>[...catalog.values()].filter(c=>c.wave===n).length),[5,1,6,4,3,5,2,3,1]);
 assert.ok(!catalog.has('VIRTUAL_ACCOUNT_MAYBANK'));
 for(const {code,wave} of catalog.values()){
   const proof={minutes:15,min:10000,max:149000,fee:3000,kinds:['purchase'],active:true,channel:code,personal:true,sandbox:'ok',staging:'ok',review:'ok',privatePayment:'ok',settlement:'ok',refund:'ok',desktop:'ok',releaseApproval:'ok'};
   if(code==='QRIS'){
     delete proof.sandbox;
     Object.assign(proof,{activation:'Approved by PTEN',activationEvidence:'fixture',rehearsal:'fixture'});
   }
   const env={BILLING_ENV:'production',DOKU_IS_PRODUCTION:'true',DOKU_METHODS_15M:code,DOKU_PRODUCTION_VERIFIED:code+':15',DOKU_CONTRACTS:JSON.stringify({[code]:proof})};
   const eligible=wave>0?1:0;
   for(const amount of [0,-1,0.5,9999,149001])assert.equal(checkoutMethods(env,'purchase',amount).length,0);
   for(const amount of [10000,149000])assert.equal(checkoutMethods(env,'purchase',amount).length,eligible,'Personal gate '+code);
   assert.equal(checkoutMethods(env,'renewal',149000).length,0);
   for(const missing of Object.keys(proof)){
     env.DOKU_CONTRACTS=JSON.stringify({[code]:{...proof,[missing]:undefined}});
     assert.equal(checkoutMethods(env,'purchase',149000).length,0,code+' missing '+missing);
   }
 }
});
for(const {code,fields,lineItems} of catalog.values())test('local transition matrix '+code,async()=>{
 const env=dokuEnv(undefined,{DOKU_METHODS_15M:code,DOKU_PRODUCT_IMAGE:'https://example.org/p.png',DOKU_PRODUCT_CATEGORY:'fixture'});
 const db=env.DB.raw,user={id:'tester',email:'fixture@example.org'};
 db.exec("UPDATE pricing_batches SET opened=1 WHERE id=1;INSERT INTO accounts VALUES('tester','fixture@example.org','2026')");
 const values={name:'Nama',last_name:'Uji',address:'Jalan Uji',city:'Bogor',state:'Jawa Barat',postcode:'12345',phone:'6281234567890'};
 const buyer=Object.fromEntries(fields.map(k=>[k,values[k]]));
 const q=await quote(env,user);assert.deepEqual(q.methods.map(m=>m.code),[code]);
 const create=()=>reserve(env,user,{...q,method:code,buyer});
 const event=(o,status)=>settle(env,o,dokuNotification(o.order_id,{amount:q.amount,status,channelId:code}));
 const o=await create();assert.equal(o.status,'pending');assert.equal(Boolean(o.data.line_items),lineItems);
 await assert.rejects(create(),/checkout_unavailable/);
 for(const state of ['PENDING','FAILED','TIMEOUT','REDIRECT','FAILED']){
   await event(o,state);assert.equal((await pricing(env)).reserved,1,'nonfinal keeps slot');assert.equal(count(env.DB,'entitlements'),0);
 }
 await event(o,'EXPIRED');assert.equal((await pricing(env)).reserved,0);
 const next=await create();env.CHECKOUT_DISABLED='true';await assert.rejects(create(),/checkout_disabled/);
 await Promise.all([event(next,'SUCCESS'),event(next,'SUCCESS')]);
 assert.equal(count(env.DB,'entitlements'),1);assert.equal(count(env.DB,'email_outbox',"template='paid'"),1);
 assert.equal((await pricing(env)).sold,1);assert.equal((await pricing(env)).reserved,0);
 await event(next,'PARTIAL_REFUNDED');assert.equal(count(env.DB,'entitlements',"status='unactivated'"),1);
 await event(next,'REFUNDED');await event(next,'SUCCESS');assert.equal(count(env.DB,'entitlements',"status='refunded'"),1);
 assert.equal(count(env.DB,'refunds'),1);db.close();
});

import { postDoku } from './helpers/doku.js';
import worker from '../src/index.js';
for (const code of ['QRIS','EMONEY_DOKU','EMONEY_DANA','EMONEY_OVO','EMONEY_SHOPEE_PAY','EMONEY_LINKAJA']) {
  test('signed wallet webhook after browser exit '+code,async t=>{
    for (const fault of ['wrong_amount','wrong_channel','expired','success']) {
      const env=dokuEnv(undefined,{DOKU_METHODS_15M:code});
      const db=env.DB.raw, user={id:'tester',email:'fixture@example.org'};
      t.after(()=>db.close());
      db.exec("UPDATE pricing_batches SET opened=1 WHERE id=1;INSERT INTO accounts VALUES('tester','fixture@example.org','2026')");
      const q=await quote(env,user);
      const order=await reserve(env,user,{...q,method:code});
      assert.deepEqual(order.data.customer,{email:user.email});
      const payload=(status,extra={})=>dokuNotification(order.order_id,{status,amount:149000,channelId:code,...extra});
      const send=(data,options)=>postDoku(worker,env,data,options);
      const result=()=>[count(env.DB,'entitlements'),count(env.DB,'email_outbox',"template='paid'"),db.prepare('SELECT sold,reserved FROM inventory WHERE id=1').get()];
      const check=(sold,reserved)=>{
        const [grants,receipts,stock]=result();
        assert.deepEqual([grants,receipts,stock.sold,stock.reserved],[sold,sold,sold,reserved],code+' '+fault);
      };
      assert.equal((await send(payload('SUCCESS'),{rawBody:'{}'})).response.status,403);
      check(0,1);
      assert.equal((await send(payload('FAILED'))).response.status,200);
      check(0,1);
      if(fault==='expired'){
        await send(payload('EXPIRED'));check(0,0);
        await send(payload('SUCCESS'));check(0,0);
      }else if(fault==='success'){
        const {signed,response}=await send(payload('SUCCESS'));
        assert.equal(response.status,200);check(1,0);
        const repeat=await worker.fetch(new Request('https://billing.example/webhook/doku',{method:'POST',...signed}),env);
        assert.equal(repeat.status,200);check(1,0);
        await send(payload('SUCCESS'));check(1,0);
        assert.equal(db.prepare('SELECT status FROM entitlements').get().status,'unactivated');
      }else{
        await send(payload('SUCCESS',fault==='wrong_amount'?{amount:149001}:{channelId:code==='QRIS'?'EMONEY_DANA':'QRIS'}));
        assert.equal(db.prepare('SELECT review_reason FROM orders').get().review_reason,fault);
        check(0,1);
      }
    }
  });
}
