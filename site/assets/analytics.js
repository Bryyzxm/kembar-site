// Enable only on builds with the same-origin relay and a configured sandbox key.
(() => {
  if (document.currentScript.dataset.measurement !== 'on') return;
  const label = document.querySelector('#measurement');
  const box = label.querySelector('input');
  const form = document.querySelector('.waitlist');
  const tag = form.elements.tag;
  const original = tag.value;
  const key = 'kembar.measurement.v1';
  let pending, current;
  const retry = document.createElement('button');
  retry.type = 'button';
  retry.hidden = true;
  retry.textContent = document.documentElement.lang === 'id'
    ? 'Pengukuran berhenti di sini. Coba lagi untuk mengonfirmasi.'
    : 'Measurement paused here. Retry withdrawal.';
  label.after(retry);
  retry.addEventListener('click', refresh);
  const channels = ['direct', 'google', 'instagram', 'tiktok', 'youtube', 'x', 'other'];
  const id = () => crypto.randomUUID().replaceAll('-', '');
  function channel() {
    const source = new URLSearchParams(location.search).get('utm_source');
    if (source) return channels.includes(source.toLowerCase()) ? source.toLowerCase() : 'other';
    if (!document.referrer) return 'direct';
    let host = new URL(document.referrer).hostname;
    if (host === location.hostname) {
      try { host = sessionStorage.getItem('kembar_ref')?.split(':')[0]; }
      catch { return 'direct'; }
      if (!host) return 'direct';
    }
    for (const [domain, name] of Object.entries({
      'youtu.be':'youtube', 't.co':'x', 'twitter.com':'x', 'google.co.id':'google'
    })) if (host === domain || host.endsWith('.'+domain)) return name;
    return channels.find(c => host === `${c}.com` || host.endsWith(`.${c}.com`)) || 'other';
  }
  function read() {
    const state = JSON.parse(localStorage.getItem(key));
    if (state && /^[a-f0-9]{32}$/.test(state.visitor) && channels.includes(state.channel)) return state;
  }
  async function send(event, state, journey) {
    try {
      const body = {event, visitor: state.visitor};
      if (event !== 'revoke') body.channel = state.channel;
      if (journey) body.journey = journey;
      const result = await fetch('/api/landing-measurement', {
        method: 'POST', credentials: 'omit', referrerPolicy: 'origin', keepalive: true,
        redirect: 'error', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)
      });
      if (result.ok && event === 'revoke' && pending?.visitor === state.visitor) {
        if (read()?.visitor === state.visitor) localStorage.removeItem(key);
        pending = null;
        refresh();
      }
    } catch { /* Retry on next load/reconnect. Native submission always continues. */ }
  }
  function refresh() {
    tag.value = original;
    box.checked = false;
    try {
      const state = pending || read();
      label.hidden = false;
      box.disabled = !!state?.revoked;
      retry.hidden = !box.disabled;
      current = state;
      if (state?.revoked) {
        pending = state;
        return void send('revoke', state);
      }
      if (state) {
        box.checked = true;
        send('visit', state);
      }
    } catch { label.hidden = true; }
  }
  box.addEventListener('change', () => {
    if (!box.checked && current) {
      pending = {...current, revoked: true};
      try {
        if (read()?.visitor === pending.visitor) localStorage.setItem(key, JSON.stringify(pending));
      } catch {
        try { localStorage.removeItem(key); } catch { /* Keep the in-memory stop and retry. */ }
      }
      return refresh();
    }
    try {
      if (box.checked && !read()) localStorage.setItem(key, JSON.stringify({visitor: id(), channel: channel()}));
      refresh();
    } catch { box.checked = false; label.hidden = true; }
  });
  form.addEventListener('submit', () => {
    tag.value = original;
    try {
      const state = read();
      if (!box.checked || !state || state.revoked) return;
      const journey = id();
      tag.value = `k1-${state.channel}-${journey}`;
      send('submit', state, journey);
    } catch { /* Keep the existing campaign tag. */ }
  });
  window.addEventListener('storage', e => { if (!e.key || e.key === key) refresh(); });
  window.addEventListener('online', refresh);
  window.addEventListener('pageshow', e => { if (e.persisted) refresh(); });
  refresh();
})();
