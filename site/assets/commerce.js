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
function button(text,fn,parent=root){const b=add('button',text,parent);b.type='button';b.onclick=async()=>{b.disabled=true;try{await fn()}catch(err){error(err)}finally{b.disabled=false}};return b}
function field(label,type='text',parent=root){const el=add('input','',add('label',label,parent));el.type=type;el.required=true;return el}
let adminToken;
async function request(path,body,method=body?'POST':'GET'){
 if(!api)throw Error('unconfigured_site');
 const handoff=['buy','renew','payment'].includes(page)&&sessionStorage.getItem('kembar.checkout')==='1';
 const res=await fetch(api+'/v1/'+path,{method,credentials:'include',headers:{'Content-Type':'application/json',...(handoff?{'X-Kembar-Checkout':'1'}:{}),...(adminToken&&path.startsWith('admin/')?{'X-Kembar-Admin':adminToken}:{})},body:body?JSON.stringify(body):undefined});
 const data=await res.json();
 if(!res.ok){if(data.order_id)location.assign('/payment/status/?order_id='+data.order_id);throw Error(data.error)}
 return data;
}
function error(err){
 if(err.message==='login_required'||err.message==='session_expired'){sessionStorage.removeItem('kembar.checkout');location.replace('/login/?next='+encodeURIComponent(location.pathname+location.search));return}
 const notes={unconfigured_site:t('Layanan akun dan pembayaran belum tersedia di alamat ini.','Account and payment services are unavailable on this site.'),invalid_code:t('Kode salah atau sudah kedaluwarsa.','Incorrect or expired code.'),resend_later:t('Coba lagi setelah 60 detik.','Try again after 60 seconds.'),sales_closed:t('Penjualan ditutup.','Sales are closed.'),quote_changed:t('Harga berubah. Muat ulang sebelum membayar.','Price changed. Reload before paying.')};
 root.querySelector('[role=alert]')?.remove();const msg=add('p',notes[err.message]||t('Permintaan belum berhasil. Coba lagi atau hubungi bantuan.','Request failed. Retry or contact support.'));msg.role='alert';
}
const download=()=>link(t('Download Kembar Gratis','Download Kembar Free'),'/download/');
const support=()=>link(t('Bantuan','Help'),'/help/');
async function offer(){
 const p=await request('pricing'),founding=p.id<11;
 add('small',founding?'FOUNDING CREATOR · BATCH '+String(p.id).padStart(2,'0'):'KEMBAR REGULAR');
 add(landing?'h2':'h1',price(p.idr)+t(' / tahun',' / year'));
 if(founding){
  add('p',t('Harga reguler ','Regular price ')+price(p.regular.idr));
  const bar=add('progress','');bar.max=p.capacity;bar.value=p.sold;bar.setAttribute('aria-label',t('Terjual','Sold'));
  add('p',`${p.sold}/10 ${t('terjual','sold')} · ${p.reserved} ${t('direservasi','reserved')} · ${p.available} ${t('tersisa','left')}`);
  add('p',t('Harga berikutnya ','Next price ')+price(p.next.idr));
  add('p',t('Harga yang sama untuk renewal pertama hingga 30 hari setelah lisensi berakhir.','Keep this price for your first renewal through 30 days after expiry.'));
 }
 add('p',t('Semua fitur editing, unlimited project dan export tanpa watermark. Update 365 hari untuk dua perangkat.','All editing features, unlimited projects and watermark-free exports. 365 days of updates for two devices.'));
 add('p',t('Sekali bayar. Tanpa auto-debit. Biaya AI terpisah.','One payment. No auto-debit. AI costs are separate.'));
 if(p.can_buy)link(t('Beli Kembar','Buy Kembar'),'/buy/');
 else {add('small',p.sold===10?t('Batch penuh','Sold out'):t('Penjualan ditutup','Sales closed'));link(t('Gabung waitlist','Join waitlist'),t('/id/#waitlist','/#waitlist'))}
 download();
}
function login(email=''){
 root.replaceChildren();add('small','KEMBAR ID');add('h1',email?t('Cek inbox kamu.','Check your inbox.'):t('Masuk ke Kembar','Sign in to Kembar'));
 add('p',email?t('Kode berlaku 10 menit untuk ','Code valid for 10 minutes for ')+email:t('Gunakan email yang sama di laptop dan HP.','Use the same email on your laptop and phone.'));
 const input=field(email?t('Kode 6 digit','6-digit code'):'Email',email?'text':'email');input.autocomplete=email?'one-time-code':'email';if(email){input.inputMode='numeric';input.pattern='[0-9]{6}'}
 const go=button(email?t('Verifikasi','Verify'):t('Kirim kode','Send code'),async()=>{
   if(!input.reportValidity())return;
   if(!email){await request('auth/request-otp',{email:input.value});return login(input.value)}
   await request('auth/verify-otp',{email,code:input.value});
   measure('login');
   const next=params.get('next')||'';location.replace(/^\/(buy|renew|account|payment\/status|admin)\//.test(next)?next:'/account/');
 });
 input.onkeydown=e=>{if(e.key==='Enter')go.click()};
 if(email){button(t('Ubah email','Change email'),()=>login());const resend=button(t('Kirim ulang','Resend'),async()=>{await request('auth/request-otp',{email});login(email)});resend.disabled=true;setTimeout(()=>resend.disabled=false,60000)}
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
 add('h2',q.batch===11?'Regular':'Founding Creator · Batch '+q.batch);add('h2',price(q.amount)+' IDR');
 add('p',q.kind==='purchase'?t('365 hari dari aktivasi desktop pertama.','365 days from first desktop activation.'):t('Tambah 365 hari dari masa aktif terakhir atau pembayaran jika sudah berakhir.','Add 365 days from expiry or payment if already expired.'));
 if(q.special)add('p',q.kind==='renewal'?t('Harga renewal pertama diterapkan.','First renewal price applied.'):t('Harga sama untuk satu renewal dalam batas 30 hari setelah berakhir.','One renewal at this price up to 30 days after expiry.'));
 add('p',t('Harga dikunci 15 menit saat checkout dimulai. Biaya AI terpisah. Tanpa auto-debit.','Your price is held for 15 minutes at checkout. AI costs extra. No automatic charges.'));
 link(t('Ketentuan','Terms'),'/terms/',root,false);add('span',' · ');link('Refund','/refund/',root,false);add('br','');
 button(t('Bayar melalui DOKU','Pay with DOKU'),async()=>{
   let order;
   try{order=await request('checkout',{...q,locale:lang})}
   catch(err){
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
   measure('checkout');location.assign(order.redirect_url);
 });
}
async function status(start=Date.now()){
 function poll(){
   if(Date.now()-start<900000)setTimeout(()=>status(start).catch(error),5000);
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
 if(o.review_required||o.status==='amount_mismatch'){
   add('p',t('Jangan bayar lagi. Hubungi bantuan dengan nomor pesanan di atas.','Do not pay again. Contact support with the order number above.'));
   poll();
 }else if(o.status==='paid'){
   add('p',matchMedia('(max-width:650px)').matches?t('Buka email di laptop untuk mengunduh dan mengaktifkan Kembar.','Open your email on your laptop to download and activate Kembar.'):t('Kembali ke aplikasi atau download dan login dengan email yang sama.','Return to Kembar or download and sign in with the same email.'));
   measure(o.kind==='renewal'?'renewal':'payment',o.order_id);download();button(t('Cetak bukti','Print receipt'),()=>print());
 }else if(['pending','processing','reconciliation_required'].includes(o.status)){
   add('p',t('Menunggu konfirmasi. Hindari pembayaran ulang. Reservasi hingga ','Awaiting confirmation. Do not pay twice. Reserved until ')+date(o.deadline));
   if(o.status==='pending'&&o.redirect_url)link(t('Lanjutkan ke DOKU','Continue to DOKU'),o.redirect_url);
   poll();
 }else if(['failed','expired'].includes(o.status)&&['purchase','renewal'].includes(o.kind)){
   add('p',t('Kalau saldo sudah terpotong, hubungi bantuan sebelum mencoba lagi.','If you were charged, contact support before trying again.'));
   link(t('Tinjau checkout','Review checkout'),o.kind==='renewal'?'/renew/':'/buy/');
 }
 link(t('Lihat lisensi','View license'),'/account/');support();
}
async function main(){
 if(!['buy','renew','payment','terms','refund'].includes(page))sessionStorage.removeItem('kembar.checkout');
 if(!landing){
 document.documentElement.lang=lang;localStorage.setItem('kembar.lang',lang);
 const nav=document.querySelector('nav'),foot=document.querySelector('footer');nav.firstChild.href=t('/id/','/');
 for(const [label,to] of [[t('Harga','Pricing'),'pricing'],['Download','download'],[t('Akun','Account'),'account']])link(label,'/'+to+'/',nav,false);
 params.set('lang',t('en','id'));link(t('EN','ID'),'?'+params,nav,false);
 for(const p of ['privacy','terms','refund','help'])link(p[0].toUpperCase()+p.slice(1),'/'+p+'/',foot,false);
 }else localStorage.setItem('kembar.lang',lang);
 root.replaceChildren();
 if(landing||page==='pricing')return offer();
 if(['privacy','terms','refund','help','ai','requirements','installation'].includes(page))return guide();
 if(page==='login')return login();
 if(page==='buy'||page==='renew')return buy();
 if(page==='payment')return status();
 if(page==='admin')return dashboard();
 if(page==='download')return installers();
 if(page==='account')return account();
}
window.addEventListener('DOMContentLoaded',()=>main().catch(error),{once:true});
async function account(){
 const [s,history]=await Promise.all([request('access'),request('orders')]);
 root.replaceChildren();add('small',s.email);add('h1',t('Akun saya','My account'));
 add('h2',s.batch?(s.batch===11?'Regular':'Founding Creator · Batch '+s.batch):s.plan);
 add('p',s.status.replaceAll('_',' ')+' · '+s.trial.replaceAll('_',' '));
 if(s.renewal){
   for(const [label,when] of [[t('Pembelian','Purchased'),s.paid_at],[t('Aktivasi','Activated'),s.activated_at],[t('Berakhir','Expires'),s.expires_at]])add('p',label+' · '+date(when));
   add('p','Renewal · '+price(s.renewal.amount,s.renewal.currency));
   add('p',t('Sisa renewal harga founding · ','Founding renewals left · ')+s.renewal.founding_renewals_remaining);
   if(s.expires_at&&['active','expired'].includes(s.status)&&s.renewal.currency==='IDR')link(t('Perpanjang','Renew'),'/renew/');
 }else link(t('Lihat harga','View pricing'),'/pricing/');
 download();add('h2',t('Perangkat aktif','Active devices')+' · '+s.devices_used+'/2');
 for(const d of s.devices){const row=add('article',d.name+' · '+date(d.last_seen));button(t('Nonaktifkan','Deactivate'),async()=>{if(confirm(d.name+'?')){await request('devices/'+d.id,null,'DELETE');await account()}},row)}
 add('h2',t('Riwayat pembayaran','Order history'));
 for(const order of history){const row=add('article',date(order.created_at)+' · '+price(order.amount_minor??order.amount_idr,order.currency));add('p',order.order_id+' · '+order.status,row);link(order.status==='paid'?t('Bukti','Receipt'):t('Cek status','Check status'),'/payment/status/?order_id='+encodeURIComponent(order.order_id),row)}
 support();button(t('Keluar','Sign out'),async()=>{await request('auth/logout',{});location.replace('/login/')});
}
async function dashboard(q=''){
 await request('me');root.replaceChildren();add('small','KEMBAR ADMIN');add('h1','Overview');
 if(!adminToken){const token=field('Admin token','password');token.autocomplete='off';button('Masuk',async()=>{adminToken=token.value;try{await dashboard()}catch(e){adminToken='';await dashboard();throw e}});return}
 const get=path=>request('admin/'+path);
 const [{metrics,money},batches,users,orders,logs,funnel]=await Promise.all(['overview','batches','accounts?q='+encodeURIComponent(q),'orders?q='+encodeURIComponent(q),'audit','funnel'].map(get));
 for(const m of money)add('p',m.currency+' · Gross '+price(m.gross,m.currency)+' · Refund '+price(m.refunds,m.currency)+' · Net '+price(m.net,m.currency));
 for(const [key,n] of Object.entries(metrics))add('span',key+' '+n+' • ');
 add('p','Trial → paid '+(metrics.trials?Math.round(100*metrics.converted/metrics.trials):0)+'%');
 const act=(row,label,path,values={})=>button(label,async()=>{
   const reason=prompt('Alasan untuk audit');if(!reason||!confirm(label+' '+path+'?'))return;
   await request('admin/'+path,{confirm:true,reason,...(typeof values==='function'?values():values)});await dashboard(q);
 },row);
 add('h2','Founding Creator');
 for(const b of batches){
   const row=add('article',(b.id===11?'Regular':'Batch '+b.id)+' · '+price(b.idr)+' / '+price(b.usd,'USD')+' · '+(b.opened?'Dibuka':'Ditutup'));
   add('p',`${b.sold}/${b.capacity||'∞'} terjual · ${b.reserved} reservasi · ${b.pending} pending`,row);
   const path='batches/'+b.id+'/';
   if(b.opened)act(row,'Tutup',path+'close');else if(b.sold!==b.capacity&&(b.id===1||batches[b.id-2].sold===10))act(row,'Buka',path+'open');
   act(row,'Ubah harga',path+'price',()=>({idr:Number(prompt('IDR',b.idr)),usd:Number(prompt('USD cents',b.usd))}));
 }
 add('h2','Pelanggan');const search=field('Email atau nomor pesanan');search.value=q;button('Cari',()=>dashboard(search.value));
 for(const u of users){const row=add('article',u.email+' · '+u.status+' · '+u.trial);const path='accounts/'+u.account_id+'/';
   add('p',date(u.activated_at)+' → '+date(u.expires_at),row);
   if(u.trial==='trial_running')act(row,'Reset trial',path+'reset');
   act(row,'Kirim ulang email terakhir',path+'resend');
   for(const d of u.devices)act(row,'Lepas '+d.name,path+'remove',{device:d.id});
 }
 add('h2','Transaksi dan refund');
 for(const o of orders){const row=add('article',o.order_id+' · '+o.email+' · '+price(o.amount,o.currency)+' · '+o.status+' '+(o.review_reason||o.refund||''));if(o.kind!=='legacy')act(row,'Rekonsiliasi','orders/'+o.order_id+'/reconcile')}
 add('h2','Funnel');for(const f of funnel)add('p',f.event+' · '+f.count);
 add('h2','Audit');for(const log of logs)add('article',[log.created,log.actor,log.action,log.target,log.reason].join(' · '));
}
async function installers(){
 add('small','KEMBAR DESKTOP');add('h1','Download Kembar');
 add('p',t('Gratis untuk video pertama. Login setelah install.','Your first video is free. Sign in after installation.'));
 const versions=await request('releases');
 for(const os of ['macos','windows']){
   const platform=os==='macos'?'macOS':'Windows';add('h2',platform);
   const release=versions.find(r=>r.platform===os);
   if(!release){add('p',t('Belum tersedia.','Not yet available.'));continue}
   add('p',`v${release.version} · ${(release.size/1048576).toFixed(1)} MB · ${date(release.released)}`);
   add('p',release.requirements);add('small','SHA256 '+release.sha256);
   link('Download '+platform,downloads+'/v1/download/'+release.file);
 }
 link(t('Panduan install','Installation guide'),'/installation/');link(t('Gabung waitlist','Join waitlist'),t('/id/#waitlist','/#waitlist'));
}
function measure(event,once=''){
 try{
  const consent=JSON.parse(localStorage.getItem('kembar.measurement.v1'));
  if(!api||!consent?.visitor||consent.revoked||sessionStorage.getItem(event+once))return;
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
 privacy:['Privacy',t('Kami menyimpan email terverifikasi, sesi, ID instalasi acak, ID trial, status akses dan riwayat transaksi untuk menyediakan layanan. DOKU memproses pembayaran dan Resend mengirim email. Footage, project, transkrip, API key, percakapan AI dan hasil render tidak dikirim ke server billing. Provider AI pilihan kamu memproses data sesuai pengaturannya. Pengukuran funnel opsional. Hubungi bantuan untuk permintaan data atau penutupan akun.','We store your verified email, sessions, random installation and trial IDs, access and transaction records to provide the service. DOKU processes payments and Resend sends email. Footage, projects, transcripts, API keys, AI chats and renders stay off the billing server. Your chosen AI provider processes data under its own settings. Funnel measurement is optional. Contact support about data or closing an account.')],
 terms:[t('Ketentuan penggunaan','Terms of service'),t('Satu akun untuk dua perangkat pribadi. Satu export trial gratis tanpa watermark. Lisensi berlaku 365 hari sejak aktivasi pertama, mencakup update dan penggunaan offline hingga tujuh hari sejak validasi terakhir selama lisensi aktif. Renewal manual. Harga founding berlaku sekali untuk renewal pertama sampai 30 hari setelah berakhir. Biaya AI ditanggung pengguna. Gunakan materi yang kamu punya izin untuk edit.','One account covers two personal devices. One watermark-free trial export. A license includes updates for 365 days from first activation. Offline access lasts up to seven days after validation within the term. Renew manually. Founding pricing applies once, through 30 days after expiry. You cover AI costs. Use media you have permission to edit.')],
 refund:[t('Draft kebijakan refund','Draft refund policy'),t('Usulan untuk review pemilik sebelum publikasi. Jangka waktu sukarela 14 hari sejak pembayaran masih menunggu persetujuan. Untuk pembayaran ganda atau masalah akses, hubungi bantuan dengan nomor pesanan. Jangan kirim OTP, API key, atau data kartu.','For owner review before publication. A voluntary 14-day window from payment is proposed and awaits approval. For duplicate payments or access issues, contact support with your order number. Never send OTPs, API keys or card details.')],
 ai:[t('Koneksi AI','Connect AI'),t('Buka Pengaturan → Koneksi AI. Pilih coding agent yang sudah login atau provider API kamu. Simpan credential di perangkat dan tes koneksi sebelum import.','Open Settings → AI connections. Select a signed-in coding agent or your API provider. Save credentials on the device and test before importing.')],
 requirements:[t('Persyaratan sistem','System requirements'),t('Lihat versi OS, arsitektur, dan ukuran installer untuk setiap build yang tersedia di halaman download. Siapkan ruang tambahan untuk footage dan file render. Internet diperlukan untuk login dan aktivasi.','See the download page for supported operating systems, architecture and installer size for each available build. Allow extra space for footage and renders. Login and activation require internet.')],
 installation:[t('Panduan instalasi','Installation guide'),t('Pilih build yang sesuai di halaman download. Cocokkan SHA-256, buka installer yang sudah ditandatangani, lalu ikuti petunjuk sistem. Login dengan email pembelian dan hubungkan AI. Jika ada peringatan keamanan, hentikan instalasi dan hubungi bantuan.','Choose your build on Downloads. Check SHA-256, open the signed installer and follow the system prompts. Sign in with the purchase email and connect AI. Stop and contact support if a security warning appears.')],
 help:[t('Bantuan Kembar','Kembar support'),t('Untuk masalah trial, instalasi, atau pembayaran sertakan nomor pesanan jika ada. Jangan lampirkan password, OTP, atau API key.','For trial, installation or payment issues include your order number if available. Leave out passwords, OTPs and API keys.')]
 };
 const [title,text]=docs[page];add('h1',title);add('p',text);
 if(page==='help')link('hello@mail.kembar.web.id','mailto:hello@mail.kembar.web.id');
 for(const key of ['ai','installation','requirements','help'])if(key!==page)link(docs[key][0],'/'+key+'/');download();
}
