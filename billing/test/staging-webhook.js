// Dedicated Sandbox ingress. Only the authenticated Wrangler operator can read KV.
// Re-verify the original notification in the disposable billing database.
import { dokuConfig, verifyDokuSignature } from '../src/index.js';
const path = '/webhook/doku';
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const { ok, clientId, secretKey } = dokuConfig(env);
    if (env.DOKU_IS_PRODUCTION !== 'false' || !ok || !env.NOTIFICATIONS) return new Response(null, {status:503});
    if (url.pathname === '/health' && request.method === 'GET') return Response.json({service:'kembar-doku-sandbox',production:false});
    if (request.method !== 'POST' || url.pathname !== path || url.search) return new Response(null, {status:404});
    if (Number(request.headers.get('content-length')) > 65536) return new Response(null, {status:413});
    const body = await request.text();
    if (body.length > 65536 || !await verifyDokuSignature(request, body, secretKey, clientId, path)) return new Response(null, {status:403});
    let data;
    try { data = JSON.parse(body); } catch { return new Response(null, {status:400}); }
    const id = data?.order?.invoice_number, status = data?.transaction?.status;
    if (!/^kb[a-f0-9]{27}$/.test(id) || !/^[A-Z_]{1,32}$/.test(status)) return new Response(null, {status:400});
    const headers = Object.fromEntries(['client-id','request-id','request-timestamp','signature'].map(k=>[k,request.headers.get(k)]));
    await env.NOTIFICATIONS.put(id+'-'+status, JSON.stringify({body,headers}), {expirationTtl:1800});
    return Response.json({received:true});
  },
};
