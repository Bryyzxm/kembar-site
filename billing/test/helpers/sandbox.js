import { readFileSync, lstatSync, existsSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

export const SANDBOX_NOTIFICATION_URL =
  'https://kembar-doku-sandbox.bryyzxm.workers.dev/webhook/doku';

function requireOK(ok, message) {
  if (!ok) throw Object.assign(new Error(message), { name: 'SetupError' });
}

export function sandboxNotificationUrl(value = SANDBOX_NOTIFICATION_URL) {
  requireOK(
    value === SANDBOX_NOTIFICATION_URL,
    'Use the approved HTTPS Sandbox Notification URL.',
  );
  const url = new URL(value);
  requireOK(
    url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      url.pathname === '/webhook/doku',
    'Use the approved HTTPS Sandbox Notification URL.',
  );
  return url.href;
}

export function credentials(directory = process.cwd()) {
  const sandbox = join(directory, '.dev.vars.sandbox');
  const path = existsSync(sandbox) ? sandbox : join(directory, '.dev.vars');
  requireOK(existsSync(path), 'Missing Sandbox credentials. Run python3 test/configure-sandbox.py locally.');
  const meta = lstatSync(path);
  requireOK(
    meta.isFile() && meta.uid === process.getuid() && !(meta.mode & 0o077),
    'Expected an owner-only local file (chmod 600).',
  );
  const {
    DOKU_CLIENT_ID: id,
    DOKU_SECRET_KEY: key,
    DOKU_IS_PRODUCTION: prod,
  } = parseEnv(readFileSync(path, 'utf8'));
  requireOK(prod === 'false', 'Require DOKU_IS_PRODUCTION=false.');
  requireOK(
    /^(?:BRN|MCH)-[A-Za-z0-9_-]+$/.test(id) && id !== 'MCH-0001-TEST',
    'Invalid Sandbox Client ID. Paste the full BRN- or MCH- value without spaces.',
  );
  requireOK(key && !/\s/.test(key), 'Invalid Sandbox Secret Key. Paste a nonempty value without spaces.');
  return { DOKU_CLIENT_ID: id, DOKU_SECRET_KEY: key };
}

// One durable, owner-only checkpoint before the first network write. Browser
// closure, a timeout or a killed process must not permit a second invoice.
import {writeFileSync,unlinkSync,mkdirSync} from 'node:fs';
export function pendingInvoice(directory=process.cwd()){
  const dir=join(directory,'.wrangler');mkdirSync(dir,{recursive:true,mode:0o700});
  const path=join(dir,'doku-outstanding.json');
  function read(){
    if(!existsSync(path))return null;
    const row=JSON.parse(readFileSync(path,'utf8'));
    requireOK(/^kb[a-f0-9]{27}$/.test(row.id)&&Number.isSafeInteger(row.created)&&row.amount===149000&&Number.isInteger(row.minutes)&&row.minutes>=15&&row.minutes<=999999,'Invalid Sandbox checkpoint');
    return row;
  }
  return {read,
    begin(id,method,minutes){
      requireOK(!read(),'Check the outstanding Sandbox invoice first.');
      writeFileSync(path,JSON.stringify({id,method,minutes,amount:149000,created:Date.now()}),{flag:'wx',mode:0o600});
    },
    reject(id,httpStatus,payload){
      // An invoice conflict, proxy error or unexpected schema needs reconciliation.
      const message=payload?.message;
      const definitive=typeof message==='string' &&
        /^(?:channel inactive|invalid payment method|payment method (?:is )?(?:invalid|not supported))$/i.test(message.trim());
      requireOK(definitive && !('response' in payload),'Unconfirmed Sandbox rejection');
      requireOK(read()?.id===id&&[400,422].includes(httpStatus),'Unconfirmed Sandbox rejection');
      unlinkSync(path);
    },
    finish(id,status,{statusOnly=false}={}){
      requireOK(read()?.id===id&&['paid','expired','refunded'].includes(status),'Unconfirmed Sandbox result');
      if(statusOnly&&status==='paid')return;
      unlinkSync(path);
    }
  };
}

// DOKU may continue returning PENDING after the advertised deadline.
export async function waitForExpiry(deadline,check,pause=sleep,now=Date.now){
  await pause(Math.max(0,deadline+61000-now()));
  for (let attempt=1; ; attempt++){
    const state=await check();
    if(attempt===6 || !['pending','processing'].includes(state.status))return state;
    await pause(60000);
  }
}
