// Optional sandbox gateway. No PostHog credentials or app cookies at this boundary.
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const secret = env.KEMBAR_RELAY_SECRET;
    const enabled = env.KEMBAR_ANALYTICS === '1' && env.LANDING_ORIGIN === url.origin &&
      url.protocol === 'https:' && typeof secret === 'string' && /^[!-~]{32,256}$/.test(secret) &&
      URL.canParse(env.EDITOR_ORIGIN) && new URL(env.EDITOR_ORIGIN).origin === env.EDITOR_ORIGIN &&
      env.EDITOR_ORIGIN.startsWith('https://') && env.EDITOR_ORIGIN !== url.origin;
    if (url.pathname !== '/api/landing-measurement') {
      const asset = await env.ASSETS.fetch(request);
      if (!enabled || request.method !== 'GET' || asset.status !== 200 ||
          !asset.headers.get('content-type')?.startsWith('text/html')) return asset;
      const headers = new Headers(asset.headers);
      for (const key of ['content-length','content-encoding','etag','last-modified']) headers.delete(key);
      headers.set('cache-control', 'no-store');
      return new Response((await asset.text()).replace('data-measurement="off"', 'data-measurement="on"'), {headers});
    }
    const reply = status => new Response(null, {status, headers: {'Cache-Control':'no-store'}});
    if (!enabled || request.method !== 'POST' || url.search ||
        request.headers.get('origin') !== url.origin ||
        request.headers.get('content-type') !== 'application/json') return reply(403);
    const length = Number(request.headers.get('content-length'));
    if (!(length > 0 && length <= 512)) return reply(413);
    try {
      const bytes = new Uint8Array(length);
      let used = 0;
      for await (const chunk of request.body) {
        if (used + chunk.length > length) return reply(413);
        bytes.set(chunk, used);
        used += chunk.length;
      }
      if (used !== length) return reply(400);
      const data = JSON.parse(new TextDecoder().decode(bytes));
      const valid = v => typeof v === 'string' && /^[a-f0-9]{32}$/.test(v);
      const fields = {visit:'channel,event,visitor',submit:'channel,event,journey,visitor',revoke:'event,visitor'};
      if (!data || typeof data.event !== 'string' || !Object.hasOwn(fields, data.event) ||
          Object.keys(data).sort().join() !== fields[data.event] ||
          !valid(data.visitor) || (data.event === 'submit' && !valid(data.journey)) ||
          (data.event !== 'revoke' && !['direct','google','instagram','tiktok','youtube','x','other'].includes(data.channel)))
        return reply(400);
      const response = await fetch(env.EDITOR_ORIGIN + url.pathname, {
        method:'POST', redirect:'error', headers:{'Content-Type':'application/json', Origin:env.EDITOR_ORIGIN,
          'X-Kembar-Relay':secret},
        body:JSON.stringify(data), signal:AbortSignal.timeout(4000)
      });
      return reply(response.status === 200 ? 204 : 502);
    } catch (error) { return reply(error instanceof SyntaxError ? 400 : 502); }
  }
};
