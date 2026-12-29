// Run from the web root after installing billing's dev dependencies and its Chromium.
// Serve only checked-in assets and fixtures. No server, credentials or external requests.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
const {chromium}=createRequire(new URL('../billing/package.json',import.meta.url))('playwright');
const site=new URL('../site/',import.meta.url);
const types={html:'text/html',css:'text/css',js:'text/javascript',svg:'image/svg+xml'};
const origin='http://127.0.0.1:8765';
const whatsapp='https://chat.whatsapp.com/FOxcIVLGKVr0ABbTK3qUU3';
const batch={id:1,capacity:10,sold:0,reserved:0,available:10,idr:149000,next:{idr:159000},regular:{idr:199000},can_buy:false};
const mac={platform:'macos',version:'0.1.6',file:'Kembar-0.1.6-macos-arm64.zip',size:950000000,
  requirements:'Apple Silicon · macOS 15+',sha256:'a'.repeat(64),released:'2026-12-29'};
const browser=await chromium.launch({headless:true});
try{
 for(const [lang,width] of [['id',320],['en',320],['id',390],['en',390],['id',1440],['en',1440]]){
  const p=await browser.newPage({viewport:{width,height:850}});
  p.setDefaultTimeout(4000);
  let releases=[],pricing=batch;
  const errors=[],joins=[];
  p.on('pageerror',err=>errors.push(err.message));
  await p.route('**/*',r=>{
   const u=new URL(r.request().url());
   if(u.origin==='https://chat.whatsapp.com'){joins.push(u.href);return r.fulfill({contentType:'text/html',body:'<main>WhatsApp invite fixture</main>'})}
   if(u.origin==='http://127.0.0.1:8789'){
    const headers={'access-control-allow-origin':origin,'access-control-allow-credentials':'true','access-control-allow-headers':'content-type'};
    if(r.request().method()==='OPTIONS')return r.fulfill({headers,status:204});
    if(u.pathname==='/v1/me')return r.fulfill({headers,status:401,json:{error:'login_required'}});
    const data=u.pathname==='/v1/releases'?releases:u.pathname==='/v1/pricing'?pricing:null;
    if(data===null)return r.fulfill({headers,status:503,json:{error:'unavailable'}});
    return r.fulfill({headers,json:data});
   }
   if(u.origin!==origin)return r.abort();
   const file=u.pathname.slice(1)+(u.pathname.endsWith('/')?'index.html':'');
   const contentType=types[file.split('.').pop()];
   if(!contentType)return r.abort();
   return r.fulfill({contentType,body:readFileSync(new URL(file,site))});
  });
  const go=async page=>{
   await p.goto(origin+'/'+page+'?lang='+lang+'&kembar_test=1');
   await p.locator('main').waitFor();
  };
  const content=()=>p.locator('main').innerText();
  const count=selector=>p.locator('main '+selector).count();
  const checkWidth=async page=>assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),page+' overflow');
  const checkJoinLayout=async()=>{
   const box=await p.evaluate(()=>{
    const a=document.querySelector('main .join-whatsapp.action'),r=a.getBoundingClientRect(),range=document.createRange();
    range.selectNodeContents(a.querySelector('span')||a);
    const text=range.getBoundingClientRect(),style=getComputedStyle(a);
    return {height:r.height,labelHeight:text.height,lineHeight:parseFloat(style.lineHeight),centerDelta:Math.abs(r.top+r.height/2-text.top-text.height/2),color:style.color,background:style.backgroundColor};
   });
   assert.ok(box.centerDelta<=2,'WhatsApp label must be vertically centered: '+JSON.stringify(box));
   const maxHeight=box.labelHeight>box.lineHeight*1.5?84:64;
   assert.ok(box.height>=48&&box.height<=maxHeight,'WhatsApp button must have a proportional touch target: '+JSON.stringify(box));
   const luminance=rgb=>rgb.match(/[\d.]+/g).slice(0,3).map(Number).map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
   const light=luminance(box.color),dark=luminance(box.background);
   assert.ok((Math.max(light,dark)+.05)/(Math.min(light,dark)+.05)>=4.5,'WhatsApp label contrast must be readable');
   assert.equal(await p.locator('main .action.join-whatsapp svg[aria-hidden="true"]').count(),1,'WhatsApp icon is present and decorative');
  };
  await go('requirements/');
  assert.match(await content(),/Apple Silicon.*macOS 15/);
  assert.match(await content(),/Windows 11 x64/);
  for(const [page,checks] of Object.entries({
    installation:[/SHA-256/,/ZIP/,/Applications/,/MSI/],ai:[/API/,/trial/i],
    privacy:[/DOKU/,/Resend/,/billing/],terms:[/365/,/offline/i],refund:[/refund/i,/OTP/],help:[/OTP/,/API key/]
  })){
   await go(page+'/');
   for(const pattern of checks)assert.match(await content(),pattern);
   await checkWidth(page);
  }
  assert.equal(await count('a[href^="mailto:"]'),1);
  for(const path of [lang==='id'?'id/':'','pricing/']){
   await go(path);await p.locator('progress').waitFor();
   assert.match(await content(),/149\.000/);
   assert.equal(await count('a[href^="/buy/"]'),0,'closed batch must not display checkout');
   assert.match(await content(),/Penjualan ditutup|Sales closed/);
   assert.match(await content(),/Kuota batch ini 10|Batch capacity 10/);
   assert.doesNotMatch(await content(),/Download Kembar (Gratis|Free)/);
   const waitlist=p.locator('main .action.join-whatsapp');
   assert.equal(await waitlist.innerText(),path==='pricing/'?(lang==='id'?'Gabung waitlist':'Join waitlist'):(lang==='id'?'Gabung grup WhatsApp':'Join WhatsApp group'),'label must state the destination on landing and preserve pricing copy');
   assert.equal(await waitlist.getAttribute('href'),whatsapp,'waitlist must open the group directly');
   assert.equal(await waitlist.getAttribute('target'),null,'keep direct WhatsApp navigation in the same tab');
   if(path==='pricing/')assert.ok(await count('a[href^="/download/"]'),'pricing keeps installer access');
   else{
    await checkJoinLayout();
    await waitlist.hover();
    await checkJoinLayout();
    await p.locator('#offer a[href="/ai/"]').focus();
    await p.keyboard.press('Tab');
    const focus=await p.evaluate(()=>{const a=document.querySelector('#offer .waitlist-action'),s=getComputedStyle(a);return {active:document.activeElement===a,visible:a.matches(':focus-visible'),width:parseFloat(s.outlineWidth),offset:parseFloat(s.outlineOffset)}});
    assert.ok(focus.active&&focus.visible&&focus.width>=2&&focus.offset>=2,'keyboard focus must be visible: '+JSON.stringify(focus));
    await checkJoinLayout();
    assert.equal(await p.locator('a[href^="/login/"],a[href^="/account/"]').count(),0,'landing must not expose login or account');
    assert.equal(await count('a[href^="/download/"]'),0,'landing must not expose installer buttons');
    assert.doesNotMatch(await content(),/Cek installer|Check availability/);
    await waitlist.click();
    assert.equal(p.url(),whatsapp,'join click must navigate straight to the group in this tab');
    assert.deepEqual(joins,[whatsapp]);
   }
   await checkWidth(path);
  }
  pricing={...batch,can_buy:'false'};await go('pricing/');await p.locator('progress').waitFor();
  assert.equal(await count('a[href^="/buy/"]'),0,'only explicit boolean true may display checkout');
  await go('download/');
  const unavailable=lang==='id'?'Belum tersedia.':'Not yet available.';
  await p.getByText(unavailable,{exact:true}).first().waitFor();
  assert.equal(await p.getByText(unavailable,{exact:true}).count(),2);
  assert.match(await content(),/Apple Silicon.*macOS 15/);
  assert.match(await content(),/Windows 11 x64/);
  assert.equal(await count('a[href*="/v1/download/"]'),0);
  releases=[mac];await go('download/');
  await p.getByText('Download macOS',{exact:true}).waitFor();
  assert.equal(await p.getByText(unavailable,{exact:true}).count(),1);
  assert.equal(await count('a[href*="/v1/download/"]'),1);
  assert.equal(await p.getByText('Download macOS',{exact:true}).getAttribute('href'),'http://127.0.0.1:8789/v1/download/'+mac.file);
  assert.match(await content(),/SHA-256 a{64}/);
  await checkWidth('mac download');
  releases=null;await go('download/');
  await p.locator('[role=alert]').waitFor();
  assert.equal(await count('a[href*="/v1/download/"]'),0);
  assert.equal(await p.locator('main .action.join-whatsapp').getAttribute('href'),whatsapp);
  pricing={...batch,can_buy:true,idr:152000};await go('pricing/');
  await p.locator('a[href="/buy/"]').waitFor();assert.match(await content(),/152\.000/);
  pricing=null;await go('pricing/');
  await p.getByText(/Harga belum tersedia|Pricing is unavailable/).waitFor();
  assert.equal(await count('a[href="/buy/"]'),0);
  assert.doesNotMatch(await content(),/149\.000|152\.000/);
  await go(lang==='id'?'id/':'');
  await p.getByText(/Harga belum tersedia|Pricing is unavailable/).waitFor();
  assert.equal(await count('a[href^="/download/"]'),0,'offline landing must not restore installer buttons');
  assert.equal(await p.locator('main .action.join-whatsapp').getAttribute('href'),whatsapp,'offline visitors can still join');
  await checkJoinLayout();
  await checkWidth('offline landing');
  assert.deepEqual(errors,[]);
  await p.close();console.log(lang,width,'guides, closed/open pricing, empty/Mac-only releases and offline errors passed');
 }
}finally{await browser.close()}
