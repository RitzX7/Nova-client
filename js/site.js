/* Nova Client website.
   Everything here is an extra: the page works without it (the download link, the FAQ and the screenshots
   all work as plain HTML). No cookies, no trackers. It talks to two places only:
   - GitHub, for the newest version, its size and date (falls back to what's written in the page)
   - Nova's Firebase database, for the "online right now" number (hidden unless it's worth showing) */
(() => {
  'use strict';

  const REPO = 'RitzX7/Nova-client';
  const ASSET = 'Nova-Client-Setup.exe';
  const DB = 'https://novaclient-1ebbe-default-rtdb.firebaseio.com';
  const MIN_ONLINE = 10;      // show "N people have Nova open" only from this many
  const MIN_INSTALLS = 100;   // the same for the install count
  const SLOT = 5 * 60 * 1000; // the launcher counts itself in 5-minute slots (main.js)

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const nf = new Intl.NumberFormat('en-US');
  const df = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  const plainClick = e => e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;
  document.documentElement.classList.add('js');

  /* ---------- small helpers ---------- */
  let toastTimer = 0;
  function toast(msg) {
    const t = $('.toast');
    if (!t) return;
    t.hidden = true;
    t.textContent = msg;
    void t.offsetWidth; // restart the little entrance animation
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, 2800);
  }

  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch (e) { /* fall through */ }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.append(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    ta.remove();
    return ok;
  }

  async function getJSON(url, ms, init) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), ms);
    try {
      const r = await fetch(url, Object.assign({ signal: ctl.signal }, init));
      return r.ok ? await r.json() : null;
    } catch (e) {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  const verParts = v => String(v).replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
  function newer(a, b) { // is version a newer than version b?
    const x = verParts(a), y = verParts(b);
    for (let i = 0; i < Math.max(x.length, y.length); i++) {
      if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
    }
    return false;
  }

  /* ---------- which computer is this? ---------- */
  const ua = navigator.userAgent || '';
  const uad = navigator.userAgentData;
  const platform = (uad && uad.platform) || navigator.platform || '';
  const isIOS = /iPhone|iPad|iPod/i.test(ua) || (/Mac/i.test(platform) && navigator.maxTouchPoints > 1);
  const isPhone = isIOS || /Android/i.test(ua) || !!(uad && uad.mobile) || /Mobi/i.test(ua);
  const os = isPhone ? 'phone'
    : /Win/i.test(platform) || /Windows/i.test(ua) ? 'windows'
    : /CrOS/i.test(ua) ? 'chromeos'
    : /Mac/i.test(platform) ? 'mac'
    : /Linux/i.test(platform) || /Linux|X11/i.test(ua) ? 'linux'
    : 'other';
  const OS_NOTE = {
    mac: 'Looks like you’re on a Mac. Nova only runs on Windows for now, so grab it on a Windows PC.',
    linux: 'Looks like you’re on Linux. Nova only runs on Windows for now, sorry.',
    chromeos: 'Nova only runs on Windows for now, so it won’t install on a Chromebook.'
  };
  const pageUrl = () => location.href.split('#')[0];

  $$('[data-dl]').forEach(box => {
    if (os === 'phone') {
      box.classList.add('is-phone');
      $$('.dl-main', box).forEach(el => { el.hidden = true; });
      const phone = $('.dl-phone', box);
      if (phone) {
        phone.hidden = false;
        const share = $('.js-share', phone);
        if (share && typeof navigator.share === 'function') share.hidden = false;
      }
    } else if (OS_NOTE[os]) {
      const note = $('.dl-os', box);
      if (note) { note.textContent = OS_NOTE[os]; note.hidden = false; }
    }
  });

  $$('.js-copy').forEach(b => b.addEventListener('click', async () => {
    const ok = await copyText(pageUrl());
    toast(ok ? 'Link copied. Open it on your PC to download Nova.' : 'Couldn’t copy it. Use your browser’s share button instead.');
  }));
  $$('.js-share').forEach(b => b.addEventListener('click', () => {
    navigator.share({ title: 'Nova Client', text: 'A free Minecraft launcher for Windows', url: pageUrl() }).catch(() => {});
  }));

  // after a click on Download, show what happens next (the SmartScreen box surprises people)
  $$('.js-dl').forEach(a => a.addEventListener('click', e => {
    if (!plainClick(e)) return;
    const next = $('.dl-next', a.closest('[data-dl]') || document.body);
    if (next && next.hidden) setTimeout(() => { next.hidden = false; }, 350);
  }));

  /* ---------- newest version from GitHub ---------- */
  async function latestRelease() {
    const KEY = 'nova-latest-release';
    try {
      const c = JSON.parse(sessionStorage.getItem(KEY) || 'null');
      if (c && Date.now() - c.at < 10 * 60 * 1000) return c.r;
    } catch (e) { /* storage blocked: just ask GitHub */ }
    const j = await getJSON('https://api.github.com/repos/' + REPO + '/releases/latest', 7000, { headers: { Accept: 'application/vnd.github+json' } });
    if (!j || typeof j !== 'object') return null;
    const assets = Array.isArray(j.assets) ? j.assets : [];
    const asset = assets.find(x => x && x.name === ASSET) || assets.find(x => x && /\.exe$/i.test(x.name || ''));
    const r = {
      tag: String(j.tag_name || ''),
      date: String(j.published_at || ''),
      size: asset ? Number(asset.size) || 0 : 0,
      url: asset ? String(asset.browser_download_url || '') : '',
      body: String(j.body || ''),
      page: String(j.html_url || '')
    };
    try { sessionStorage.setItem(KEY, JSON.stringify({ at: Date.now(), r })); } catch (e) { /* fine */ }
    return r;
  }

  function firstLine(md) {
    return md.split(/\r?\n/)
      .map(s => s.trim())
      .filter(s => s && !s.startsWith('#'))
      .map(s => s.replace(/^([-*+>]|\d+\.)\s+/, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/[*_`]/g, '').trim())
      .find(Boolean) || '';
  }

  function applyRelease(r) {
    if (!r || !/^v?\d+(\.\d+){1,3}$/.test(r.tag)) return;
    const ver = r.tag.replace(/^v/i, '');
    const d = new Date(r.date);
    const hasDate = !isNaN(d.getTime());
    $$('.js-ver').forEach(el => { el.textContent = 'v' + ver; });
    if (r.size > 1e6) $$('.js-size').forEach(el => { el.textContent = Math.round(r.size / 1048576) + ' MB'; });
    if (hasDate) $$('.js-date').forEach(el => { el.textContent = df.format(d); el.dateTime = d.toISOString().slice(0, 10); });
    $$('.js-pill').forEach(el => { el.textContent = 'Version ' + ver + ' is out'; });
    // the /latest/download/ link always works; only swap it if the installer was ever renamed
    if (r.url.startsWith('https://github.com/') && !r.url.endsWith('/' + ASSET)) $$('.js-dl').forEach(a => { a.href = r.url; });

    // a release newer than the notes written on this page: list it and point to GitHub for the rest
    const log = $('.js-log');
    if (!log) return;
    const listed = $$('.log-item', log).map(li => li.dataset.v);
    if (listed.includes(ver) || !listed.every(v => newer(ver, v))) return;
    const li = document.createElement('li');
    li.className = 'log-item';
    li.dataset.v = ver;
    const when = document.createElement('div');
    when.className = 'log-when';
    const v = document.createElement('span');
    v.className = 'log-v';
    v.textContent = ver;
    when.append(v);
    if (hasDate) {
      const t = document.createElement('time');
      t.dateTime = d.toISOString().slice(0, 10);
      t.textContent = df.format(d);
      when.append(t);
    }
    const body = document.createElement('div');
    body.className = 'log-body';
    const p = document.createElement('p');
    p.textContent = firstLine(r.body).slice(0, 280) || 'Out now. Nova installs it by itself, so there’s nothing you need to do.';
    body.append(p);
    if (r.page.startsWith('https://github.com/')) {
      const more = document.createElement('p');
      const a = document.createElement('a');
      a.href = r.page;
      a.textContent = 'See this release on GitHub';
      more.append(a);
      body.append(more);
    }
    li.append(when, body);
    log.prepend(li);
  }

  latestRelease().then(applyRelease);

  /* ---------- how many people have Nova open (same maths as the launcher's top bar) ---------- */
  const count = path => getJSON(DB + '/' + path + '.json', 6000, { cache: 'no-store' })
    .then(v => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.floor(Number(v)) : 0));

  async function updateLive() {
    const live = $('.live');
    if (!live) return;
    const now = Date.now();
    const slot = Math.floor(now / SLOT);
    const early = now - slot * SLOT < 90 * 1000; // early in a slot, not every launcher has counted itself yet
    const [cur, prev, installs] = await Promise.all([
      count('online_n/' + slot),
      early ? count('online_n/' + (slot - 1)) : Promise.resolve(0),
      count('stats/installs')
    ]);
    const online = early ? Math.max(cur, prev) : cur;
    const parts = [];
    if (online >= MIN_ONLINE) parts.push(nf.format(online) + ' people have Nova open right now');
    if (installs >= MIN_INSTALLS) parts.push(nf.format(installs) + ' installs so far');
    const text = $('.js-live', live);
    if (!parts.length || !text) { live.hidden = true; return; }
    text.textContent = parts.join(' · ');
    $('.live-dot', live).hidden = online < MIN_ONLINE;
    live.hidden = false;
  }

  updateLive();
  setInterval(() => { if (!document.hidden) updateLive(); }, 2 * 60 * 1000);

  /* ---------- FAQ: links to a question open it ---------- */
  function openFromHash() {
    let id = '';
    try { id = decodeURIComponent(location.hash.slice(1)); } catch (e) { return; }
    const el = id && document.getElementById(id);
    if (!el || el.tagName !== 'DETAILS') return;
    el.open = true;
    el.classList.remove('flash');
    void el.offsetWidth;
    el.classList.add('flash');
  }
  addEventListener('hashchange', openFromHash);
  openFromHash();
  // clicking the same link twice doesn't fire hashchange, so handle the click too
  $$('a[href^="#faq-"]').forEach(a => a.addEventListener('click', () => setTimeout(openFromHash, 0)));

  /* ---------- screenshot viewer ---------- */
  const dlg = $('.lb');
  if (dlg && typeof dlg.showModal === 'function') {
    const img = $('.lb-img', dlg);
    const cap = $('.lb-cap', dlg);
    const counter = $('.lb-count', dlg);
    const items = [];
    const indexOf = new Map();
    let cur = 0;
    let opener = null;

    $$('a.shot').forEach(a => {
      const href = a.getAttribute('href');
      if (!indexOf.has(href)) {
        const thumb = $('img', a);
        indexOf.set(href, items.length);
        items.push({ href, caption: a.dataset.caption || '', alt: thumb ? thumb.alt : '' });
      }
      a.addEventListener('click', e => {
        if (!plainClick(e)) return; // let Ctrl+click open the picture in a new tab
        e.preventDefault();
        opener = a;
        show(indexOf.get(href));
        dlg.showModal();
        document.documentElement.classList.add('lb-open');
      });
    });

    function show(i) {
      cur = (i + items.length) % items.length;
      const it = items[cur];
      img.src = it.href;
      img.alt = it.alt;
      cap.textContent = it.caption;
      counter.textContent = (cur + 1) + ' of ' + items.length;
      [cur + 1, cur - 1].forEach(j => { new Image().src = items[(j + items.length) % items.length].href; });
    }

    dlg.addEventListener('close', () => {
      document.documentElement.classList.remove('lb-open');
      if (opener) opener.focus({ preventScroll: true });
    });
    $('.lb-prev', dlg).addEventListener('click', () => show(cur - 1));
    $('.lb-next', dlg).addEventListener('click', () => show(cur + 1));
    $('.lb-close', dlg).addEventListener('click', () => dlg.close());
    // a click on the dark area around the picture closes it
    dlg.addEventListener('click', e => { if (e.target === dlg || e.target.classList.contains('lb-fig')) dlg.close(); });
    dlg.addEventListener('keydown', e => {
      if (e.key === 'ArrowRight') { e.preventDefault(); show(cur + 1); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); show(cur - 1); }
    });
    // swipe on touch screens
    let sx = null, sy = 0;
    dlg.addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse') { sx = e.clientX; sy = e.clientY; } });
    dlg.addEventListener('pointerup', e => {
      if (sx === null) return;
      const dx = e.clientX - sx, dy = e.clientY - sy;
      sx = null;
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) show(cur + (dx < 0 ? 1 : -1));
    });
  }

  /* ---------- FPS chart tooltip ---------- */
  const fps = $('.fps');
  if (fps) {
    const tip = $('.tip', fps);
    const tipV = $('.tip-v', tip);
    const tipK = $('.tip-k-t', tip);
    const tipKey = $('.tip-key', tip);
    const place = (bar, x) => {
      const box = fps.getBoundingClientRect();
      const b = bar.getBoundingClientRect();
      tipV.textContent = bar.dataset.v;
      tipK.textContent = bar.dataset.k;
      tipKey.style.background = getComputedStyle(bar).backgroundColor;
      tip.hidden = false;
      const half = tip.offsetWidth / 2;
      const left = Math.max(half + 8, Math.min(box.width - half - 8, (x === undefined ? b.right : x) - box.left));
      tip.style.left = left + 'px';
      tip.style.top = (b.top - box.top) + 'px';
    };
    const hide = () => { tip.hidden = true; };
    $$('.bars tr', fps).forEach(tr => {
      const bar = $('.bar', tr);
      const at = e => place(bar, Math.min(e.clientX, bar.getBoundingClientRect().right));
      tr.addEventListener('pointermove', at);
      tr.addEventListener('pointerdown', at);
      tr.addEventListener('pointerleave', hide);
    });
    $$('.bar', fps).forEach(bar => {
      bar.addEventListener('focus', () => place(bar));
      bar.addEventListener('blur', hide);
    });
    addEventListener('scroll', hide, { passive: true });
  }

  /* ---------- zoom before / after ---------- */
  $$('.cmp-box').forEach(box => {
    const range = $('.cmp-range', box);
    const set = v => {
      v = Math.max(0, Math.min(100, v));
      box.style.setProperty('--pos', v + '%');
      if (range) range.value = String(Math.round(v));
    };
    const fromX = x => {
      const r = box.getBoundingClientRect();
      set((x - r.left) / r.width * 100);
    };
    let drag = false, pending = null;
    box.addEventListener('pointerdown', e => {
      if (e.pointerType === 'mouse') {
        if (e.button !== 0) return;
        drag = true;
        box.setPointerCapture(e.pointerId);
        fromX(e.clientX);
      } else {
        pending = { x: e.clientX, y: e.clientY, id: e.pointerId }; // wait: it may be a scroll
      }
    });
    box.addEventListener('pointermove', e => {
      if (pending && !drag) {
        const dx = Math.abs(e.clientX - pending.x), dy = Math.abs(e.clientY - pending.y);
        if (dx > 6 && dx > dy) { drag = true; try { box.setPointerCapture(pending.id); } catch (err) { /* fine */ } }
        else if (dy > 10) pending = null;
      }
      if (drag) fromX(e.clientX);
    });
    const end = () => { drag = false; pending = null; };
    box.addEventListener('pointerup', end);
    box.addEventListener('pointercancel', end);
    if (range) {
      range.addEventListener('input', () => set(Number(range.value)));
      range.addEventListener('keydown', e => {
        const step = { ArrowLeft: -5, ArrowDown: -5, ArrowRight: 5, ArrowUp: 5, PageDown: -20, PageUp: 20 }[e.key];
        if (step) { e.preventDefault(); set(Number(range.value) + step); }
        else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); set(e.key === 'Home' ? 0 : 100); }
      });
    }
    set(50);
  });

  /* ---------- top bar: show where you are ---------- */
  const spots = $$('.nav a')
    .map(a => [a, document.getElementById(a.getAttribute('href').slice(1))])
    .filter(x => x[1]);
  let queued = false;
  function markNav() {
    queued = false;
    const line = innerHeight * 0.35;
    let on = null;
    spots.forEach(([a, sec]) => { if (sec.getBoundingClientRect().top <= line) on = a; });
    const end = innerHeight + scrollY >= document.documentElement.scrollHeight - 4;
    if (end) on = spots.length ? spots[spots.length - 1][0] : null;
    spots.forEach(([a]) => a.classList.toggle('is-on', a === on));
  }
  if (spots.length) {
    addEventListener('scroll', () => { if (!queued) { queued = true; requestAnimationFrame(markNav); } }, { passive: true });
    markNav();
  }
})();
