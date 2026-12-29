// The official Non-SNAP simulator and the inline Sandbox test-account flows.
// Never accept a tester's phone number, PIN or OTP from the command line.
const sandbox = 'https://sandbox.doku.com';
const staging = 'https://staging.doku.com';
const base = sandbox + '/integration/simulator/';
export const wallets = new Map([
  ['QRIS', { hint: 'Offline rehearsal only. DOKU has no QRIS Sandbox.' }],
  ['EMONEY_DOKU', { hint: 'Use Settings → Simulator → E Money → DOKU Wallet (Non SNAP) and its Success tester.' }],
  ['EMONEY_DANA', { hint: 'Use Show test account → Success Payment and Show test PIN → Valid in DANA.' }],
  ['EMONEY_OVO', { url: base+'ovo/inquiry', hint: 'Use an Active OVO tester, then match the hosted invoice in Inquiry.' }],
  ['EMONEY_SHOPEE_PAY', { url: base+'shopeepay', hint: 'Follow the Jump App redirect to the Shopee Pay Sandbox tester only.' }],
  ['EMONEY_LINKAJA', { url: base+'linkaja/identify', hint: 'Use only the LinkAja Sandbox redirect for this order. Never use the example token.' }],
]);

export function payable(url, state, expected) {
  const u = new URL(url);
  if (![sandbox,staging].includes(u.origin) || u.username || u.password ||
      (expected && url !== expected) || state.status !== 'pending' ||
      state.confirmed || !(state.deadline > Date.now())) throw Error('Sandbox order not payable');
}

export function matchBill(text, invoice, kind) {
  const ids = [...text.matchAll(/\bInvoice Number:?\s+(\S+)/gi)];
  const label = kind === 'simulator' ? 'Transaction Amount:' : 'Total Payment';
  const totals = [...text.matchAll(new RegExp(label+'\\s+IDR\\s+([^\\s]+)', 'gi'))];
  if (!/^kb[a-f0-9]{27}$/.test(invoice) || (text.match(/\bInvoice Number\b/gi)||[]).length !== 1 ||
      ids.length !== 1 || ids[0][1] !== invoice ||
      text.split(new RegExp(label,'i')).length !== 2 || totals.length !== 1 ||
      !['149000','149.000','149,000','149000.00'].includes(totals[0][1]))
    throw Error('Unmatched invoice or amount');
}

export function matchDana(text) {
  if (!text.includes('DANA Balance') || text.split(/Total Amount/i).length !== 2 ||
      !/Total Amount\s+Rp\s*149\.000\s+PAY\b/.test(text)) throw Error('Unmatched DANA total');
}

const body = page => page.locator('body').innerText({timeout:4000});
// CSS can uppercase the visual label while the accessible name stays in title case.
const button = (page,name) => page.getByRole('button',{name:new RegExp('^'+name+'$','i')});
async function submit(page, name, guard, fields = {}) {
  const control = button(page,name);
  await control.click({trial:true,timeout:8000});
  const snapshot = await body(page);
  const url = page.url();
  const deadline = guard(snapshot);
  const sent = await control.evaluate((el,args) => {
    if (location.href !== args.url || document.body.innerText !== args.snapshot ||
        el.disabled || Date.now() >= args.deadline) return false;
    for(const [key,value] of Object.entries(args.fields)){
      const nodes=document.querySelectorAll(key);
      if(nodes.length!==1 || nodes[0].value!==value)return false;
    }
    el.click();
    return true;
  },{url,snapshot,fields,deadline});
  if (!sent) throw Error('Simulator changed before submission');
}

async function ovo(page, simulator, invoice, check, progress) {
  progress('OVO hosted form');
  const inquiry = wallets.get('EMONEY_OVO').url;
  const payment = base+'ovo/payment';
  const checkHosted = text => {
    matchBill(text, invoice, 'hosted');
    if (!/e-Wallet\s+OVO\s+Please Fill this Form/i.test(text)) throw Error('Wrong hosted wallet');
    check(simulator, inquiry);
    return check(page);
  };
  const field = page.getByPlaceholder('Input your phone number');
  await field.waitFor();
  checkHosted(await body(page));
  const phone = (await body(simulator)).match(/(?:^|\n)Active\s+(08\d{8,12})\b/)?.[1];
  if (!phone) throw Error('No OVO test account');
  await field.fill(phone);
  await submit(page,'Pay Now',checkHosted,{'input[placeholder="Input your phone number"]':phone});
  progress('OVO approval window');
  await page.getByText('Payment in Progress',{exact:true}).waitFor();
  const waiting = async () => {
    const text = await body(page);
    matchBill(text,invoice,'hosted');
    const seconds = Number(text.match(/OVO app within\s+(\d+)\s+Seconds/i)?.[1]);
    if (!(seconds > 0) || /unknown error|something went wrong|try again|expired/i.test(text)) throw Error('OVO approval window closed');
    return Math.min(check(page),Date.now()+seconds*1000);
  };
  await waiting();
  progress('OVO inquiry');
  check(simulator,inquiry);
  await simulator.locator('#ovo_phone_number').fill(phone);
  await simulator.locator('#merchantInvoice').fill(invoice);
  await submit(simulator,'INQUIRY',()=>check(simulator,inquiry),{'#merchantInvoice':invoice,'#ovo_phone_number':phone});
  await simulator.waitForURL(payment,{timeout:10000});
  progress('OVO Cash confirmation');
  const option = simulator.locator('select option:checked');
  if ((await option.innerText()).trim()!=='Pay with OVO Cash') throw Error('Unexpected OVO payment option');
  const cash = await simulator.locator('select').inputValue();
  const until = await waiting();
  await submit(simulator,'PAY NOW',text=>{
    matchBill(text,invoice,'simulator');
    const phones=[...text.matchAll(/Phone Number:\s+(\S+)/gi)];
    if (!text.includes('OVO Simulator') || phones.length!==1 || phones[0][1]!==phone) throw Error('Wrong OVO tester');
    check(page);
    return Math.min(until,check(simulator,payment));
  },{select:cash});
}

// DANA does not repeat the merchant invoice on its simulator. Stay on the
// original Checkout tab and require the API echo and the exact IDR total.
async function dana(page, check, progress) {
  progress('DANA account');
  const stage = name => {
    const u = new URL(page.url());
    if (u.origin!==sandbox || !u.pathname.endsWith('/dana/'+name)) throw Error('Unexpected DANA page');
    // PAY can race its signed notification. OK only follows the result.
    if (name !== 'payment-result') return check(page);
  };
  const tester = async (name,label,where) => {
    await button(page,name).waitFor();
    stage(where);
    await button(page,name).click();
    const row = page.getByRole('row').filter({hasText:label});
    await row.first().waitFor();
    const value = (await row.innerText()).trim().split(/\s+/).at(-1);
    await page.keyboard.press('Escape');
    stage(where);
    return value;
  };
  const phone=await tester('Show test account',/^Success Payment/,'activation');
  if(!/^\d{8,15}$/.test(phone))throw Error('Missing DANA tester');
  await page.locator('#phone').fill(phone);
  await submit(page,'NEXT',()=>stage('activation'),{'#phone':phone});
  progress('DANA test authorization');
  const pin=await tester('Show test PIN',/^Valid/,'login');
  const inputs=page.locator('input:visible');
  if(!/^\d{6}$/.test(pin)||await inputs.count()!==6)throw Error('Invalid simulator controls');
  await inputs.first().focus();
  stage('login');
  await page.keyboard.type(pin,{delay:90});
  progress('DANA payment');
  await submit(page,'PAY',text=>{matchDana(text);return stage('payment-detail')});
  progress('DANA result');
  await button(page,'OK').waitFor();
  stage('payment-result');
  if ((await body(page)).includes('Payment Successful')) await button(page,'OK').click();
}

export async function driveWallet(page, simulator, method, invoice, getState, echo, progress = ()=>{}) {
  const check = (target,expected) => {
    const state=getState();
    payable(target.url(),state,expected);
    return state.deadline;
  };
  if (!echo || !wallets.has(method)) throw Error('Missing Checkout echo');
  check(page);
  if (method==='EMONEY_OVO') return ovo(page,simulator,invoice,check,progress);
  if (method==='EMONEY_DANA') return dana(page,check,progress);
  throw Error('Interactive Sandbox only');
}
