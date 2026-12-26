import {chromium} from 'playwright';
import {fixture} from './helpers/local.js';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdirSync} from 'node:fs';
const dir='.wrangler/screens';mkdirSync(dir,{recursive:true});
const service=spawn('python3',['-u','-m','http.server','8779','--bind','127.0.0.1','--directory','../site'],{stdio:['ignore','pipe','ignore']});
let f,browser;
try{
 await Promise.race([once(service.stdout,'data'),once(service,'exit').then(()=>{throw Error('site port busy')})]);
 f=await fixture();browser=await chromium.launch({headless:true});
 if(process.argv[2])await (await import('./home.mjs')).home(browser,f,process.argv[2],process.argv[3]);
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
  const email=width===390?'mobile@example.org':f.env.ADMIN_EMAIL;
  await p.locator('input[type=email]').fill(email);await p.getByText('Send code').click();
  await p.locator("input[autocomplete=one-time-code]").waitFor();
  await p.locator('input[autocomplete=one-time-code]').fill(f.inbox.get(email));await p.getByText('Verify',{exact:true}).click();
  await p.getByText('Pay with DOKU').waitFor();await shot('checkout');
  await p.route('https://sandbox.doku.com/**',async r=>{const id=await f.pay();await r.fulfill({status:302,headers:{location:'http://127.0.0.1:8779/payment/status/?order_id='+id}})});
  await p.getByText('Pay with DOKU').click();await p.getByText('Payment received.').waitFor();await shot('paid');
  await p.getByText('View license').click();await p.getByText('Order history').waitFor();await shot('account');
  await go('download/');await p.getByText('Not yet available.').first().waitFor();await shot('download');
  if(width===1440){await go('admin/');await p.locator('input[type=password]').fill(f.env.ADMIN_TOKEN);await p.getByText('Masuk').click();await p.getByText('Pelanggan',{exact:true}).waitFor();await shot('admin')}
  for(const key of ['privacy','terms','refund','help','ai','requirements','installation']){await go(key+'/');await p.locator('h1').waitFor()}
  assert.deepEqual(errors,[]);await p.close();console.log(width,'browser flow OK');
 }
}finally{await browser?.close();f?.close();service.kill()}
