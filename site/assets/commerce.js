const params=new URLSearchParams(location.search), landing=document.querySelector('#offer');
const root=landing||document.querySelector('#commerce'),page=location.pathname.split('/')[1];
const lang=landing?document.documentElement.lang:params.get('lang')||localStorage.getItem('kembar.lang')||'id';
const t=(id,en)=>lang==='en'?en:id;
// Never share production checkout or measurement endpoints with preview builds.
const local=['127.0.0.1','localhost'].includes(location.hostname);
const endpoints={
 'https://kembar.web.id':['https://api.kembar.web.id','https://download.kembar.web.id'],
 'https://staging.kembar.web.id':['https://api-staging.kembar.web.id','https://download-staging.kembar.web.id']
};
const [api,downloads=api]=local?['http://127.0.0.1:8789']:endpoints[location.origin]||[];
const price=(amount,currency='IDR')=>new Intl.NumberFormat('id-ID',{style:'currency',currency,maximumFractionDigits:currency==='IDR'?0:2}).format(currency==='IDR'?amount:amount/100);
const date=s=>s?new Date(s).toLocaleString(lang==='en'?'en-US':'id-ID'):'—';
function add(tag,text,parent=root){const el=document.createElement(tag);el.textContent=text;parent.append(el);return el}
function link(text,path,parent=root,primary=true){const a=add('a',text,parent);a.href=path;if(primary)a.className='action';return a}
const actionIcons={
 whatsapp:'M12 2.2a9.8 9.8 0 0 0-8.4 14.9L2.3 21.7l4.7-1.2A9.8 9.8 0 1 0 12 2.2Zm0 17.9a8.1 8.1 0 0 1-4.1-1.1l-.3-.2-2.8.7.8-2.7-.2-.3A8.1 8.1 0 1 1 12 20.1Zm4.5-6c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.7.8-.8 1-.3.2-.5.1a6.6 6.6 0 0 1-3.3-2.9c-.2-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6.5-.1 1.5-.6 1.7-1.2s.2-1.1.2-1.2-.2-.2-.5-.3Z',
 send:'M21 3 3 10l8 3 3 8 7-18ZM11 13 21 3',
 verify:'M12 2 4 5v6q0 7 8 11 8-4 8-11V5z M8.5 11.5l2.5 2.5 4.5-5',
 edit:'M4 16 16 4a2.83 2.83 0 0 1 4 4L8 20l-5 1z M14 6l4 4',
 resend:'M3 10a9 9 0 1 1 1 7M3 4v6h6',
 lock:'M7 10V7a5 5 0 0 1 10 0v3M6 10h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2ZM12 14v3',
 exit:'M10 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h5M9 12h12m-5-5 5 5-5 5',
 search:'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0ZM15 15l6 6',
 grant:'M12 5v14M5 12h14',
 extend:'M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0ZM12 7v5l3 2',
 revoke:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM6 6l12 12',
 pause:'M8 5v14M16 5v14',resume:'M6 4v16l13-8Z',
 receipt:'M5 3h14v18l-3.5-2-3.5 2-3.5-2L5 21ZM9 8h6M9 13h4'
};
function button(text,fn,parent=root,icon,tone='secondary'){
 const b=add('button',text,parent);
 b.type='button';
 if(icon){
   b.className='k-action '+tone;
   b.dataset.icon=icon;
   const ns='http://www.w3.org/2000/svg';
   const svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');
   svg.setAttribute('viewBox','0 0 24 24');
   svg.setAttribute('aria-hidden','true');
   path.setAttribute('d',actionIcons[icon]);
   svg.append(path);b.prepend(svg);
 }
 b.onclick=async()=>{
   b.disabled=true;
   if(icon)b.setAttribute('aria-busy','true');
   try{await fn()}catch(err){error(err)}
   finally{b.disabled=false;if(icon)b.removeAttribute('aria-busy')}
 };
 return b;
}
function field(label,type='text',parent=root){const el=add('input','',add('label',label,parent));el.type=type;el.required=true;return el}
let adminToken;
const viewing=()=>['account','payment'].includes(page)&&sessionStorage.getItem('kembar.dashboard')==='1';
const wibDay=ms=>new Date(ms+7*3600000).toISOString().slice(0,10);
const through=end=>new Date(Date.parse(end)-1).toLocaleDateString(t('id-ID','en-GB'),{dateStyle:'long',timeZone:'Asia/Jakarta'})+' WIB';
async function request(path,body,method=body?'POST':'GET'){
 if(!api)throw Error('unconfigured_site');
 const handoff=['buy','renew','payment'].includes(page)&&sessionStorage.getItem('kembar.checkout')==='1';
 const res=await fetch(api+'/v1/'+path,{method,credentials:'include',headers:{'Content-Type':'application/json',...(viewing()&&(['access','orders','auth/logout'].includes(path)||path.startsWith('orders/'))?{'X-Kembar-Dashboard':'1'}:{}),...(handoff?{'X-Kembar-Checkout':'1'}:{}),...(adminToken&&path.startsWith('admin/')?{'X-Kembar-Admin':adminToken}:{})},body:body?JSON.stringify(body):undefined});
 const data=await res.json();
 if(!res.ok){if(data.order_id)location.assign('/payment/status/?order_id='+data.order_id);throw Error(data.error)}
 return data;
}
function error(err){
 if(err.message==='login_required'||err.message==='session_expired'){sessionStorage.removeItem('kembar.dashboard');sessionStorage.removeItem('kembar.checkout');location.replace('/login/?next='+encodeURIComponent(location.pathname+location.search));return}
 const notes={email_alias:t('Pakai email utama tanpa +tag. Untuk Gmail, hapus titik dari nama akun dan pakai @gmail.com.','Use your main email without +tags. For Gmail, remove dots from the username and use @gmail.com.'),invalid_end_date:'Pilih tanggal akhir WIB hari ini atau sesudahnya.',grant_conflict:'Periksa akun terverifikasi dan tanggal grant terbaru.',capacity_conflict:'Kuota tidak boleh mengurangi kursi terjual atau reservasi, atau mengubah batch sebelumnya.',tester_required:t('Email kamu belum terdaftar untuk staging.','Your email is not on the staging tester list.'),admin_required:'Gunakan akun owner dan token admin yang valid.',invalid_buyer:t('Cek data pembeli. Gunakan nomor HP dengan awalan 628.','Check your details. Use a phone number starting with 628.'),invalid_method:t('Metode ini sudah tidak tersedia. Muat ulang untuk memilih lagi.','This method is unavailable. Reload to choose another.'),checkout_disabled:t('Checkout sedang ditutup.','Checkout is closed.'),unconfigured_site:t('Layanan akun dan pembayaran belum tersedia di alamat ini.','Account and payment services are unavailable on this site.'),invalid_code:t('Kode salah atau sudah kedaluwarsa.','Incorrect or expired code.'),resend_later:t('Coba lagi setelah 60 detik.','Try again after 60 seconds.'),sales_closed:t('Penjualan ditutup.','Sales are closed.'),quote_changed:t('Harga berubah. Muat ulang sebelum membayar.','Price changed. Reload before paying.')};
 root.querySelector('[role=alert]')?.remove();const msg=add('p',notes[err.message]||t('Permintaan belum berhasil. Coba lagi atau hubungi bantuan.','Request failed. Retry or contact support.'));msg.role='alert';
}
const download=(paid=false)=>link(paid?'Download Kembar':t('Cek installer','Check availability'),'/download/');
function waitlist(){
 const a=link('','https://chat.whatsapp.com/FOxcIVLGKVr0ABbTK3qUU3');
 a.classList.add('join-whatsapp');
 if(!landing){a.textContent=t('Gabung waitlist','Join waitlist');return a}
 a.classList.add('waitlist-action');
 const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');
 svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
 path.setAttribute('d',actionIcons.whatsapp);svg.append(path);a.append(svg);
 add('span',t('Gabung grup WhatsApp','Join WhatsApp group'),a);
 return a;
}
const support=()=>link(t('Bantuan','Help'),'/help/');
async function offer(){
 const p=await request('pricing'),founding=p.id<11;
 const snapshot=JSON.stringify(p);
 if(root.dataset.price===snapshot)return;
 root.dataset.price=snapshot;root.replaceChildren();
 add('small',founding?'FOUNDING CREATOR · BATCH '+String(p.id).padStart(2,'0'):'KEMBAR REGULAR');
 add(landing?'h2':'h1',price(p.idr)+t(' / tahun',' / year'));
 if(founding){
  add('p',t('Harga reguler ','Regular price ')+price(p.regular.idr));
  const bar=add('progress','');bar.max=p.capacity;bar.value=p.sold;bar.setAttribute('aria-label',t('Terjual','Sold'));
  if(p.can_buy===true)add('p',`${p.sold}/${p.capacity} ${t('terjual','sold')} · ${p.reserved} ${t('direservasi','reserved')} · ${p.available} ${t('tersisa','left')}`);
  else add('p',t('Kuota batch ini ','Batch capacity ')+p.capacity);
  add('p',t('Harga berikutnya ','Next price ')+price(p.next.idr));
  add('p',t('Harga yang sama untuk renewal pertama hingga 30 hari setelah lisensi berakhir.','Keep this price for your first renewal through 30 days after expiry.'));
 }
 add('p',t('Lisensi 365 hari untuk dua perangkat mencakup semua fitur editing, update, project tanpa batas dan export tanpa watermark.','A 365-day license for two devices includes all editing features, updates, unlimited projects and watermark-free exports.'));
 add('p',t('Kamu bisa export satu video tanpa watermark saat trial. Untuk video berikutnya, kamu perlu lisensi. Renewal manual, tanpa auto-debit.','Your trial covers one watermark-free export. Further videos require a license. Renewal is manual, with no automatic charge.'));
 link(t('Biaya AI terpisah, termasuk saat trial.','AI costs are separate, including during the trial.'),'/ai/',add('p',''),false);
 if(p.can_buy===true)link(t('Beli Kembar','Buy Kembar'),'/buy/');
 else {add('small',founding&&p.sold===p.capacity?t('Batch penuh','Sold out'):t('Penjualan ditutup','Sales closed'));waitlist()}
 if(!landing)download();
}
function login(email='',cooldown=60){
 root.replaceChildren();add('small','KEMBAR ID');add('h1',email?t('Cek inbox kamu.','Check your inbox.'):t('Masuk ke Kembar','Sign in to Kembar'));
 add('p',email?t('Kode berlaku 10 menit untuk ','Code valid for 10 minutes for ')+email:t('Gunakan email yang sama di laptop dan HP.','Use the same email on your laptop and phone.'));
 const input=field(email?t('Kode 6 digit','6-digit code'):'Email',email?'text':'email');input.autocomplete=email?'one-time-code':'email';if(email){input.inputMode='numeric';input.pattern='[0-9]{6}'}
 const actions=add('div','');actions.className='auth-actions';
 const go=button(email?t('Verifikasi','Verify'):t('Kirim kode','Send code'),async()=>{
   if(!input.reportValidity())return;
   if(!email){
     const address=input.value;
     const result=await request('auth/request-otp',{email:address});
     return login(address,result.resend_in);
   }
   await request('auth/verify-otp',{email,code:input.value});
   measure('login');
   const next=params.get('next')||'';location.replace(/^\/(buy|renew|account|payment\/status|admin)\//.test(next)?next:'/account/');
 },actions,email?'verify':'send','primary');
 input.onkeydown=e=>{if(e.key==='Enter')go.click()};
 if(email){
   input.focus();
   button(t('Ubah email','Change email'),()=>login(),actions,'edit');
   const resend=button(t('Kirim ulang','Resend'),async()=>{
     const result=await request('auth/request-otp',{email});
     login(email,result.resend_in);
   },actions,'resend');
   const timer=add('span','',resend);
   timer.className='resend-time';timer.setAttribute('aria-live','off');
   const readyAt=Date.now()+cooldown*1000;
   function tick(){
     if(!resend.isConnected)return;
     const seconds=Math.ceil((readyAt-Date.now())/1000);
     if(seconds<=0){timer.remove();resend.disabled=false;return}
     resend.disabled=true;
     timer.textContent=seconds+'s';
     setTimeout(tick,1000);
   }
   tick();
 }
}
async function buy(){
 const token=new URLSearchParams(location.hash.slice(1)).get('session');
 if(token){
   history.replaceState(null,'',location.pathname+location.search);
   await request('checkout/exchange',{session:token});
   sessionStorage.setItem('kembar.checkout','1');
 }
 const user=await request('checkout/context');
 if(user.pending)return location.replace('/payment/status/?order_id='+user.pending);
 const q=await request('quote');
 add('small',user.email);add('h1',q.kind==='renewal'?t('Perpanjang Kembar','Renew Kembar'):'Kembar');
 add('h2',q.private_test?t('Pembayaran uji privat','Private test payment'):q.batch===11?'Regular':'Founding Creator · Batch '+q.batch);const total=add('h2',price(q.amount)+' IDR');
 add('p',q.kind==='purchase'?t('365 hari dari aktivasi desktop pertama.','365 days from first desktop activation.'):t('Tambah 365 hari dari masa aktif terakhir atau pembayaran jika sudah berakhir.','Add 365 days from expiry or payment if already expired.'));
 if(q.special)add('p',q.kind==='renewal'?t('Harga renewal pertama diterapkan.','First renewal price applied.'):t('Harga sama untuk satu renewal dalam batas 30 hari setelah berakhir.','One renewal at this price up to 30 days after expiry.'));
 const select=add('select','',add('label',t('Metode pembayaran','Payment method')));
 select.required=true;select.name='method';
 if(q.methods.length>1)add('option',t('Pilih metode','Choose a method'),select).value='';
 const groups={va:'Virtual Account',qris:'QRIS',wallet:'E-wallet',card:t('Kartu','Cards'),retail:t('Minimarket','Convenience store'),paylater:'PayLater',debit:'Direct debit'};
 for(const [category,label] of Object.entries(groups)){
   const methods=q.methods.filter(m=>m.category===category);if(!methods.length)continue;
   const group=add('optgroup','',select);group.label=label;
   for(const m of methods)add('option',m.name+' · '+m.minutes+t(' menit',' min'),group).value=m.code;
 }
 const details=add('div','');details.setAttribute('aria-live','polite');
 const labels={name:t('Nama lengkap','Full name'),last_name:t('Nama belakang','Last name'),phone:t('Nomor HP (628…)','Phone (628…)'),address:t('Alamat','Address'),city:t('Kota','City'),postcode:t('Kode pos','Postal code'),state:t('Provinsi','Province')};
 const selected=()=>q.methods.find(m=>m.code===select.value);
 function fields(){
   details.replaceChildren();const m=selected();total.textContent=price(m?.amount??q.amount)+' IDR';if(!m)return;
   const instructions={va:t('Transfer ke nomor Virtual Account di halaman DOKU.','Transfer to the virtual account shown by DOKU.'),qris:t('Scan kode QR di halaman DOKU.','Scan the QR code on the DOKU page.'),retail:t('Tunjukkan kode pembayaran DOKU ke kasir.','Show your DOKU payment code to the cashier.'),paylater:t('Periksa tenor dan total tagihan sebelum menyetujui.','Check the installments and total before you agree.')};
   add('p',instructions[m.category]||t('Ikuti instruksi di DOKU untuk menyelesaikan pembayaran.','Follow the instructions on DOKU to finish paying.'),details);
   if(m.fields.length)add('p',t('Data ini diteruskan ke DOKU untuk pembayaran ini saja.','These details go to DOKU for this payment only.'),details);
   for(const name of m.fields){const input=field(labels[name],name==='phone'?'tel':'text',details);input.name=name;input.autocomplete='off';if(name==='postcode')input.inputMode='numeric'}
 }
 select.onchange=fields;fields();
 window.addEventListener('pagehide',()=>details.querySelectorAll('input').forEach(i=>i.value=''));
 add('p',t('Waktu bayar dimulai saat checkout. Biaya AI terpisah. Tanpa auto-debit.','Your payment window starts at checkout. AI costs extra. No automatic charges.'));
 link(t('Ketentuan','Terms'),'/terms/',root,false);add('span',' · ');link('Refund','/refund/',root,false);add('br','');
 button(t('Bayar melalui DOKU','Pay with DOKU'),async()=>{
   let order;
   if(!select.reportValidity())return;
   const buyer={};for(const input of details.querySelectorAll('input')){if(!input.reportValidity())return;buyer[input.name]=input.value.trim()}
   select.disabled=true;
   try{order=await request('checkout',{kind:q.kind,amount:selected().amount??q.amount,batch:q.batch,method:select.value,locale:lang,buyer,private_test:!!q.private_test})}
   catch(err){
     select.disabled=false;
     // A lost response or a second tab can leave a valid checkout in progress.
     // Read the current order before allowing another POST.
     if(!(err instanceof TypeError||err instanceof SyntaxError||['checkout_unavailable','service_error'].includes(err.message)))throw err;
     root.replaceChildren();
     add('p',t('Status checkout belum pasti. Cek pesanan sebelum membayar lagi.','Checkout status is uncertain. Check your order before paying again.'));
     button(t('Cek pesanan','Check order'),()=>location.reload());support();
     const current=await request('checkout/context');
     if(current.pending)location.replace('/payment/status/?order_id='+encodeURIComponent(current.pending));
     return;
   }
   details.replaceChildren();if(!q.private_test)measure('checkout');location.assign(order.redirect_url);
 });
}
let statusTimer,changing=false;
async function status(start=Date.now()){
 clearTimeout(statusTimer);
 function poll(){
   if(Date.now()-start<Math.max(900000,(o?.payment_minutes||0)*60000))statusTimer=setTimeout(()=>status(start).catch(error),5000);
   else button(t('Cek status','Check status'),()=>status());
 }
 const id=params.get('order_id');
 let o;
 try{o=await request('orders/'+encodeURIComponent(id))}
 catch(err){
   if(['login_required','session_expired'].includes(err.message))throw err;
   // Never leave a stale payment link clickable after a failed status lookup.
   root.replaceChildren();
   if(err.message==='not_found'||!id){error(err);link(t('Riwayat pembayaran','Order history'),'/account/')}
   else{
     add('p',t('Status pembayaran belum tersedia. Jangan bayar lagi.','Payment status unavailable. Do not pay again.')).role='alert';
     poll();
   }
   support();return;
 }
 const titles={
  paid:t('Pembayaran berhasil.','Payment received.'),pending:t('Menunggu pembayaran','Payment pending'),
  failed:t('Checkout gagal','Checkout failed'),expired:t('Checkout kedaluwarsa','Checkout expired'),
  refunded:t('Dana dikembalikan','Payment refunded'),processing:t('Pembayaran diproses','Processing payment')
 };
 const review=t('Pembayaran sedang diperiksa','Payment under review');
 root.replaceChildren();add('small',o.order_id);add('h1',o.review_required?review:titles[o.status]||review);
 add('p',price(o.amount_minor??o.amount_idr,o.currency)+' · '+date(o.paid_at||o.created_at));
 if(o.method_name)add('p',o.method_name);
 if(o.review_required||o.status==='amount_mismatch'){
   add('p',t('Jangan bayar lagi. Hubungi bantuan dengan nomor pesanan di atas.','Do not pay again. Contact support with the order number above.'));
   poll();
 }else if(o.status==='paid'){
   add('p',matchMedia('(max-width:650px)').matches?t('Buka email di laptop untuk mengunduh dan mengaktifkan Kembar.','Open your email on your laptop to download and activate Kembar.'):t('Kembali ke aplikasi atau download dan login dengan email yang sama.','Return to Kembar or download and sign in with the same email.'));
   if(!o.private_test&&!viewing())measure(o.kind==='renewal'?'renewal':'payment',o.order_id);download(true);button(t('Cetak bukti','Print receipt'),()=>print());
 }else if(['pending','processing','reconciliation_required'].includes(o.status)){
   add('p',t('Menunggu konfirmasi. Hindari pembayaran ulang. Batas bayar ','Awaiting confirmation. Do not pay twice. Payment deadline ')+date(o.deadline));
   if(changing)add('p',t('Kamu bisa ganti metode setelah DOKU memastikan pesanan ini tidak bisa dibayar lagi.','You can change methods once DOKU confirms this order can no longer be paid.'));
   if(!viewing()&&o.kind!=='legacy')button(t('Ganti metode','Change method'),async()=>{
     clearTimeout(statusTimer);changing=true;
     try{await request('checkout/change-method',{order_id:id})}
     catch(err){if(err.message!=='not_ready'){poll();throw err}}
     await status(start);
   });
   if(viewing())link(t('Masuk untuk membayar','Sign in to pay'),'/login/?next='+encodeURIComponent(location.pathname+location.search));
   if(o.status==='pending'&&o.redirect_url)link(t('Lanjutkan ke DOKU','Continue to DOKU'),o.redirect_url);
   poll();
 }else if(['failed','expired'].includes(o.status)&&['purchase','renewal'].includes(o.kind)){
   add('p',t('Kalau saldo sudah terpotong, hubungi bantuan sebelum mencoba lagi.','If you were charged, contact support before trying again.'));
   if(!viewing())link(t('Tinjau checkout','Review checkout'),o.kind==='renewal'?'/renew/':'/buy/');
 }
 link(t('Lihat lisensi','View license'),'/account/');support();
}
async function main(){
 if(!['account','payment'].includes(page))sessionStorage.removeItem('kembar.dashboard');
 if(!['buy','renew','payment','terms','refund'].includes(page))sessionStorage.removeItem('kembar.checkout');
 if(!landing){
 document.documentElement.lang=lang;localStorage.setItem('kembar.lang',lang);
 const nav=document.querySelector('nav'),foot=document.querySelector('footer');nav.firstChild.href=t('/id/','/');
 for(const [label,to] of [[t('Harga','Pricing'),'pricing'],['Download','download'],[t('Akun','Account'),'account']])link(label,'/'+to+'/',nav,false);
 params.set('lang',t('en','id'));link(t('EN','ID'),'?'+params,nav,false);
 for(const [key,label] of [['privacy',t('Privasi','Privacy')],['terms',t('Ketentuan','Terms')],['refund','Refund'],['help',t('Bantuan','Help')]])link(label,'/'+key+'/',foot,false);
 }else localStorage.setItem('kembar.lang',lang);
 root.replaceChildren();
 if(landing||page==='pricing'){
   const refresh=()=>{
     if(document.hidden)return;
     offer().catch(()=>{root.replaceChildren();delete root.dataset.price;add('p',t('Harga belum tersedia.','Pricing is unavailable.'));if(landing)waitlist();else download()});
   };
   addEventListener('pageshow',e=>{if(e.persisted)refresh()});document.addEventListener('visibilitychange',refresh);
   setInterval(refresh,30000);return refresh();
 }
 if(['privacy','terms','refund','help','ai','requirements','installation'].includes(page))return guide();
 if(page==='login')return login();
 if(page==='buy'||page==='renew')return buy();
 if(page==='payment')return status();
 if(page==='admin')return dashboard();
 if(page==='download')return installers();
 if(page==='account'){
   const token=new URLSearchParams(location.hash.slice(1)).get('session');
   if(token){
     history.replaceState(null,'',location.pathname+location.search);
     await request('dashboard/exchange',{session:token});
     sessionStorage.setItem('kembar.dashboard','1');
   }
   document.addEventListener('visibilitychange',()=>{if(!document.hidden)account().catch(error)});
   return account();
 }
}
window.addEventListener('DOMContentLoaded',()=>main().catch(error),{once:true});
const accountLabels={
 trial_available:t('1 video gratis','1 free video'),trial_running:t('Trial berjalan','Trial in progress'),
 trial_used:t('Trial selesai','Trial complete'),active:t('Aktif','Active'),expired:t('Berakhir','Expired'),
 revoked:t('Akses dicabut','Access revoked'),refunded:t('Dana dikembalikan','Refunded'),
 unactivated:t('Siap diaktifkan','Ready to activate'),paid:t('Lunas','Paid'),pending:t('Menunggu pembayaran','Pending'),
 processing:t('Diproses','Processing'),failed:t('Gagal','Failed')
};
const orderLabel=o=>o.review_required?t('Dalam pemeriksaan','Under review'):accountLabels[o.status]||t('Dalam pemeriksaan','Under review');
async function account(){
 const [s,history,versions]=await Promise.all([request('access'),request('orders'),request('releases').catch(()=>null)]);
 const early=s.source==='early_access',restricted=viewing();
 const plan=s.source==='admin'?t('Admin · Export tanpa batas','Admin · Unlimited exports'):early?'Early Access':s.source==='legacy'?s.plan:s.batch===11?'Regular':s.batch?'Founding Creator · Batch '+s.batch:'Trial';
 const pending=history.find(o=>o.review_required||['pending','processing','amount_mismatch','reconciliation_required'].includes(o.status));
 const receipt=o=>'/payment/status/?order_id='+encodeURIComponent(o.order_id);
 root.replaceChildren();root.className='account';
 const top=add('header','');add('small','KEMBAR ID',top);add('h1',t('Akun saya','My account'),top);
 add('p',s.email,top);
 button(t('Keluar','Sign out'),async()=>{await request('auth/logout',{});location.replace('/login/')},top);
 const license=add('section','');license.className='license';
 add('small',accountLabels[s.status]||s.status,license);add('h2',plan,license);
 if(s.expires_at)add('p',(s.status==='expired'?t('Berakhir pada ','Expired on '):t('Berlaku sampai ','Valid through '))+(early?through(s.expires_at):date(s.expires_at)),license);
 if(s.status==='active'){
   add('p',t('Akses penuh di dua perangkat. Batas offline ','Full access on two devices. Offline for up to ')+(early?t('24 jam','24 hours'):t('7 hari','7 days'))+t(' sejak sync terakhir, selama akses aktif.',' after sync, within your term.'),license);
 }else{
   const steps={
     trial_available:t('Download Kembar dan login dengan email ini untuk export satu video tanpa watermark.','Download Kembar and sign in with this email to export one video without a watermark.'),
     trial_running:t('Lanjutkan project trial di perangkat asal.','Resume your trial project on the original device.'),
     trial_used:t('Upgrade untuk membuat video berikutnya. Hasil export kamu tetap tersimpan.','Upgrade for your next video. Your export stays on your device.'),
     unactivated:t('Login di aplikasi desktop untuk memulai masa lisensi 365 hari.','Sign in on desktop to start your 365 days.'),
     expired:t('Perpanjang untuk melanjutkan editing. Project dan hasil export kamu tetap tersimpan.','Renew to continue editing. Your projects and exports stay on your device.')
   };
   add('p',steps[s.status]||t('Hubungi bantuan untuk memeriksa akses.','Contact support to check access.'),license);
 }
 if(early)add('p',accountLabels[s.trial],license);
 if(s.paid_at&&!early)add('p',t('Pembelian ','Purchased ')+date(s.paid_at)+(s.activated_at?t(' · Aktivasi ',' · Activated ')+date(s.activated_at):''),license);
 const renew=s.renewal;
 if(renew?.expires_at&&['active','expired'].includes(renew.status)){
   add('p',t('Renewal berikutnya ','Next renewal ')+price(renew.amount,renew.currency)+(renew.founding_renewals_remaining?t(' · Harga founding tersisa 1 kali',' · One founding renewal left'):''),license);
 }
 if(restricted){
   add('p',t('Mode baca dari desktop selama 20 menit.','Read-only desktop session for 20 minutes.'),license);
   link(t('Masuk untuk kelola akun','Sign in to manage account'),'/login/?next=/account/',license);
 }else if(pending)link(pending.action==='continue'?t('Lanjutkan pembayaran','Resume payment'):t('Cek pembayaran','Check payment'),receipt(pending),license);
 else if(renew?.expires_at&&['active','expired'].includes(renew.status)&&renew.currency==='IDR')link(t('Perpanjang','Renew'),'/renew/',license);
 else if(!renew)link(t('Lihat harga upgrade','View upgrade pricing'),'/pricing/',license);
 else if(s.status==='unactivated')link('Download Kembar','/download/',license);
 const install=add('section','');add('h2','Kembar Desktop',install);
 if(!versions?.length)add('p',versions?t('Installer belum tersedia.','Installers are not yet available.'):t('Cek ketersediaan installer.','Check installer availability.'),install);
 for(const item of versions||[])link('Download '+(item.platform==='macos'?'macOS':'Windows')+' · '+item.version,downloads+'/v1/download/'+item.file,install);
 link(t('Panduan instalasi','Installation guide'),'/installation/',install,false);
 const devices=add('section','');add('h2',t('Perangkat aktif','Active devices')+' · '+s.devices_used+'/'+s.devices_limit,devices);
 if(!s.devices.length)add('p',t('Belum ada perangkat yang diaktifkan.','No devices activated yet.'),devices);
 for(const d of s.devices){
   const row=add('article','',devices);add('strong',d.name,row);add('p',t('Sync terakhir ','Last sync ')+date(d.last_seen),row);
   if(!restricted)button(t('Nonaktifkan','Deactivate'),async()=>{if(confirm(t('Nonaktifkan ','Deactivate ')+d.name+'?')){await request('devices/'+d.id,null,'DELETE');await account()}},row);
 }
 const orders=add('section','');orders.className='orders';add('h2',t('Riwayat pembayaran','Order history'),orders);
 if(!history.length)add('p',t('Belum ada transaksi.','No orders yet.'),orders);
 for(const o of history){
   const row=add('article','',orders);add('strong',price(o.amount_minor??o.amount_idr,o.currency)+' · '+orderLabel(o),row);
   add('p',[date(o.created_at),o.method_name,o.order_id].filter(Boolean).join(' · '),row);
   link(o.action==='receipt'?t('Bukti pembayaran','Receipt'):o.action==='continue'?t('Lanjutkan pembayaran','Resume payment'):t('Cek status','Check status'),receipt(o),row,false);
 }
 link(t('Butuh bantuan?','Need help?'),'/help/',orders,false).className='help-link';
}
async function dashboard(q=''){
 await request('me');
 function header(){
   root.className='owner';root.replaceChildren();add('small','KEMBAR ADMIN');add('h1','Overview');
 }
 if(!adminToken){
   header();
   const token=field('Admin token','password');token.autocomplete='off';
   const enter=button('Masuk',async()=>{
     if(!token.reportValidity())return;
     adminToken=token.value;
     token.value='';
     try{await dashboard()}catch(e){adminToken='';token.focus();throw e}
   },root,'lock','primary');
   token.onkeydown=e=>{if(e.key==='Enter')enter.click()};
   return;
 }
 const session=adminToken;
 const get=path=>request('admin/'+path);
 const [alerts,methods,waves,refunds,{metrics,money},batches,users,orders,logs,funnel]=await Promise.all(['alerts','methods','waves','refunds','overview','batches','accounts?q='+encodeURIComponent(q),'orders?q='+encodeURIComponent(q),'audit','funnel'].map(get));
 if(session!==adminToken)return;
 header();
 const menu=add('div','');menu.className='menu';
 const group=(id,title)=>{
   link(title,'#'+id,menu,false);const box=add('section','');box.id=id;add('h2',title,box);return box;
 };
 button('Keluar dari admin',()=>{adminToken='';root.replaceChildren();return dashboard()},root,'exit');
 const overview=group('overview','Ringkasan');
 for(const m of money)add('p',m.currency+' · Gross '+price(m.gross,m.currency)+' · Refund '+price(m.refunds,m.currency)+' · Net '+price(m.net,m.currency),overview);
 const tiles=add('div','',overview);tiles.className='metrics';
 const names={accounts:'Pengguna',trials:'Trial',completed:'Trial selesai',customers:'Pembeli',converted:'Konversi',renewals:'Renewal',waiting:'Belum aktif',active:'Lisensi aktif',expiring:'Berakhir ≤30 hari',early_access:'Early Access'};
 for(const [key,n] of Object.entries(metrics))add('strong',String(n),add('div',names[key]||key,tiles));
 add('p','Trial → paid '+(metrics.trials?Math.round(100*metrics.converted/metrics.trials):0)+'%',overview);
 const icons={open:'resume',close:'pause',reset:'resend',remove:'revoke',pause:'pause',resume:'resume',resend:'resend','revoke-test':'revoke','confirm-refund':'receipt',reconcile:'resend'};
 const act=(row,label,path,values={})=>{
   const icon=icons[path.split('/').pop()]||'edit';
   return button(label,async()=>{
     const input=typeof values==='function'?values():values;
     const reason=prompt('Alasan untuk audit')?.trim();
     const summary=Object.entries(input).map(([k,v])=>k+' '+v).join(' · ');
     if(!reason||!confirm([label,path,summary,reason].filter(Boolean).join('\n')+'?'))return;
     await request('admin/'+path,{confirm:true,reason,...input});await dashboard(q);
   },row,icon,icon==='revoke'?'danger':'secondary');
 };
 const customers=group('customers','Pelanggan');
 const search=field('Email atau nomor pesanan','search',customers);search.value=q;
 const find=button('Cari',()=>dashboard(search.value.trim()),customers,'search','primary');
 search.onkeydown=e=>{if(e.key==='Enter')find.click()};
 if(!users.length)add('p','Tidak ada akun yang cocok.',customers);
 for(const u of users){
   const row=add('article','',customers),path='accounts/'+u.account_id+'/';
   add('strong',u.email,row);
   add('p',[u.source==='early_access'?'Early Access':u.plan.replaceAll('_',' '),accountLabels[u.status]||u.status,u.source!=='trial'&&accountLabels[u.trial],u.source!=='early_access'&&u.expires_at&&date(u.expires_at)].filter(Boolean).join(' · '),row);
   if(u.early_access_until)add('p','Early Access sampai '+through(u.early_access_until),row);
   const form=add('details','',row);add('summary','Kelola lisensi dan perangkat',form);
   const end=field('Hari terakhir Early Access (WIB)','date',form);
   end.min=wibDay(u.early_access_until?Date.parse(u.early_access_until):Date.now());
   const reason=field('Alasan untuk audit','text',form);reason.maxLength=300;
   function grantButton(action,label){
     button(label,async()=>{
       if(action!=='revoke'&&!end.reportValidity())return;
       reason.value=reason.value.trim();if(!reason.reportValidity())return;
       const until=action==='revoke'?' pada sync berikutnya':' sampai akhir '+end.value+' WIB';
       if(!confirm(label+' untuk '+u.email+until+'?'))return;
       await request('admin/'+path+action,{reason:reason.value,end_date:end.value,confirm:true});
       await dashboard(q);
     },form,action,action==='revoke'?'danger':'primary');
   }
   if(u.early_access_until){grantButton('extend','Perpanjang Early Access');grantButton('revoke','Cabut Early Access')}
   else grantButton('grant','Berikan Early Access');
   if(u.trial==='trial_running')act(form,'Reset trial',path+'reset');
   act(form,'Kirim ulang email terakhir',path+'resend');
   for(const d of u.devices)act(form,'Lepas '+d.name,path+'remove',{device:d.id});
   button('Lihat transaksi',async()=>{await dashboard(u.email);document.getElementById('payments').scrollIntoView()},form,'receipt');
 }
 group('methods','Metode pembayaran');
 for(const a of alerts)add('article',[a.order_id,a.method,a.reason,a.status].join(' · '));
 for(const m of methods){const row=add('article','');add('div',m.method+(m.paused?' · Pause':'')+' · '+m.sales+' penjualan · '+m.failures+' error',row);act(row,m.paused?'Lanjutkan':'Pause','methods/'+m.method+'/'+(m.paused?'resume':'pause'))}
 for(const w of waves)add('article',w.id+' · Uji privat · '+w.used+'/'+w.max_orders+' · '+price(w.committed)+' / '+price(w.budget_idr));
 group('batches','Harga dan batch');
 for(const b of batches){
   const row=add('article',(b.id===11?'Regular':'Batch '+b.id)+' · '+price(b.idr)+' / '+price(b.usd,'USD')+' · '+(b.opened?'Dibuka':'Ditutup'));
   add('p',`${b.sold}/${b.capacity||'∞'} terjual · ${b.reserved} reservasi · ${b.pending} pending`,row);
   const path='batches/'+b.id+'/';
   if(b.opened)act(row,'Tutup',path+'close');else if(b.sold!==b.capacity&&(b.id===1||batches[b.id-2].sold===batches[b.id-2].capacity))act(row,'Buka',path+'open');
   if(b.id<11)act(row,'Ubah kuota',path+'capacity',()=>({capacity:Number(prompt('Kuota baru',b.capacity))}));
   act(row,'Ubah harga',path+'price',()=>({idr:Number(prompt('IDR',b.idr)),usd:Number(prompt('USD cents',b.usd))}));
 }
 group('payments','Transaksi dan refund');
 for(const o of orders){const row=add('article',o.order_id+' · '+o.email+' · '+price(o.amount,o.currency)+' · '+o.status+' '+(o.review_reason||o.refund||''));add('p',[o.method,o.test_wave&&'Uji privat '+o.test_wave,o.last_check,o.settlement,o.confirmed_at||o.check_attempts+' cek'].filter(Boolean).join(' · '),row);if(o.test_wave&&o.kind==='purchase')act(row,'Cabut akses uji','orders/'+o.order_id+'/revoke-test');if(o.status==='paid'&&o.kind!=='legacy')act(row,'Catat refund penuh','orders/'+o.order_id+'/confirm-refund',()=>({reference:prompt('Referensi refund terkonfirmasi dari DOKU'),amount:Number(prompt('Nominal refund IDR'))}));if(o.paid_at)act(row,'Cocokkan settlement','orders/'+o.order_id+'/settlement',()=>({outcome:prompt('matched / mismatch',o.settlement||'matched')}));if(o.kind!=='legacy')act(row,'Rekonsiliasi','orders/'+o.order_id+'/reconcile')}
 for(const r of refunds)add('article',[r.order_id,r.event,price(r.amount),date(r.created)].join(' · '));
 add('h2','Funnel');for(const f of funnel)add('p',f.event+' · '+f.count);
 group('audit','Audit');for(const log of logs)add('article',[log.created,log.actor,log.action,log.target,log.reason].join(' · '));
}
const systems={
 macos:t('Mac Apple Silicon dengan macOS 15 atau lebih baru','Apple Silicon Mac with macOS 15 or later'),
 windows:'Windows 11 x64'
};
async function installers(){
 add('small','KEMBAR DESKTOP');add('h1','Download Kembar');
 add('p',t('Trial mencakup satu export tanpa watermark. Biaya AI terpisah.','Your trial includes one watermark-free export. AI costs are separate.'));
 let versions;
 try{
   versions=await request('releases');
   if(!Array.isArray(versions))throw Error('invalid_releases');
 }catch{
   add('p',t('Daftar installer gagal dimuat. Coba lagi nanti.','Could not load the installer list. Try again later.')).role='alert';
   versions=null;
 }
 for(const [os,system] of Object.entries(systems)){
   const platform=os==='macos'?'macOS':'Windows';
   add('h2',system);
   if(!versions)continue;
   const release=versions.find(r=>r.platform===os);
   if(!release){add('p',t('Belum tersedia.','Not yet available.'));continue}
   add('p',`v${release.version} · ${(release.size/1048576).toFixed(1)} MiB · ${date(release.released)}`);
   if(release.requirements&&release.requirements!==system)add('p',release.requirements);
   add('small','SHA-256 '+release.sha256);
   link('Download '+platform,downloads+'/v1/download/'+release.file);
 }
 link(t('Panduan install','Installation guide'),'/installation/');
 if(!versions||Object.keys(systems).some(os=>!versions.some(r=>r.platform===os)))
   waitlist();
}
function measure(event,once=''){
 try{
  const consent=JSON.parse(localStorage.getItem('kembar.measurement.v1'));
  if(params.has('kembar_test')||navigator.webdriver||/(?:^|;\s*)kembar_test=1(?:;|$)/.test(document.cookie)||!api||!consent?.visitor||consent.revoked||sessionStorage.getItem(event+once))return;
  sessionStorage.setItem(event+once,'1');
  fetch(api+'/v1/measure',{method:'POST',credentials:'omit',referrerPolicy:'no-referrer',keepalive:true,headers:{'Content-Type':'application/json'},body:JSON.stringify({consent:true,event})}).catch(()=>{});
 }catch{/* Storage may be disabled. */}
}
if(landing){
 measure('landing');document.addEventListener('play',()=>measure('demo'),{capture:true,once:true});
 document.querySelector('#measurement input')?.addEventListener('change',()=>queueMicrotask(()=>measure('landing')));
}
document.addEventListener('click',event=>{
 const a=event.target.closest('a');if(!a)return;
 if(a.pathname.startsWith('/v1/download/'))measure('download');
 if(a.pathname.startsWith('/buy/'))measure('upgrade');
});
function guide(){
 const docs={
  privacy:[t('Privasi','Privacy'),
   t('Untuk mengelola akun dan akses, Kembar menyimpan email terverifikasi, sesi, ID instalasi acak, ID trial, status akses dan riwayat transaksi. Resend mengirim email. Saat checkout, DOKU memproses data pembeli dan pembayaran.',
     'Kembar stores your verified email, sessions, random installation ID, trial ID, access status and transaction history to manage accounts and access. Resend delivers email. DOKU processes buyer and payment data at checkout.'),
   t('Server billing tidak menerima footage, project, transkrip, API key, percakapan AI atau hasil render. Koneksi AI yang kamu pilih bisa mengirim transkrip dan instruksi editing ke provider sesuai pengaturannya.',
     'Footage, projects, transcripts, API keys, AI chats and renders stay off the billing server. Your chosen AI connection may send transcripts and editing instructions to your provider according to its settings.'),
   t('Pengukuran funnel bersifat opsional. Hubungi bantuan untuk meminta data atau menutup akun.',
     'Funnel measurement is optional. Contact support to request your data or close your account.')],
  terms:[t('Ketentuan penggunaan','Terms of service'),
   t('Trial mencakup satu export gratis tanpa watermark. Setelah itu kamu perlu lisensi untuk export video berikutnya. Gunakan materi yang kamu punya izin untuk edit. Biaya AI terpisah.',
     'Your trial includes one free watermark-free export. Further videos require a license. Only edit media you have permission to use. AI costs are separate.'),
   t('Lisensi berlaku untuk dua perangkat pribadi selama 365 hari sejak aktivasi pertama, termasuk update. Akses offline berlaku maksimal tujuh hari sejak validasi terakhir dan berakhir saat lisensi habis.',
     'A license covers two personal devices and includes updates for 365 days from first activation. Offline access lasts up to seven days after validation and ends when the license expires.'),
   t('Renewal manual. Harga founding berlaku sekali untuk renewal pertama hingga 30 hari setelah lisensi berakhir.',
     'Renew manually. The founding price applies once to your first renewal through 30 days after expiry.')],
  refund:[t('Kebijakan refund','Refund policy'),
   t('Kamu bisa meminta refund untuk pembayaran ganda, kesalahan penagihan atau masalah akses yang gagal kami selesaikan. Hubungi bantuan dengan nomor pesanan. Jangan kirim OTP, API key atau data kartu.',
     'You can request a refund for a duplicate payment, billing error or access problem we could not resolve. Contact support with your order number. Never send OTPs, API keys or card details.'),
   t('Kami akan memeriksa transaksi dan memberi kabar tentang hasilnya. Refund penuh membatalkan akses atau perpanjangan terkait. Hak konsumen yang berlaku tetap dilindungi.',
     'We will check the transaction and tell you the outcome. A full refund cancels the related access or renewal. Your statutory consumer rights remain in place.')],
  ai:[t('Koneksi AI dan biaya','AI connections and costs'),
   t('Trial dan lisensi Kembar tidak mencakup biaya AI. Tes koneksi dan tugas editing bisa memakai kuota langganan coding agent atau saldo API kamu. Cek tarif dan batas pemakaian di akun provider sebelum mulai.',
     'Neither the trial nor the Kembar license covers AI costs. Connection tests and editing tasks may use your coding agent subscription allowance or API balance. Check your provider’s rates and usage limits before you start.'),
   t('Di Koneksi AI, pilih coding agent yang sudah login atau masukkan API key kamu di aplikasi. Tes koneksi sebelum import. Transkripsi dan render berjalan di perangkat kamu.',
     'In AI connections, choose a signed-in coding agent or enter your API key in the app. Test the connection before importing. Transcription and rendering run on your device.')],
  requirements:[t('Persyaratan sistem','System requirements'),
   t('Target rilis pertama adalah ','The first release targets ')+systems.macos+'.',
   t('Target rilis berikutnya adalah ','The next release targets ')+systems.windows+'.',
   t('Cek ketersediaan dan ukuran installer di halaman download. Siapkan ruang tambahan untuk footage, project dan hasil render. Login dan aktivasi perlu internet.',
     'Check installer availability and file size on the download page. Allow extra storage for footage, projects and renders. Sign-in and activation require internet.')],
  installation:[t('Panduan instalasi','Installation guide'),
   t('Saat installer tersedia, download dari halaman Kembar. Cocokkan SHA-256 file dengan nilai di halaman download. Jika nilainya berbeda atau ada peringatan keamanan, hentikan instalasi dan hubungi bantuan.',
     'When an installer is available, download it from Kembar. Match the file’s SHA-256 to the value on the download page. If it differs or you see a security warning, stop and contact support.'),
   t('Di Mac, buka ZIP, pindahkan Kembar ke folder Applications, lalu buka aplikasinya.',
     'On Mac, open the ZIP file, move Kembar to Applications and open it.'),
   t('Untuk Windows 11 x64, tunggu sampai installer MSI tersedia di halaman download. Buka MSI dan ikuti petunjuk Windows.',
     'For Windows 11 x64, wait until the MSI is listed on the download page. Open the MSI and follow the Windows prompts.'),
   t('Login dengan email Kembar ID kamu, lalu hubungkan AI. Jika sudah membeli lisensi, gunakan email pembelian.',
     'Sign in with your Kembar ID email and connect AI. If you bought a license, use your purchase email.')],
  help:[t('Bantuan Kembar','Kembar support'),
   t('Untuk masalah trial, instalasi atau export, sertakan versi Kembar, sistem operasi dan pesan error. Jangan kirim footage, password, OTP atau API key.',
     'For trial, installation or export issues, include your Kembar version, operating system and error message. Leave out footage, passwords, OTPs and API keys.'),
   t('Jika pembayaran belum terkonfirmasi, cek riwayat pembayaran di akun dan jangan bayar lagi. Sertakan nomor pesanan saat menghubungi bantuan.',
     'If a payment is unconfirmed, check the order history in your account and avoid paying again. Include your order number when contacting support.')]
 };
 const [title,...paragraphs]=docs[page];
 document.title=title+' · Kembar';
 add('h1',title);
 for(const paragraph of paragraphs)add('p',paragraph);
 if(page==='help'){
   link('hello@mail.kembar.web.id','mailto:hello@mail.kembar.web.id');
   link(t('Lihat akun','View account'),'/account/');
 }
 const related=add('p','');
 for(const key of ['ai','installation','requirements','help']){
   if(key===page)continue;
   if(related.firstChild)add('span',' · ',related);
   link(docs[key][0],'/'+key+'/',related,false);
 }
 download();
}
