import { createInterface } from 'node:readline/promises';

// DOKU Sandbox > Settings > Simulator > Non SNAP > BNI > Register.
export const BNI_SIMULATOR = 'https://portalbeta.bni-ecollection.com/partner/simulator/payment-simulator/index';
const hosted = ['https://sandbox.doku.com', 'https://staging.doku.com'];
const account = '#paymentsimulatorform-virtual_account';
const payment = '#paymentsimulatorform-total_paid';
const amount = /^(?:149000(?:[.,]00)?|149\.000(?:,00)?|149,000(?:\.00)?)$/;

function checkOrigins(page, simulator) {
  const checkout = new URL(page.url());
  if (!hosted.includes(checkout.origin) || checkout.username || checkout.password ||
      simulator.url() !== BNI_SIMULATOR) throw new Error('Sandbox origin mismatch');
}

function checkoutVA(text, invoice) {
  const numbers = [...new Set(text.match(/\b\d{12,20}\b/g) || [])];
  const totals = [...text.matchAll(/\bTotal Payment\b/gi)];
  const total = /\bTotal Payment\s+(?:IDR|Rp)\.?\s*([\d.,]+)(?=\s*(?:\n|$))/i.exec(text)?.[1];
  const invoices = [...text.matchAll(/Invoice Number:\s*(\S+)/gi)];
  const id = invoices[0]?.[1];
  const va = /Virtual Account\s+BNI\s+Virtual Account Number\s+(\d{16})\b/i.exec(text)?.[1];
  if (!invoice || invoices.length !== 1 || id !== invoice || (text.match(/Virtual Account Number\b/gi) || []).length !== 1 ||
      totals.length !== 1 || !amount.test(total) ||
      numbers.length !== 1 || !va || va !== numbers[0])
    throw new Error('Checkout invoice, BNI VA or amount mismatch');
  return va;
}

async function checkBill(simulator, va) {
  const text = await simulator.locator('body').innerText({ timeout: 5000 });
  const bills = [...text.matchAll(/VA Number\s+(\d+)\s+Billing Amount\s+IDR\s+([\d.,]+)\s+Payment Amount/gi)];
  if (bills.length !== 1 || bills[0][1] !== va || !amount.test(bills[0][2]) ||
      await simulator.locator(account).inputValue() !== va ||
      (await simulator.locator('#paymentsimulatorform-direction option:checked').innerText()).trim() !== 'Credit')
    throw new Error('Simulator VA, amount or direction mismatch');
}

export async function driveSandboxBni(page, simulator, getState, { invoice, actions, write = console.log } = {}) {
  checkOrigins(page, simulator);
  const terminal = actions ? null : createInterface({ input: process.stdin, output: process.stdout });
  let va;
  const check = async () => {
    checkOrigins(page, simulator);
    const state = await getState();
    if (state.status !== 'pending' || state.confirmed || !(state.deadline > Date.now()))
      throw new Error('Checkout is no longer payable');
    return checkoutVA(await page.locator('body').innerText({ timeout: 5000 }), invoice);
  };
  try {
    for (;;) {
      const action = actions ? actions.shift() ?? 'finish' :
        await terminal.question('BNI Sandbox (info, inquiry, pay, status, finish)> ');
      if (action === 'finish') return;
      if (action === 'status' || action === 'info') {
        const { status, confirmed } = await getState();
        write({ status, confirmed, matched: Boolean(va) });
        continue;
      }
      if (action === 'inquiry' && !va) {
        const number = await check();
        checkOrigins(page, simulator);
        await simulator.locator(account).fill(number);
        await simulator.locator('#searchva').click();
        await simulator.locator(payment).waitFor({ state: 'visible', timeout: 12000 });
        checkOrigins(page, simulator);
        await checkBill(simulator, number);
        va = number;
        write('BNI Register matched the hosted VA and IDR 149000. Type pay once to simulate.');
        continue;
      }
      if (action === 'pay' && va) {
        if (await check() !== va) throw new Error('Checkout VA changed');
        await checkBill(simulator, va);
        const field = simulator.locator(payment);
        await field.fill('149000');
        await field.press('Tab');
        const flag = simulator.getByRole('button', { name: 'Flag', exact: true });
        if (await flag.count() !== 1) throw new Error('Simulator payment control is ambiguous');
        // Wait for blur validation before trusting the bank form again.
        await flag.click({ trial: true, timeout: 5000 });
        if (!amount.test(await field.inputValue()))
          throw new Error('Simulator payment control or value mismatch');
        await checkBill(simulator, va);
        if (await check() !== va) throw new Error('Checkout VA changed');
        checkOrigins(page, simulator);
        // Check and submit in one browser task. A delayed re-render cannot
        // change a validated Credit into another amount or direction.
        const sent = await flag.evaluate((button, { url, va, pattern }) => {
          const field = id => document.querySelector('#paymentsimulatorform-' + id);
          const direction = field('direction')?.selectedOptions[0]?.textContent.trim();
          if (location.href !== url || button.disabled || direction !== 'Credit' ||
              field('virtual_account')?.value !== va ||
              !new RegExp(pattern).test(field('total_paid')?.value)) return false;
          button.click();
          return true;
        }, { url: BNI_SIMULATOR, va, pattern: amount.source });
        if (!sent) throw new Error('Simulator form changed before submission');
        write('Simulation submitted once. Waiting for the signed webhook and Checkout return.');
        return;
      }
      write('Action unavailable. Use inquiry before pay.');
    }
  } finally {
    terminal?.close();
  }
}
