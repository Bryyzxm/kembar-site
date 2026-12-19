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
  const timeline = one('.visuals video');
  const cards = all('.visuals figure');
  const choices = all('.visuals button');
  function stopTimeline() {
    timeline.pause();
    timeline.hidden = true;
  }
  function selectCard(n) {
    stopTimeline();
    cards.forEach((card,i) => {
      card.hidden = i !== n;
      choices[i].setAttribute('aria-pressed', i === n);
    });
    if (n === 2 && !motion.matches) {
      timeline.currentTime = 0;
      timeline.play().catch(stopTimeline);
    }
  }
  timeline.addEventListener('playing', () => { timeline.hidden = false });
  choices.forEach((button,i) => button.addEventListener('click', () => selectCard(i)));
  selectCard(0);
  function selectTab(n) {
    stopTimeline();
    tabs.forEach((tab,i) => {
      tab.tabIndex = i === n ? 0 : -1;
      tab.setAttribute('aria-selected', i === n);
      panels[i].hidden = i !== n;
    });
    tabs[n].parentElement.style.setProperty('--tab', n);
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
  const result = one('.transcript .result');
  const originalResult = result.textContent;
  words.forEach(button => {button.disabled = false});
  words.forEach(button => button.addEventListener('click', () => {
    const restored = button.getAttribute('aria-pressed') === 'false';
    button.setAttribute('aria-pressed', restored);
    const count = words.filter(word => word.getAttribute('aria-pressed') === 'true').length;
    result.textContent = count ? text(`Words restored: ${count}`, `${count} kata dikembalikan`) : originalResult;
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

  // Native ranges can seek on touch-down, even when the browser subsequently
  // takes over vertical scrolling. Commit only a tap or a horizontal drag.
  function onScrub(input, update) {
    let touch;
    function commit() {
      const pending = touch?.pending;
      touch = null;
      if (pending === undefined) return;
      input.value = pending;
      update();
    }
    input.addEventListener('pointerdown', event => {
      if (event.pointerType === 'touch' && event.isPrimary) {
        touch = {x:event.clientX, y:event.clientY, value:input.value};
      }
    });
    input.addEventListener('pointermove', event => {
      if (!touch || !event.isPrimary) return;
      const dx = Math.abs(event.clientX - touch.x);
      if (dx > 6 && dx > Math.abs(event.clientY - touch.y)) commit();
    });
    input.addEventListener('pointerup', event => { if (event.isPrimary) commit() });
    input.addEventListener('pointercancel', () => { touch = null });
    input.addEventListener('input', () => {
      if (!touch) return update();
      touch.pending = input.value;
      input.value = touch.value;
    });
  }

  // Frame names and original timecodes. The rail visits cuts in editorial order.
  const frames = [
    ['kembar-raw-1',25.5,text('False start','Salah ucap'),raw.alt],
    ['kembar-raw-2',26.5,'Pause'], ['kembar-raw-3',27.5,'Retake'],
    ['kembar-edit-1',2,'Caption'], ['kembar-edit-2',6,'Diagram'],
    ['kembar-edit-3',12,text('Clean cut','Hasil cut')],
    ['kembar-edit-4',16,'Timeline',edited.alt],
    ['kembar-edit-5',22,'Audio'], ['kembar-edit-6',26,'Subtitle'],
    ['kembar-edit-7',28,text('Chart','Grafik')], ['kembar-edit-8',32,'Kembar']
  ];
  function stamp(time) {
    const tenths = Math.round(time * 10);
    return String(Math.floor(tenths / 600)).padStart(2,'0') + ':' + ((tenths % 600) / 10).toFixed(1).padStart(4,'0');
  }
  // Inspect the strip without seeking. Playback strips have 25 evenly spaced samples.
  const preview = one('.preview');
  const film = one('.film');
  const samples = 25;
  // CSS shows a subset of these cells on narrow rails, keeping both endpoints.
  for (let i = 0; i < samples; i++) {
    const cell = document.createElement('i');
    cell.style.backgroundPositionX = i / (samples - 1) * 100 + '%';
    film.append(cell);
  }
  let followTime = false;
  let previewHover = false;
  let previewTimer;
  function cancelPreviewTimer() {
    clearTimeout(previewTimer);
    previewTimer = undefined;
  }
  function schedulePreviewHide() {
    cancelPreviewTimer();
    previewTimer = setTimeout(() => {
      if (!previewHover && !followTime) hidePreview();
    }, 240);
  }
  function peek(fraction, follow = false) {
    cancelPreviewTimer();
    followTime = follow;
    const playback = transport.classList.contains('playback');
    const count = playback ? samples : frames.length;
    const index = Math.min(count - 1, Math.floor(fraction * count));
    const time = playback ? fraction * rail.max : frames[index][1];
    preview.style.setProperty('--cell', (playback ? fraction : (index + .5) / count) * 100 + '%');
    preview.style.setProperty('--peek', index / (count - 1) * 100 + '%');
    const caption = playback ? stamp(time) : frames[index][2] + ' · ' + stamp(time);
    if (preview.textContent !== caption) preview.textContent = caption;
    preview.hidden = false;
  }
  function peekPosition() { peek(rail.value / rail.max, rail.matches(':focus-visible') && !rail.matches(':active')) }
  function hidePreview() { cancelPreviewTimer(); preview.hidden = true; followTime = false; previewHover = false }
  rail.addEventListener('pointerdown', event => { if (event.pointerType !== 'touch') peekPosition() });
  rail.addEventListener('pointermove', event => {
    if (event.buttons || event.pointerType === 'touch') return;
    const box = rail.getBoundingClientRect();
    peek(Math.max(0, Math.min(1, (event.clientX - box.left) / box.width)));
  });
  rail.addEventListener('focus', () => { if (rail.matches(':focus-visible')) peekPosition() });
  document.addEventListener('keydown', event => { if (event.key === 'Escape') hidePreview() });
  preview.addEventListener('pointerenter', () => { previewHover = true });
  preview.addEventListener('pointerenter', cancelPreviewTimer);
  preview.addEventListener('pointerleave', () => {
    previewHover = false;
    if (!followTime) schedulePreviewHide();
  });
  rail.parentElement.addEventListener('pointerleave', event => {
    if (!event.buttons && !followTime && !previewHover) schedulePreviewHide();
  });
  ['blur', 'pointercancel'].forEach(type => rail.addEventListener(type, hidePreview));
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
    transport.style.setProperty('--pos', (index + .5) / frames.length * 100 + '%');
    shot(raw,index < 3 ? index : 0);
    shot(edited,Math.max(3,index));
    mistake.hidden = index === 2;
    mistake.firstElementChild.textContent = index === 1 ? text('Pause · 1 s','Pause · 1 dtk') : 'Geser-geser tadi…';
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
  const compact = matchMedia('(max-width: 680px)');
  const views = all('.views button');
  function position(value) {
    split.value = value;
    // Leave the grip reachable even when a single frame is selected.
    const x = 6 + .88 * value;
    hero.style.setProperty('--tear', x + '%');
    const centered = Math.max(-1, Math.min(1, (value-50)/36));
    hero.style.setProperty('--raw-pan',Math.max(0,centered));
    hero.style.setProperty('--edit-pan',Math.max(0,-centered));
    const onlyRaw = value >= 94, onlyEdit = value <= 6;
    const selected = onlyRaw ? 100 : onlyEdit ? 0 : 50;
    for (const button of views) button.setAttribute('aria-pressed', +button.dataset.split === selected);
    rawSide.setAttribute('aria-hidden',onlyEdit);
    editSide.setAttribute('aria-hidden',onlyRaw);
    const label = onlyRaw ? text('Raw take','Rekaman asli') : onlyEdit ? text('Kembar edit','Edit Kembar') : text(`${value}% raw, ${100-value}% edited`,`${value}% rekaman, ${100-value}% hasil edit`);
    const playback = transport.classList.contains('playback');
    split.setAttribute('aria-valuetext', playback ? label : label + ' · ' + frames[rail.value][2]);
    hint.hidden = value !== 50 || playback;
  }
  function show(index,value) {
    frame(index);
    position(value);
  }
  const initial = +rail.defaultValue;
  function restoreView() { show(initial,compact.matches ? 0 : 50) }
  restoreView();

  let playing = false;
  let playRequest = 0;
  let playhead;
  function setPlaying(state) {
    playing = state;
    if (!state) cancelAnimationFrame(playhead);
    play.setAttribute('aria-label',state ? text('Pause video','Jeda video') : text('Play video','Putar video'));
    one('.play path').setAttribute('d',state ? 'M4 2h4v16H4zM12 2h4v16h-4z' : 'M4 2 18 10 4 18Z');
  }
  function pause() {
    const loading = playing && master.hidden;
    playRequest++;
    setPlaying(false);
    videos.forEach(video => video.pause());
    if (loading) show(+rail.value,+split.value);
    else syncTime();
  }
  function stop() {
    hidePreview();
    pause();
    transport.classList.remove('playback','raw-only');
    rail.removeAttribute('aria-describedby');
    split.removeAttribute('aria-describedby');
    videos.forEach(video => {video.hidden = true});
    status.textContent = '';
    rail.max = frames.length - 1;
    rail.step = 1;
    rail.setAttribute('aria-label',text('Edit highlights','Cuplikan hasil edit'));
  }
  one('.reset').addEventListener('click', () => {
    stop();
    restoreView();
  });
  for (const button of views) button.addEventListener('click', () => {
    const value = +button.dataset.split;
    if (button.getAttribute('aria-pressed') === 'true' && value !== 50) return;
    if (!master.hidden && active.length === 2) {
      position(value);
      return;
    }
    stop();
    show(value === 100 ? 0 : initial,value);
  });
  compact.addEventListener('change', () => {
    if (!playing && master.hidden && +rail.value === initial) restoreView();
  });
  onScrub(split, () => {
    hidePreview();
    const x = +split.value;
    // A wipe between two running (or paused) tracks must not change their time.
    if (!master.hidden && active.length === 2) {
      position(x);
      return;
    }
    if (playing || !master.hidden) stop();
    status.textContent = '';
    const index = [91,84,77,70,63,56,46,36,26,16,0].findIndex(start => x >= start);
    show(index,x);
  });
  const rawVideo = videos[0], editVideo = videos[1];
  let active = videos;
  let master = editVideo;
  // Some CDN responses return the whole file even for a byte range. A local
  // object URL keeps both tracks seekable in that case. Load only on Play.
  const sources = new Map();
  function prepare(video) {
    if (!sources.has(video)) {
      const load = fetch(video.src).then(response => {
        if (!response.ok) throw new Error('Video unavailable');
        return response.blob();
      }).then(blob => {
        video.src = URL.createObjectURL(blob);
      }).catch(error => {
        sources.delete(video);
        throw error;
      });
      sources.set(video,load);
    }
    return sources.get(video);
  }
  function drawPlayhead() {
    transport.style.setProperty('--pos', master.currentTime / rail.max * 100 + '%');
    if (playing && !motion.matches) playhead = requestAnimationFrame(drawPlayhead);
  }
  function syncTime() {
    if (master.hidden) return;
    const t = master.currentTime;
    clock.textContent = stamp(t);
    rail.value = t;
    rail.setAttribute('aria-valuetext',stamp(t));
    if (followTime) peekPosition();
    if (!playing || motion.matches) drawPlayhead();
  }
  onScrub(rail, () => {
    const n = +rail.value;
    if (!master.hidden) {
      active.forEach(video => {video.currentTime = n});
      syncTime();
    } else {
      if (playing) pause();
      const x = +split.value;
      // Keep the split unless it would conceal the chosen frame.
      const single = compact.matches && (x <= 6 || x >= 94);
      show(n, single ? (n < 3 ? 100 : 0) : n < 3 ? Math.max(x,50) : Math.min(x,50));
    }
    peekPosition();
  });
  rail.addEventListener('pointerup', hidePreview);
  function playbackError() {
    stop();
    restoreView();
    hint.hidden = true;
    status.textContent = text('Video unavailable. Use the slider to inspect stills.','Video tidak tersedia. Geser untuk melihat frame.');
  }
  play.addEventListener('click', async () => {
    hidePreview();
    if (playing) { pause(); return }
    const request = ++playRequest;
    if (master.hidden || master.ended) {
      // Both sides play at normal speed. At either extreme play the full selected source.
      const selected = +rail.value;
      const onlyRaw = +split.value >= 94, onlyEdit = +split.value <= 6;
      master = onlyRaw ? rawVideo : editVideo;
      active = onlyRaw || onlyEdit ? [master] : videos;
      const start = selected === initial || onlyRaw || onlyEdit ? 0 : frames[selected][1];
      transport.classList.toggle('raw-only',onlyRaw);
      hint.hidden = true;
      mistake.hidden = true;
      moment.textContent = text('Loading…','Memuat…');
      status.textContent = '';
      setPlaying(true);
      try {
        await Promise.all(active.map(prepare));
      } catch {
        if (request === playRequest) playbackError();
        return;
      }
      if (request !== playRequest) return;
      moment.textContent = onlyRaw ? text('Raw take','Rekaman asli') : text('Edit · 34 s','Edit · 34 dtk');
      active.forEach(video => {video.currentTime = start});
    }
    status.textContent = '';
    setPlaying(true);
    try {
      await Promise.all(active.map(v => v.play()));
      if (request !== playRequest) return;
      hidePreview();
      rail.step = 'any';
      rail.max = master.duration;
      rail.setAttribute('aria-label',text('Video time','Waktu video'));
      if (active.length === 2) {
        rail.setAttribute('aria-describedby','comparison-time');
        split.setAttribute('aria-describedby','comparison-time');
      }
      transport.classList.add('playback');
      active.forEach(video => {video.hidden = false});
      position(+split.value);
      syncTime();
      if (!motion.matches) drawPlayhead();
    } catch (error) {
      if (request === playRequest) playbackError();
    }
  });
  videos.forEach(video => {
    video.addEventListener('timeupdate', () => {
      if (video === master) syncTime();
      if (!playing || master.hidden || active.length !== 2 || rawVideo.seeking) return;
      if (Math.abs(rawVideo.currentTime-editVideo.currentTime) > .25) rawVideo.currentTime = editVideo.currentTime;
    });
    video.addEventListener('error', () => {if (playing && active.includes(video)) playbackError()});
    video.addEventListener('ended', () => {
      if (video !== master || master.hidden) return;
      stop();
      restoreView();
    });
  });
  motion.addEventListener('change', () => {
    if (motion.matches) { pause(); stopTimeline() }
    else if (playing && !master.hidden) drawPlayhead();
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) {pause(); stopTimeline()} });
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => { if (!entry.isIntersecting) pause() }).observe(hero);
    // Start the first tab's stagger when it actually enters view. Content stays
    // readable even if the observer is unavailable or a deep link skips the hero.
    if (!motion.matches) {
      const entrances = new IntersectionObserver(entries => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          entry.target.classList.add('entered');
          entrances.unobserve(entry.target);
        }
      }, {rootMargin:'0px 0px -110px'});
      all('#how, #faq, #waitlist').forEach(section => entrances.observe(section));
    }
  }
  all('.hero .js-only').forEach(node => node.classList.remove('js-only'));
  // Give control to the visitor immediately, even mid-entrance.
  function finishIntro() { hero.classList.remove('opening') }
  if (!motion.matches) {
    hero.classList.add('opening');
    hero.addEventListener('pointerdown', finishIntro, {once:true});
    hero.addEventListener('focusin', finishIntro, {once:true});
    motion.addEventListener('change', finishIntro, {once:true});
    transport.addEventListener('animationend', event => {
      if (event.target === transport && event.animationName === 'dock-in') finishIntro();
    });
  }
})();
