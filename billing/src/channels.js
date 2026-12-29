// Exact Checkout codes, including case. Service activation alone doesn't enable a method.
// https://docs.doku.com/developers/accept-payments/doku-checkout/configuration/supported-payment-methods
export const channels = new Map([
  ['VIRTUAL_ACCOUNT_BCA', 'BCA Virtual Account'],
  ['QRIS', 'QRIS'],
  ['VIRTUAL_ACCOUNT_BNI', 'BNI Virtual Account'],
  ...Object.entries({
    BANK_MANDIRI: 'Mandiri', BANK_SYARIAH_MANDIRI: 'BSI', BRI: 'BRI', DOKU: 'DOKU',
    BANK_PERMATA: 'Permata', BANK_CIMB: 'CIMB Niaga', BANK_DANAMON: 'Danamon',
    BTN: 'BTN', BNC: 'BNC', BSS: 'BSS', BJB: 'BJB', Sinarmas: 'Sinarmas',
  }).map(([code, bank]) => ['VIRTUAL_ACCOUNT_' + code, bank + ' Virtual Account']),
  ['EMONEY_OVO', 'OVO'], ['EMONEY_SHOPEE_PAY', 'ShopeePay'], ['EMONEY_DOKU', 'DOKU Wallet'],
  ['EMONEY_LINKAJA', 'LinkAja'], ['EMONEY_DANA', 'DANA'],
  ['CREDIT_CARD', 'Kartu kredit / Credit card'], ['GOOGLE_PAY', 'Google Pay'],
  ['KARTU_KREDIT_INDONESIA', 'Kartu Kredit Indonesia'],
  ['ONLINE_TO_OFFLINE_ALFA', 'Alfa Group'], ['ONLINE_TO_OFFLINE_INDOMARET', 'Indomaret'],
  ['PEER_TO_PEER_AKULAKU', 'Akulaku'], ['PEER_TO_PEER_KREDIVO', 'Kredivo'],
  ['PEER_TO_PEER_INDODANA', 'Indodana'], ['DIRECT_DEBIT_BRI', 'BRI Direct Debit'],
  ['JENIUS_PAY', 'Jenius Pay'],
]);

// The dashboard selection is evidence of configuration only. No private or
// public approval can be inferred from it. Maybank has no confirmed API code.
const waves = [
  ['VIRTUAL_ACCOUNT_BCA','DIRECT_DEBIT_BRI','JENIUS_PAY','PEER_TO_PEER_KREDIVO','PEER_TO_PEER_INDODANA'],
  ['VIRTUAL_ACCOUNT_BNI'],
  ['VIRTUAL_ACCOUNT_BRI','VIRTUAL_ACCOUNT_BANK_PERMATA','VIRTUAL_ACCOUNT_BANK_CIMB','VIRTUAL_ACCOUNT_BANK_DANAMON','VIRTUAL_ACCOUNT_BANK_SYARIAH_MANDIRI','VIRTUAL_ACCOUNT_DOKU'],
  ['VIRTUAL_ACCOUNT_BJB','VIRTUAL_ACCOUNT_BNC','VIRTUAL_ACCOUNT_BTN','VIRTUAL_ACCOUNT_Sinarmas'],
  ['EMONEY_DOKU','ONLINE_TO_OFFLINE_ALFA','ONLINE_TO_OFFLINE_INDOMARET'],
  ['QRIS','EMONEY_DANA','EMONEY_OVO','EMONEY_SHOPEE_PAY','EMONEY_LINKAJA'],
  ['VIRTUAL_ACCOUNT_BANK_MANDIRI','VIRTUAL_ACCOUNT_BSS'],
  ['CREDIT_CARD','KARTU_KREDIT_INDONESIA','GOOGLE_PAY'],['PEER_TO_PEER_AKULAKU']
];
const customerFields={
  PEER_TO_PEER_AKULAKU:['name','phone','address','postcode','state','city'],
  PEER_TO_PEER_KREDIVO:['name','phone','address','postcode','city'],
  PEER_TO_PEER_INDODANA:['name','last_name','phone','address','postcode','city'],
  JENIUS_PAY:['name']
};
// Published reference limits. Merchant/issuer-specific limits and fees still
// require a measured contract before any remote checkout is opened.
const published={
 BCA:[10000,50000000],BANK_MANDIRI:[1,300000000],BANK_SYARIAH_MANDIRI:[1,100000000],BRI:[1,500000000],
 BNI:[1,50000000],DOKU:[1,250000000],BANK_PERMATA:[1,9999999999],BANK_CIMB:[10000,50000000000],
 BANK_DANAMON:[1,200000000],BTN:[1,9999999999],Sinarmas:[1,50000000],
 QRIS:[1,10000000],EMONEY_OVO:[10000,2000000],EMONEY_SHOPEE_PAY:[10000,2000000],
 EMONEY_DOKU:[10000,null],EMONEY_DANA:[10000,null],EMONEY_LINKAJA:[10000,null],
 CREDIT_CARD:[10000,null],KARTU_KREDIT_INDONESIA:[10000,null],ONLINE_TO_OFFLINE_ALFA:[null,2500000],
 ONLINE_TO_OFFLINE_INDOMARET:[null,5000000],DIRECT_DEBIT_BRI:[10000,20000000],JENIUS_PAY:[10000,null],PEER_TO_PEER_INDODANA:[10000,null]
};
export const catalog=new Map([...channels].map(([code,name])=>{
  const wave=waves.findIndex(list=>list.includes(code));
  const category=code.startsWith('VIRTUAL_ACCOUNT_')?'va':code.startsWith('EMONEY_')?'wallet':
    code.startsWith('ONLINE_TO_OFFLINE_')?'retail':code.startsWith('PEER_TO_PEER_')?'paylater':
    code==='QRIS'?'qris':wave===7?'card':'debit';
  const sandbox=['VIRTUAL_ACCOUNT_BCA','VIRTUAL_ACCOUNT_BNI'].includes(code);
  return [code,{code,name,wave,category,fields:customerFields[code]||[],
    lineItems:category==='paylater'||['JENIUS_PAY','KARTU_KREDIT_INDONESIA'].includes(code),
    personal:wave===0?'restricted':code==='GOOGLE_PAY'?'conditional':'candidate',
    sandbox:code==='QRIS'?'unsupported':sandbox?'service active':'unverified',production:code==='QRIS'?'UPDATING':wave>0&&wave<=4?'selected':'unverified',
    refund:category==='card'?'dashboard-confirm':'support-confirm',channel:code,
    published:published[code.replace('VIRTUAL_ACCOUNT_','')]||[null,null],
    evidenceDate:code==='QRIS'?'2026-12-28':'2026-12-27',verifiedMinutes:null,min:null,max:null,fee:null,
    blocker:wave===0?'Personal':code==='GOOGLE_PAY'?'eligibility':code==='QRIS'?'activation':'hosted payment + webhook',
  }];
}));
const entries = value => value ? value.split(',').map(s => s.trim()) : [];
const proof=x=>typeof x==='string'&&x.trim().length>0;
const integer=n=>Number.isSafeInteger(n)&&n>=0;
// Contracts are operator evidence, scoped to one deployment. No amount,
// channel alias or release decision is accepted from a browser.
export function checkoutMethods(env,kind='purchase',amount,privateTest=false){
  const live=env.DOKU_IS_PRODUCTION==='true';
  if(env.CHECKOUT_DISABLED==='true'||!['true','false'].includes(env.DOKU_IS_PRODUCTION))return [];
  const windows=new Map();
  for(const entry of [...entries(env.DOKU_METHODS_15M).map(code=>code+':15'),...entries(env.DOKU_LONG_METHODS)]){
    const [code,minutes,...extra]=entry.split(':');
    if(extra.length||!catalog.has(code)||windows.has(code)||!/^\d{2,6}$/.test(minutes)||Number(minutes)<15||String(Number(minutes))!==minutes)return [];
    if(minutes==='15'&&!entries(env.DOKU_METHODS_15M).includes(code))return [];
    windows.set(code,Number(minutes));
  }
  let evidence;
  try{evidence=JSON.parse(env.DOKU_CONTRACTS||'{}')}catch{return []}
  const verified=new Set(entries(env.DOKU_PRODUCTION_VERIFIED));
  const methods=[];
  for(const [code,minutes] of windows){
    const c=catalog.get(code), e=evidence?.[code];
    if(live&&c.wave<=0)continue;
    // DOKU has no QRIS Sandbox. A local fixture can rehearse the flow.
    // A production contract must reference the merchant's final PTEN approval.
    const qris=code==='QRIS';
    if(qris && (live ? env.BILLING_ENV!=='production' :
       env.BILLING_ENV && env.BILLING_ENV!=='local'))continue;
    if(live||env.BILLING_ENV==='staging'||e){
      if(!e||!Array.isArray(e.kinds)||!e.kinds.includes(kind)||e.minutes!==minutes||
         ![e.min,e.max,e.fee].every(integer)||!e.min||e.max<e.min||(amount!==undefined&&(!integer(amount)||amount<e.min||amount>e.max))||
         e.channel!==c.channel||e.active!==true)continue;
      if(qris){
        if(!live || e.activation!=='Approved by PTEN' || !proof(e.activationEvidence) || !proof(e.rehearsal))continue;
      }else if(!proof(e.sandbox))continue;
      if(live&&(!proof(e.staging)||e.personal!==true||!proof(e.review)))continue;
      if(live&&!privateTest&&(!verified.has(code+':'+minutes)||!proof(e.privatePayment)||!proof(e.settlement)||!proof(e.refund)||!proof(e.desktop)||!proof(e.releaseApproval)))continue;
    }
    methods.push({code,name:c.name,minutes,category:c.category,fields:c.fields,channel:e?.channel||code});
  }
  return methods;
}
