(() => {
  'use strict';
  const id = document.documentElement.lang === 'id';
  const text = (en, indo) => id ? indo : en;
  const one = selector => document.querySelector(selector);
  const all = selector => [...document.querySelectorAll(selector)];
  const motion = matchMedia('(prefers-reduced-motion: reduce)');

  // Keep the native POST and the original campaign through a language switch.
  const form = one('.waitlist');
  const email = form.elements.email;
  const message = one('#status-band');
  const source = new URLSearchParams(location.search).get('utm_source');
  const refer = document.referrer && new URL(document.referrer);
  let host = refer && refer.host !== location.host ? refer.host : '';
  try {
    if (refer && refer.host === location.host) host = sessionStorage.getItem('kembar_ref') || '';
    sessionStorage.setItem('kembar_ref',host);
  } catch { /* The native form also works with storage blocked. */ }
  const attribution = source ? 'utm:' + source : host ? 'ref:' + host : '';
  if (attribution) form.elements.tag.value = (form.elements.tag.value + '-' + attribution).slice(0, 100);
  all('a[hreflang]').forEach(link => {
    link.search = location.search;
    link.addEventListener('click', () => {
      document.cookie = `kembar_lang=${link.hreflang};path=/;max-age=31536000;samesite=lax`;
    });
  });
  email.addEventListener('invalid', event => {
    event.preventDefault();
    message.textContent = email.value ? text('Check your email address, for example you@example.com.', 'Cek alamat email kamu. Contoh: kamu@example.com.') : text('Enter your email address.', 'Masukkan alamat email kamu.');
    email.setAttribute('aria-invalid','true');
    email.focus();
  });
  function clearMessage() {
    email.removeAttribute('aria-invalid');
    message.textContent = '';
  }
  email.addEventListener('input', clearMessage);
  window.addEventListener('pageshow', clearMessage);
  form.addEventListener('submit', () => {
    message.textContent = text('Opening the confirmation page…','Membuka halaman konfirmasi…');
  });

  const menu = one('.mobile-nav');
  document.addEventListener('click', event => {
    if (!event.target.closest('.mobile-nav summary')) menu.open = false;
  });
  menu.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      menu.open = false;
      menu.querySelector('summary').focus();
    }
  });
  const tabs = all('[role=tab]');
  const panels = all('.feature');
  const counter = one('.visuals video');
  const cards = all('.visuals figure');
  const choices = all('.visuals button');
  function stopCounter() {
    counter.pause();
    counter.hidden = true;
  }
  function selectCard(n) {
    stopCounter();
    cards.forEach((card,i) => {
      card.hidden = i !== n;
      choices[i].setAttribute('aria-pressed', i === n);
    });
    if (n === 2 && !motion.matches) {
      counter.currentTime = 0;
      counter.play().catch(stopCounter);
    }
  }
  counter.addEventListener('playing', () => { counter.hidden = false });
  choices.forEach((button,i) => button.addEventListener('click', () => selectCard(i)));
  selectCard(0);
  function selectTab(n) {
    stopCounter();
    tabs.forEach((tab,i) => {
      tab.tabIndex = i === n ? 0 : -1;
      tab.setAttribute('aria-selected', i === n);
      panels[i].hidden = i !== n;
    });
  }
  tabs.forEach((tab,i) => {
    panels[i].setAttribute('role','tabpanel');
    panels[i].setAttribute('aria-labelledby',tab.id);
    panels[i].querySelector('.copy').tabIndex = 0;
    tab.addEventListener('click', () => selectTab(i));
    tab.addEventListener('keydown', event => {
      const n = {ArrowLeft:(i+3)%4, ArrowRight:(i+1)%4, Home:0, End:3}[event.key];
      if (n === undefined) return;
      event.preventDefault();
      selectTab(n);
      tabs[n].focus();
    });
  });
  selectTab(0);
  one('#how').classList.add('enhanced');
  const words = all('.words button');
  words.forEach(button => {button.disabled = false});
  words.forEach(button => button.addEventListener('click', () => {
    const restored = button.getAttribute('aria-pressed') === 'false';
    button.setAttribute('aria-pressed', restored);
    const count = words.filter(word => word.getAttribute('aria-pressed') === 'true').length;
    one('.transcript .result').textContent = count ? text(`Words restored: ${count}`, `${count} kata dikembalikan`) : text('Retake kept · 19.6 s removed from the take','Retake dipakai · 19,6 dtk dipotong dari rekaman');
  }));
  const review = all('.approval .choices button');
  const stills = all('.stills button');
  const decision = one('.approval .result');
  stills.forEach(still => {
    still.disabled = false;
    still.addEventListener('click', () => {
      stills.forEach(item => item.setAttribute('aria-pressed',item === still));
      review.forEach(item => item.setAttribute('aria-pressed','false'));
      decision.classList.remove('approved');
      decision.textContent = text('Reviewing ','Review frame ') + still.textContent;
    });
  });
  review.forEach((button,i) => button.addEventListener('click', () => {
    review.forEach(item => item.setAttribute('aria-pressed',item === button));
    decision.classList.toggle('approved',i === 1);
    const at = one('.stills [aria-pressed=true]').textContent;
    decision.textContent = i ? text('Approved · Ready to render','Approved · Siap render') : text(`Revise ${at} · Render on hold`,`Revisi ${at} · Render ditunda`);
  }));
  all('#how .js-only').forEach(node => node.classList.remove('js-only'));

  const hero = one('.hero');
  const stage = one('.stage');
  const split = one('.split');
  const rail = one('.track input');
  const clock = one('.clock');
  const moment = one('.moment');
  const play = one('.play');
  const raw = one('.raw .shot');
  const edited = one('.edited .shot');
  const videos = all('.print video');
  const asset = new URL('.', raw.src);
  const mistake = one('.mistake');
  const hint = one('#hint');
  const transport = one('.transport');
  const rawSide = one('.raw');
  const editSide = one('.edited');
  const status = one('#play-status');

  // Frame names and original timecodes. The rail visits cuts in editorial order.
  const frames = [
    ['take',7.6,text('False start','Salah ucap'),raw.alt],
    ['pause',11.05,text('Two-second pause','Pause dua detik')],
    ['restart',13,'Retake'], ['clean',5.9,text('Clean cut','Hasil cut')],
    ['still-3',14.9,'Diagram',edited.alt],
    ['word',8.14,'Caption: github'], ['still-2',8.6,'Caption: reddit'],
    ['still-1',3,text('Webpage','Halaman asli')], ['still-4',23.3,'Card: Telegram'],
    ['counting',29.94,'Counter: 411'], ['still-5',30.33,'Approved · 460']
  ];
  function stamp(time) {
    return '00:' + time.toFixed(1).padStart(4,'0');
  }
  function shot(img, index) {
    const [name, ,label,description] = frames[index];
    const src = new URL(name + '.jpg',asset).href;
    if (img.src !== src) { img.src = src; img.alt = description || label }
  }
  function frame(index) {
    const [,time,label] = frames[index];
    rail.value = index;
    rail.setAttribute('aria-valuetext', label + ', ' + stamp(time));
    clock.textContent = stamp(time);
    moment.textContent = label;
    hero.style.setProperty('--pos', (index + .5) / frames.length * 100 + '%');
    shot(raw,index < 3 ? index : 0);
    shot(edited,Math.max(3,index));
    mistake.hidden = index === 2;
    mistake.firstElementChild.textContent = index === 1 ? text('Pause · 2 s','Pause · 2 dtk') : 'Dia ini narik dari lap…';
  }

  // Shared contour keeps the two layers registered. Generate once, then only
  // update the split position when the visitor moves the native range.
  let seed = 33;
  const noise = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const points = Array.from({length:361}, (_, i) => {
    const y = i/360;
    const x = Math.round(11*Math.sin(15*y) + 5*Math.sin(53*y) + 3*Math.cos(108*y) + noise()*5 - 2);
    return {x, y:(y*100).toFixed(2)+'%', w:4+Math.round(noise()*6+Math.sin(80*y)*2)};
  });
  const contour = points.map(({x,y}) => `calc(var(--tear) + ${x}px) ${y}`).join(',');
  rawSide.style.clipPath = `polygon(0 0,${contour},0 100%)`;
  editSide.style.clipPath = `polygon(100% 0,${contour},100% 100%)`;
  const lip = points.map(({x,y,w}) => `${32+x-w}px ${y}`).concat(points.reverse().map(({x,y}) => `${34+x}px ${y}`));
  stage.style.setProperty('--lip',`polygon(${lip.join(',')})`);
  function position(value) {
    split.value = value;
    // Leave the grip reachable even when a single frame is selected.
    const x = 6 + .88 * value;
    hero.style.setProperty('--tear', x + '%');
    const centered = Math.max(-1, Math.min(1, (value-50)/36));
    hero.style.setProperty('--raw-pan',Math.max(0,centered));
    hero.style.setProperty('--edit-pan',Math.max(0,-centered));
    const onlyRaw = value >= 94, onlyEdit = value <= 6;
    rawSide.setAttribute('aria-hidden',onlyEdit);
    editSide.setAttribute('aria-hidden',onlyRaw);
    const label = onlyRaw ? text('Raw take','Rekaman asli') : onlyEdit ? 'Approved' : text(`${value}% raw, ${100-value}% edited`,`${value}% rekaman, ${100-value}% hasil edit`);
    split.setAttribute('aria-valuetext',label + ' · ' + frames[rail.value][2]);
    hint.hidden = value !== 50;
  }
  function show(index,value) {
    frame(index);
    position(value);
  }
  show(4,50);

  let playing = false;
  let playRequest = 0;
  function setPlaying(state) {
    playing = state;
    play.setAttribute('aria-label',state ? text('Pause excerpts','Jeda cuplikan') : text('Play excerpts','Putar cuplikan'));
    one('.play path').setAttribute('d',state ? 'M4 2h4v16H4zM12 2h4v16h-4z' : 'M4 2 18 10 4 18Z');
  }
  function pause() {
    playRequest++;
    setPlaying(false);
    videos.forEach(video => video.pause());
  }
  function stop() {
    pause();
    transport.classList.remove('playback');
    videos.forEach(video => {video.hidden = true});
    status.textContent = '';
    rail.max = 10;
    rail.step = 1;
    rail.setAttribute('aria-label',text('Edit highlights','Cuplikan hasil edit'));
  }
  split.addEventListener('input', () => {
    stop();
    const x = +split.value;
    const index = [85,75,66,58,46,39,32,25,18,11,0].findIndex(start => x >= start);
    show(index,x);
  });
  const rawVideo = videos[0], editVideo = videos[1];
  function syncTime() {
    if (editVideo.hidden) return;
    const t = editVideo.currentTime;
    clock.textContent = stamp(t);
    rail.value = t;
    rail.setAttribute('aria-valuetext',stamp(t));
    hero.style.setProperty('--pos', t / rail.max * 100 + '%');
  }
  rail.addEventListener('input', () => {
    const n = +rail.value;
    if (!editVideo.hidden) {
      editVideo.currentTime = n;
      rawVideo.currentTime = n;
      syncTime();
    } else {
      const x = +split.value;
      // Keep the split unless it would conceal the chosen frame.
      show(n, n < 3 ? Math.max(x,50) : Math.min(x,50));
    }
  });
  function playbackError() {
    stop();
    show(4,50);
    hint.hidden = true;
    status.textContent = text('Video unavailable. Use the slider to inspect stills.','Video tidak tersedia. Geser untuk melihat frame.');
  }
  play.addEventListener('click', async () => {
    if (playing) { pause(); return }
    const request = ++playRequest;
    if (editVideo.hidden || editVideo.ended) {
      // The reel is a montage. Start on the selected card when it occurs there.
      const selected = +rail.value;
      const start = [0,3.45,5.4,0,0,6.84,7.3,5.4,9.4,11.04,11.43][selected];
      position(50);
      moment.textContent = text('Preview','Cuplikan');
      hint.hidden = true;
      mistake.hidden = true;
      rail.max = 12.7;
      rail.step = .1;
      rail.setAttribute('aria-label',text('Preview time','Waktu cuplikan'));
      editVideo.currentTime = start;
      rawVideo.currentTime = start;
    }
    status.textContent = '';
    setPlaying(true);
    try {
      await Promise.all(videos.filter(v => !v.ended).map(v => v.play()));
      if (request !== playRequest) return;
      transport.classList.add('playback');
      videos.forEach(video => {video.hidden = false});
      syncTime();
    } catch (error) {
      if (request === playRequest) playbackError();
    }
  });
  editVideo.addEventListener('timeupdate',syncTime);
  function alignExcerpts() {
    if (!playing || editVideo.hidden || rawVideo.seeking) return;
    const target = Math.min(editVideo.currentTime,rawVideo.duration);
    if (Math.abs(rawVideo.currentTime-target) > .25) rawVideo.currentTime = target;
  }
  videos.forEach(video => video.addEventListener('timeupdate',alignExcerpts));
  editVideo.addEventListener('seeked', () => {
    if (playing && !editVideo.hidden && rawVideo.paused && editVideo.currentTime < rawVideo.duration) {
      rawVideo.play().catch(() => {if (playing) playbackError()});
    }
  });
  videos.forEach(video => video.addEventListener('error', () => {if (playing) playbackError()}));
  editVideo.addEventListener('ended', () => {if (!editVideo.hidden) {stop(); show(10,0)}});
  motion.addEventListener('change', () => { if (motion.matches) {pause();stopCounter()} });
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause() });
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => { if (!entry.isIntersecting) pause() }).observe(hero);
  }
  all('.hero .js-only').forEach(node => node.classList.remove('js-only'));
})();
