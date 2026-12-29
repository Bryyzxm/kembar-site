import {createServer} from 'node:http';
import {once} from 'node:events';
import {generateKeyPairSync} from 'node:crypto';
import worker from '../../src/index.js';
import {dokuEnv,postDoku,dokuNotification,hostedResponse} from './doku.js';

// Test-process-only transport. The Worker has no test login route or real provider credentials.
export async function fixture({origin='http://127.0.0.1:8789',gateway}={}){
 const keys=generateKeyPairSync('ed25519');
 const env=dokuEnv(undefined,{SITE:'http://127.0.0.1:8779',ALLOWED_ORIGIN:'http://127.0.0.1:8779',RESEND_API_KEY:'fixture',OTP_SECRET:crypto.randomUUID(),ADMIN_EMAIL:'owner@example.org',ADMIN_TOKEN:crypto.randomUUID(),ACCESS_SIGNING_KEY:keys.privateKey.export({type:'pkcs8',format:'der'}).toString('base64')});
 delete env.LEGACY_CHECKOUT;
 const raw=env.DB.raw, original=globalThis.fetch;
 raw.exec('PRAGMA foreign_keys=ON; UPDATE pricing_batches SET opened=1 WHERE id=1');
 const inbox=new Map();
 const server=createServer(async(req,res)=>{
   try{
    const data=[];for await(const chunk of req)data.push(chunk);
    const result=await worker.fetch(new Request(origin+req.url,{method:req.method,headers:req.headers,body:data.length?Buffer.concat(data):undefined}),env);
    res.writeHead(result.status,Object.fromEntries(result.headers));res.end(Buffer.from(await result.arrayBuffer()));
   }catch{res.writeHead(500);res.end()}
 });
 server.listen(8789,'127.0.0.1');await once(server,'listening');
 globalThis.fetch=async(url,options)=>{
   if(url==='https://api.resend.com/emails'){
     const m=JSON.parse(options.body);if(m.subject.includes('Kode'))inbox.set(m.to[0],m.text.match(/\d{6}/)[0]);
     return Response.json({ok:true});
   }
   if(gateway)return gateway(url,options);
   if(url==='https://api-sandbox.doku.com/checkout/v1/payment')return hostedResponse(JSON.parse(options.body));
   throw Error('unexpected provider');
 };
 return {env,raw,inbox,publicKey:keys.publicKey.export({format:'der',type:'spki'}).subarray(-32).toString('base64'),
   async pay(){const o=raw.prepare('SELECT * FROM orders ORDER BY rowid DESC LIMIT 1').get();await postDoku(worker,env,dokuNotification(o.order_id,{amount:o.amount_idr,channelId:o.method}));return o.order_id},
   close(){globalThis.fetch=original;server.close();server.closeAllConnections();raw.close()}};
}
