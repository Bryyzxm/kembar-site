import {fixture} from './helpers/local.js';
import worker from '../src/index.js';
import {spawn} from 'node:child_process';
import {resolve} from 'node:path';
import {createInterface} from 'node:readline';
import {once} from 'node:events';
import assert from 'node:assert/strict';
const desktop=resolve(process.argv[2]),runtime=resolve(process.argv[3]);
const f=await fixture();
const child=spawn('python3',['tests/commerce_e2e.py',runtime,'desktop/build/billing/integration-'+Date.now()],{cwd:desktop,env:{...process.env,KEMBAR_TEST_COMMERCE:'1',KEMBAR_BILLING_PUBLIC_KEY:f.publicKey},stdio:['pipe','pipe','inherit']});
const done=once(child,'exit');
try{
 for await(const line of createInterface({input:child.stdout})){
  if(!line.startsWith('fixture:')){console.log(line);continue}
  const [action,session]=line.slice(8).split(' ');
  let value=true;
  if(action==='mail')value=f.inbox.get('creator@example.org');
  if(action==='completed')value=!!f.raw.prepare('SELECT completed FROM trials').get()?.completed;
  if(action==='checkout'){
   let cookie='';
   const call=async(path,body)=>{
    const res=await worker.fetch(new Request('http://127.0.0.1:8789/v1/'+path,{method:body?'POST':'GET',headers:{cookie,'x-kembar-checkout':'1'},body:body?JSON.stringify(body):undefined}),f.env);
    assert.equal(res.status,200,path);cookie=res.headers.get('set-cookie')?.split(';')[0]||cookie;return res.json();
   };
   await call('checkout/exchange',{session});const q=await call('quote');await call('checkout',{...q,method:q.methods[0].code});await f.pay();
  }
  child.stdin.write(JSON.stringify(value)+'\n');
 }
 assert.equal((await done)[0],0);assert.equal(f.raw.prepare("select count(*) n from entitlements where status='active'").get().n,1);
}finally{if(child.exitCode===null)child.kill();f.close()}
