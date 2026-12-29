import {chromium} from 'playwright';
import worker from '../src/index.js';
import {postDoku,dokuNotification} from './helpers/doku.js';
import {fixture} from './helpers/local.js';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdirSync,readFileSync} from 'node:fs';
const dir='.wrangler/screens';mkdirSync(dir,{recursive:true});
const service=spawn('python3',['-u','-m','http.server','8779','--bind','127.0.0.1','--directory','../site'],{stdio:['ignore','pipe','ignore']});
let f,browser;
try{
 await Promise.race([once(service.stdout,'data'),once(service,'exit').then(()=>{throw Error('site port busy')})]);
 f=await fixture();browser=await chromium.launch({headless:true,args:['--mute-audio']});
 // Simulate hostnames locally. No requests reach staging, previews or production.
 for(const host of ['staging.kembar.web.id','preview.invalid']){
  const p=await browser.newPage(),requests=[];
  const origin='https://'+host;
  await p.route('**/*',r=>{
   const u=new URL(r.request().url());
   if(u.origin===origin&&u.pathname==='/download/')return r.fulfill({contentType:'text/html',body:readFileSync('../site/download/index.html')});
   if(u.origin===origin&&u.pathname==='/assets/commerce.js')return r.fulfill({contentType:'text/javascript',body:readFileSync('../site/assets/commerce.js')});
   if(u.pathname==='/v1/releases'){
    requests.push(u.origin);
    return r.fulfill({headers:{'access-control-allow-origin':origin,'access-control-allow-credentials':'true','access-control-allow-headers':'content-type'},json:[{platform:'macos',file:'Kembar.dmg',size:10000}]});
   }
   return r.abort();
  });
  await p.goto(origin+'/download/?lang=en');
  await p.locator('main .action, main [role=alert]').first().waitFor({timeout:5000});
  if(host==='staging.kembar.web.id'){
   assert.deepEqual([...new Set(requests)],['https://api-staging.kembar.web.id'],'staging must use its own billing API');
   assert.equal(await p.getByText('Download macOS').getAttribute('href'),'https://download-staging.kembar.web.id/v1/download/Kembar.dmg');
  }else{
   assert.deepEqual(requests,[],'unknown hosts must not send billing requests');
   assert.equal(await p.getByText('Download macOS').count(),0);
  }
  await p.close();
 }
 if(process.argv[2])await (await import('./home.mjs')).home(browser,f,process.argv[2],process.argv[3]);
 f.env.DOKU_METHODS_15M='VIRTUAL_ACCOUNT_BCA,QRIS,PEER_TO_PEER_AKULAKU';f.env.DOKU_LONG_METHODS='ONLINE_TO_OFFLINE_ALFA:60';
 for(const width of [390,1440]){
  const p=await browser.newPage({viewport:{width,height:900}}),errors=[];
  p.setDefaultTimeout(6000);p.on('pageerror',err=>errors.push(err.message));
  await p.route('**/*',r=>new URL(r.request().url()).hostname==='127.0.0.1'?r.continue():r.abort());
  const go=async path=>{await p.goto('http://127.0.0.1:8779/'+path);await p.waitForLoadState('domcontentloaded')};
  const shot=async label=>{
   await p.screenshot({path:dir+'/'+width+'-'+label+'.png'});
   assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),label+' overflow');
  };
  await go('id/');await p.locator('#offer progress').waitFor();await p.locator('.hero:not(.opening)').waitFor();await shot('hero');
  await go('pricing/?lang=en');await p.getByText('Buy Kembar').click();
  let email=width===390?'mobile@example.org':f.env.ADMIN_EMAIL;
  await p.locator('input[type=email]').fill(email);await p.getByText('Send code').click();
  await p.locator("input[autocomplete=one-time-code]").waitFor();
  await p.locator('input[autocomplete=one-time-code]').fill(f.inbox.get(email));await p.getByText('Verify',{exact:true}).click();
  await p.getByText('Pay with DOKU').waitFor();await shot('checkout');if(width===390){await p.setViewportSize({width:844,height:390});await shot('landscape');await p.setViewportSize({width,height:900})}
  const lastOrder=()=>f.raw.prepare('SELECT * FROM orders WHERE email=? ORDER BY rowid DESC LIMIT 1').get(email);
  const entitlement=()=>f.raw.prepare('SELECT status,activated_at FROM entitlements WHERE order_id=?').get(lastOrder().order_id);
  const pay=p.getByText('Pay with DOKU');
  const retry=p.getByText('Review checkout');
  const choose=p.getByRole('combobox',{name:'Payment method'});
  assert.deepEqual(await choose.locator('option').allTextContents(),['Choose a method','BCA Virtual Account · 15 min','QRIS · 15 min','Alfa Group · 60 min','Akulaku · 15 min']);
  assert.equal(await choose.locator('optgroup').count(),4);
  await choose.selectOption('PEER_TO_PEER_AKULAKU');
  const phone=p.locator('input[name=phone]');await phone.fill('6281234567890');
  await pay.click();assert.equal(lastOrder(),undefined);await shot('buyer');
  await choose.selectOption('');assert.equal(await phone.count(),0);
  assert.equal(await p.evaluate(()=>JSON.stringify([localStorage,sessionStorage]).includes('6281234567890')),false);
  await pay.click();assert.equal(lastOrder(),undefined);
  await choose.selectOption('QRIS');
  if(width===390){
   // A definitive rejection by Checkout releases the hold and permits a fresh quote.
   const transport=globalThis.fetch;
   try{
    globalThis.fetch=(url,opts)=>url==='https://api-sandbox.doku.com/checkout/v1/payment'?Response.json({},{status:400}):transport(url,opts);
    await pay.click();await p.getByRole('heading',{name:/failed/i}).waitFor();
    assert.equal(lastOrder().status,'failed');assert.equal(entitlement(),undefined);
    assert.equal(await retry.count(),1,'rejected checkout needs a route back to a new quote');
   }finally{globalThis.fetch=transport}
   await retry.click();await pay.waitFor();
  }
  await choose.selectOption(width===390?'VIRTUAL_ACCOUNT_BCA':'ONLINE_TO_OFFLINE_ALFA');
  // Redirect before webhook delivery. The query string is never proof of payment.
  await p.route('https://sandbox.doku.com/**',async r=>{
   const id=lastOrder().order_id;
   await r.fulfill({status:302,headers:{location:'http://127.0.0.1:8779/payment/status/?order_id='+id+'&status=SUCCESS'}});
  });
  const pending=p.getByText(/Awaiting confirmation/);
  if(width===1440){
   // The worker made a real fixture order, but the browser lost its response.
   await p.evaluate(()=>{
    const send=window.fetch;
    window.fetch=async (url,options)=>{
     const response=await send(url,options);
     if(new URL(url,location.href).pathname==='/v1/checkout'&&response.ok)throw new TypeError('lost response');
     return response;
    };
   });
  }
  await pay.click();await pending.waitFor();
  const id=lastOrder().order_id;
  assert.equal(lastOrder().payment_minutes,width===390?15:60);
  await p.getByText('Change method').click();await p.getByText(/You can change methods/).waitFor();
  assert.equal(lastOrder().order_id,id);
  assert.equal(entitlement(),undefined);assert.equal(await retry.count(),0);
  if(width===1440){
   assert.equal(f.raw.prepare('SELECT count(*) AS n FROM orders WHERE email=?').get(email).n,1);
   await p.getByText('Continue to DOKU').click();await pending.waitFor();
   // An expired desktop-only session must return to exactly this order after OTP.
   await p.evaluate(()=>sessionStorage.setItem('kembar.checkout','1'));
   f.raw.exec('UPDATE otp_challenges SET sent=0');await p.reload();
   await p.locator('input[type=email]').fill(email);await p.getByText('Send code').click();
   await p.locator('input[autocomplete=one-time-code]').waitFor();
   await p.locator('input[autocomplete=one-time-code]').fill(f.inbox.get(email));await p.getByText('Verify',{exact:true}).click();
   await pending.waitFor();assert.equal(new URL(p.url()).searchParams.get('order_id'),id);
   assert.equal(f.raw.prepare('SELECT count(*) AS n FROM orders WHERE email=?').get(email).n,1);
  }
  await go('buy/');await pending.waitFor();assert.equal(lastOrder().order_id,id);
  if(width===390){
   await postDoku(worker,f.env,dokuNotification(id,{status:'EXPIRED',amount:lastOrder().amount_idr}));
   await p.reload();await retry.waitFor();assert.equal(lastOrder().status,'expired');assert.equal(entitlement(),undefined);
   await retry.click();await choose.selectOption('QRIS');await pay.click();await pending.waitFor();assert.notEqual(lastOrder().order_id,id);
   await postDoku(worker,f.env,dokuNotification(lastOrder().order_id,{amount:1,channelId:'QRIS'}));
   await p.reload();await p.getByText(/Do not pay again/).waitFor();assert.equal(entitlement(),undefined);
   assert.equal(await retry.count(),0);assert.equal(await p.getByText('Continue to DOKU').count(),0);
   await f.pay();await p.reload();await p.getByText(/Do not pay again/).waitFor();assert.equal(entitlement(),undefined);
   // Start the independent happy path with a new account, leaving the mismatch untouched.
   const fresh='clean@example.org';await go('login/?next=/buy/');
   await p.locator('input[type=email]').fill(fresh);await p.getByText('Send code').click();
   await p.locator('input[autocomplete=one-time-code]').waitFor();
   await p.locator('input[autocomplete=one-time-code]').fill(f.inbox.get(fresh));await p.getByText('Verify',{exact:true}).click();
   email=fresh;await choose.selectOption('QRIS');await pay.click();await pending.waitFor();
  }else{
   let interrupted=false;
   await p.route('**/v1/orders/'+id,r=>{
    if(!interrupted&&r.request().method()==='GET'){interrupted=true;return r.abort()}
    return r.continue();
   });
   await p.reload();await p.locator('[role=alert]').waitFor();assert.equal(interrupted,true);
   assert.equal(await retry.count(),0);assert.equal(await pay.count(),0);
  }
  await f.pay();await p.getByText('Payment received.').waitFor({timeout:10000});await shot('paid');
  assert.equal(await p.getByRole('link',{name:'Download Kembar',exact:true}).count(),1);
  assert.equal(entitlement().status,'unactivated');assert.equal(entitlement().activated_at,null);
  await p.getByText('View license').click();await p.getByText('Order history').waitFor();await shot('account');
  await go('download/');await p.getByText('Not yet available.').first().waitFor();await shot('download');
  if(width===1440){await go('admin/');await p.locator('input[type=password]').fill(f.env.ADMIN_TOKEN);await p.getByText('Masuk').click();await p.getByRole('heading',{name:'Pelanggan',exact:true}).waitFor();await shot('admin')}
  for(const key of ['privacy','terms','refund','help','ai','requirements','installation']){await go(key+'/');await p.locator('h1').waitFor()}
  assert.deepEqual(errors,[]);await p.close();console.log(width,'browser flow OK');
 }
}finally{await browser?.close();f?.close();service.kill()}
