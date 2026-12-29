// Playwright routes every request to synthetic HTML. No provider requests.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { driveWallet, wallets } from './helpers/sandbox-wallet.js';

const browser=await chromium.launch({args:['--mute-audio']});
const invoice='kb'+'d'.repeat(27);
const state=()=>({status:'pending',confirmed:false,deadline:Date.now()+60000});
const simulation='https://sandbox.doku.com';
const hosted='https://staging.doku.com/payment/page';
const tester='08'+'0'.repeat(9);
try {
 for(const width of [390,1440]) {
  const context=await browser.newContext({viewport:{width,height:860}});
  context.setDefaultTimeout(3500);
  const page=await context.newPage(), sim=await context.newPage();
  for(const changed of [false,true,'phone','error']) {
    const amount=changed===true?'149001':'149000';
    const inquiry=wallets.get('EMONEY_OVO').url;
    const payment=inquiry.replace('/inquiry','/payment');
    const checkout='Invoice Number: '+invoice+'<br>Total Payment<br>IDR 149.000<br>';
    const dana=simulation+'/simulator/dana/';
    const pages=new Map([
      [hosted,checkout+'e-Wallet<br>OVO<br>Please Fill this Form<input placeholder="Input your phone number"><button onclick="location.href=\'/wait\'">Pay Now</button>'],
      ['https://staging.doku.com/wait',checkout+'<div>Payment in Progress</div>Complete your payment on OVO app within 45 Seconds'+(changed==='error'?'<div>Unknown Error</div><button>TRY AGAIN</button>':'')],
      [inquiry,'Active '+tester+'<br><input id="ovo_phone_number"><input id="merchantInvoice"><button onclick="location.href=\''+payment+'\'"><span style="text-transform:uppercase">Inquiry</span></button>'],
      [payment,`OVO Simulator<br>Invoice Number:<br>${invoice}<br>Transaction Amount:<br>IDR ${amount}<br>Phone Number:<br>${tester}${changed==='phone'?'9':''}
       <select><option>Pay with OVO Cash</option><option>Pay with OVO Points</option></select>
       <button onclick="window.paid=(window.paid||0)+1"><span style="text-transform:uppercase">Pay Now</span></button>`],
      [dana+'activation',`<button onclick="t.hidden=false">Show test account</button>
       <table hidden id="t"><tr><td>Success Payment</td><td>${tester}</td></tr></table>
       <input id="phone"><button onclick="location.href='login'">NEXT</button>`],
      [dana+'login',`<button onclick="t.hidden=false">Show test PIN</button>
       <table hidden id="t"><tr><td>Valid</td><td>${'0'.repeat(6)}</td></tr></table>
       ${'<input>'.repeat(6)}
       <script>document.oninput=e=>{if(e.target.value.length===6) location.href='payment-detail'}</script>`],
      [dana+'payment-detail',`DANA Balance<br>Total Amount<br>Rp 149.${amount.slice(-3)}<br>
       <button onclick="location.href='payment-result'">PAY</button>`],
      [dana+'payment-result','Payment Successful<button onclick="window.paid=(window.paid||0)+1">OK</button>']
    ]);
    await context.route('**/*',route=>pages.has(route.request().url())?
      route.fulfill({contentType:'text/html',body:pages.get(route.request().url())}):route.abort());
    await page.goto(hosted);await sim.goto(inquiry);
    await assert.rejects(driveWallet(page,sim,'EMONEY_OVO',invoice,state,false),/echo/);
    const steps=[];
    const submit=driveWallet(page,sim,'EMONEY_OVO',invoice,state,true,label=>steps.push(label));
    if(changed==='error'){
      await assert.rejects(submit,/window closed/);
      assert.equal(sim.url(),inquiry);
      await context.unrouteAll();
      continue;
    }
    if(changed)await assert.rejects(submit,changed==='phone'?/tester/:/invoice or amount/);else await submit;
    assert.equal(await sim.evaluate(()=>window.paid||0),changed?0:1);
    assert.deepEqual(steps,['OVO hosted form','OVO approval window','OVO inquiry','OVO Cash confirmation']);
    if(changed==='phone'){await context.unrouteAll();continue}
    await page.goto(dana+'activation');
    steps.length=0;
    const pay=driveWallet(page,null,'EMONEY_DANA',invoice,()=>page.url().endsWith('payment-result')?{...state(),status:'paid',confirmed:true}:state(),true,label=>steps.push(label));
    if(changed)await assert.rejects(pay,/total/);else await pay;
    assert.deepEqual(steps,['DANA account','DANA test authorization','DANA payment',...(changed?[]:['DANA result'])]);
    assert.equal(page.url(),dana+(changed?'payment-detail':'payment-result'));
    assert.equal(await page.evaluate(()=>window.paid||0),changed?0:1);
    await context.unrouteAll();
  }
  await context.close();
  console.log(width,'OVO and DANA controls, single submit and mismatched bill refusal OK');
 }
} finally { await browser.close(); }
