import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createInterface} from 'node:readline';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';

export async function home(browser,f,desktop,runtime){
 const child=spawn('python3',['tests/commerce_home.py',resolve(runtime)],{cwd:resolve(desktop),env:{...process.env,KEMBAR_TEST_COMMERCE:'1',KEMBAR_BILLING_PUBLIC_KEY:f.publicKey},stdio:['pipe','pipe','inherit']});
 const done=once(child,'exit');
 const context=await browser.newContext();
 try{
  const lines=createInterface({input:child.stdout});
  const url=await Promise.race([once(lines,'line').then(([line])=>line),done.then(()=>{throw Error('Home did not start')})]);
  const email='app@example.org';
  const p=await context.newPage();context.setDefaultTimeout(10000);
  await context.route('**/*',async r=>{
    const u=new URL(r.request().url());
    if(u.hostname==='127.0.0.1')return r.continue();
    if(u.hostname==='sandbox.doku.com'){
      const id=await f.pay();return r.fulfill({status:302,headers:{location:'http://127.0.0.1:8779/payment/status/?order_id='+id}});
    }
    return r.abort();
  });
  await p.goto(url);const login=p.locator('dialog input[autocomplete=email]');await login.waitFor();
  await p.keyboard.press('Escape');assert.ok(await login.isVisible());
  await login.fill(email);await p.getByRole('button',{name:'Lanjutkan',exact:true}).click();
  const otp=p.locator('dialog input[autocomplete=one-time-code]');await otp.waitFor();
  await otp.fill('wrong');await p.getByText('Verifikasi',{exact:true}).click();
  await p.getByText('Kode salah atau kedaluwarsa.').waitFor();
  await otp.fill(f.inbox.get(email));await p.getByText('Verifikasi',{exact:true}).click();
  const badge=p.getByRole('button',{name:'1 video gratis',exact:true});await badge.waitFor();
  await p.reload();await badge.waitFor();await p.locator('#ai-byok').waitFor();
  await badge.click();const popup=context.waitForEvent('page');await p.getByText('Beli Kembar',{exact:true}).click();
  const buy=await popup;await buy.getByText(email,{exact:true}).waitFor();assert.equal(new URL(buy.url()).hash,'');
  await buy.getByText('Bayar melalui DOKU').click();await buy.getByText('Pembayaran berhasil.',{exact:true}).waitFor();
  await buy.close();await p.getByRole('button',{name:'Lisensi aktif',exact:true}).waitFor({timeout:16000});
  assert.equal(f.raw.prepare("SELECT count(*) n FROM entitlements WHERE status='active'").get().n,1);
  await p.getByRole('button',{name:'Keluar',exact:true}).click();await login.waitFor();
  assert.equal(f.raw.prepare("SELECT count(*) n FROM sessions WHERE kind='desktop'").get().n,0);
  console.log('Desktop Home OTP, persisted session, upgrade popup, automatic activation and logout OK');
 }finally{await context.close();child.stdin.end();assert.equal((await done)[0],0)}
}
