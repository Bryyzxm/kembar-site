// Exercise the actual Playwright controls without sending a request to either provider.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { BNI_SIMULATOR, driveSandboxBni } from './helpers/sandbox-drive.js';

const browser = await chromium.launch({ headless: true, args: ['--mute-audio'] });
try {
  const invoice = 'kb' + 'a'.repeat(27), va = '1234567890123456';
  const page = await browser.newPage(), bank = await browser.newPage();
  const fixture = async (target, url, body) => {
    await target.route('**/*', r => r.request().url() === url ?
      r.fulfill({contentType:'text/html', body}) : r.abort());
    await target.goto(url);
  };
  await fixture(page, 'https://staging.doku.com/checkout', `
    Invoice Number: ${invoice}<br>Total Payment<br>IDR 149.000<br>
    Virtual Account<br>BNI<br>Virtual Account Number<br>${va}`);
  await fixture(bank, BNI_SIMULATOR, `
    <input id="paymentsimulatorform-virtual_account">
    <button id="searchva" onclick="setTimeout(()=>details.hidden=false,100)">Search</button>
    <div hidden id="details">VA Number<br>${va}<br>Billing Amount<br>IDR 149000<br>Payment Amount
    <input id="paymentsimulatorform-total_paid">
    <select id="paymentsimulatorform-direction"><option>Credit</option><option>Debit Only</option></select>
    <button onclick="this.textContent='Submitted'">Flag</button></div>`);
  const state = () => ({status:'pending', deadline:Date.now()+60000});
  await driveSandboxBni(page, bank, state, {invoice, actions:['inquiry','pay','pay']});
  assert.equal(await bank.locator('#paymentsimulatorform-virtual_account').inputValue(),va);
  assert.equal(await bank.locator('#paymentsimulatorform-total_paid').inputValue(),'149000');
  assert.equal(await bank.getByText('Submitted').count(),1);
  for (const change of ['amount', 'direction']) {
    await bank.reload();
    await bank.evaluate(change => {
      const flag = document.querySelector('#details button');
      flag.disabled = true;
      const amount = document.querySelector('#paymentsimulatorform-total_paid');
      amount.onblur = () => setTimeout(() => {
        if (change === 'amount') amount.value = '148000';
        else document.querySelector('select').selectedIndex = 1;
        flag.disabled = false;
      }, 450);
    }, change);
    await assert.rejects(driveSandboxBni(page, bank, state,
      {invoice,actions:['inquiry','pay'],write() {}}), /Simulator/, 'changed form must not submit');
    assert.equal(await bank.getByText('Submitted').count(),0);
  }
  console.log('BNI Register browser fixture PASS (no provider traffic)');
} finally {
  await browser.close();
}
