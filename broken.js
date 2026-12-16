// "Broken screen" fun filter: a cracked, defective, hacked display that still works.
// Off by default. Click the cracked-phone button to toggle; hold it to open the effect panel.
(() => {
  const KEY = 'brokenfx';
  const EFFECTS = [
    { id: 'cracks',  label: 'Cracked glass',       def: 70 },
    { id: 'lines',   label: 'Dead pixel lines',    def: 60 },
    { id: 'blot',    label: 'Dead LCD blot',       def: 35 },
    { id: 'bands',   label: 'Colour banding',      def: 40 },
    { id: 'ca',      label: 'RGB split text',      def: 40 },
    { id: 'scan',    label: 'Scanlines + flicker', def: 30 },
    { id: 'jolt',    label: 'Glitch jolts',        def: 35 },
    { id: 'corrupt', label: 'Text corruption',     def: 30 },
    { id: 'term',    label: 'Intruder terminal',   def: 50 },
    { id: 'scav',    label: 'Scavenged parts',     def: 100 },
    { id: 'labels',  label: 'Salvaged part tags',  def: 100 },
    { id: 'tapcrack',label: 'Cracks where you tap', def: 60 },
    { id: 'phantom', label: 'Phantom touches',     def: 40 },
    { id: 'ghost',   label: 'Lagging ghost cursor', def: 50 },
    { id: 'battery', label: 'Dying battery',       def: 50 },
    { id: 'boot',    label: 'Boot screen on start', def: 50 },
    { id: 'sound',   label: 'Buzz + click sounds', def: 40, off: true },
    { id: 'creep',   label: 'Dead pixels spread',  def: 40 },
    { id: 'burnin',  label: 'Screen burn-in',      def: 50 },
    { id: 'pwned',   label: 'Hacker takeover',     def: 30 },
    { id: 'signal',  label: 'Signal loss',         def: 30 },
    { id: 'sos',     label: 'Morse SOS flicker',   def: 40 },
    { id: 'chat',    label: 'Intruder chat',       def: 50 },
    { id: 'source',  label: 'Leaking source code', def: 40 },
    { id: 'qrbreak', label: 'Cracked QR codes',    def: 60 },
    { id: 'oddpart', label: 'Mismatched part',     def: 100 },
    { id: 'bruise',  label: 'Pressure bruise',     def: 60 },
    { id: 'lag',     label: 'Scroll smear',        def: 50 },
    { id: 'replog',  label: 'Repair log note',     def: 100 },
  ];
  const still = matchMedia('(prefers-reduced-motion: reduce)');

  const SOURCE = document.documentElement.outerHTML;

  // ---------- state ----------
  const defaults = () => ({ on: false, fx: Object.fromEntries(EFFECTS.map(e => [e.id, { on: !e.off, s: e.def }])) });
  let state = defaults();
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    if (saved && saved.fx) {
      state.on = !!saved.on;
      for (const e of EFFECTS) if (saved.fx[e.id]) state.fx[e.id] = { on: !!saved.fx[e.id].on, s: +saved.fx[e.id].s || 0 };
      if (Array.isArray(saved.log)) state.log = saved.log.slice(-6).map(String);
    }
  } catch (e) {}
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {} };
  let suspended = false, creep = 0, repaired = false;
  const level = id => (state.on && !suspended && state.fx[id].on) ? state.fx[id].s / 100 : 0;

  // ---------- seeded random so the damage stays put between redraws ----------
  const rng = seed => () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

  // ---------- DOM ----------
  const btn = document.createElement('button');
  btn.className = 'fx-toggle';
  btn.type = 'button';
  btn.setAttribute('aria-label', 'Broken screen filter. Press to toggle, hold for effect settings');
  btn.title = 'Broken screen filter: click to toggle, hold for settings';
  btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="6" y="2" width="12" height="20" rx="2.5"/><path d="M9 6l3 4-2 2 3 4-1 3"/><path d="M12 10l3-1"/></svg><span class="hold-ring"></span>';
  document.body.appendChild(btn);

  const layer = document.createElement('div');
  layer.id = 'fx-layer';
  layer.setAttribute('aria-hidden', 'true');
  layer.hidden = true;
  layer.innerHTML = '<div class="fx-flicker" id="fx-flick"><canvas id="fx-lines"></canvas></div><canvas id="fx-blot"></canvas><div class="fx-band b1"></div><div class="fx-band b2"></div><div class="fx-band b3"></div><div class="fx-scan"></div><canvas id="fx-cracks"></canvas><canvas id="fx-taps"></canvas><canvas id="fx-tape"></canvas><div class="fx-sos"></div><div class="fx-src"><pre></pre></div><div class="fx-note"></div><div class="fx-dim"></div><div class="fx-term"></div><div class="fx-batt"><span class="cell"><i></i></span><b>100%</b></div><svg class="fx-ghost" viewBox="0 0 16 24" aria-hidden="true"><path d="M1 1v19l5-5 4 8 3-1.5-4-8h7z"/></svg>';
  document.body.appendChild(layer);
  const $ = s => layer.querySelector(s);
  const bands = [...layer.querySelectorAll('.fx-band')];
  const term = $('.fx-term');

  // tape for the page QR (only visible with "Scavenged parts")
  document.querySelectorAll('.drawer img').forEach(img => {
    if (img.parentElement.classList.contains('qr-wrap')) return;
    const w = document.createElement('span'); w.className = 'qr-wrap';
    img.replaceWith(w); w.append(img);
  });
  const qr = document.querySelector('.page-qr');
  const qrBox = qr && (qr.closest('picture') || qr);   // keep <picture> intact so the animated source still applies
  if (qrBox && !qrBox.parentElement.classList.contains('qr-wrap')) {
    const wrap = document.createElement('span');
    wrap.className = 'qr-wrap';
    qrBox.replaceWith(wrap);
    wrap.append(qrBox);
    wrap.insertAdjacentHTML('beforeend', '<span class="tape t1"></span><span class="tape t2"></span><span class="tape t3"></span>');
  }

  // ---------- canvas drawing ----------
  let W = 0, H = 0, DPR = 1;
  const ctxFor = id => {
    const c = $(id); c.width = Math.round(W * DPR); c.height = Math.round(H * DPR);
    const x = c.getContext('2d'); x.setTransform(DPR, 0, 0, DPR, 0, 0); x.clearRect(0, 0, W, H); return x;
  };
  // the jagged edge of the dead region, shared by the blot and the lines below it
  const edge = () => {
    const r = rng(7), pts = [];
    for (let i = 0; i <= 24; i++) {
      const t = i / 24;
      pts.push([W * (0.02 + t * 0.72), H * (0.08 + Math.sin(t * Math.PI * 0.9) * 0.12 + t * 0.12) + (r() - 0.5) * 14]);
    }
    return pts;
  };

  function drawCracks() {
    const k = level('cracks'), x = ctxFor('#fx-cracks');
    if (!k) return;
    const r = rng(42), ox = W * 0.3, oy = H * 0.13;
    const arms = Math.round(6 + k * 14);
    const stroke = (pts, w, a) => {
      x.beginPath(); pts.forEach(([px, py], i) => i ? x.lineTo(px, py) : x.moveTo(px, py));
      x.strokeStyle = `rgba(0,0,0,${a * 0.5})`; x.lineWidth = w + 1.2; x.stroke();
      x.beginPath(); pts.forEach(([px, py], i) => i ? x.lineTo(px + .6, py - .6) : x.moveTo(px + .6, py - .6));
      x.strokeStyle = `rgba(255,255,255,${a})`; x.lineWidth = w; x.stroke();
    };
    const walk = (sx, sy, ang, len, depth) => {
      const pts = [[sx, sy]]; let px = sx, py = sy;
      const steps = Math.max(4, Math.round(len / 18));
      for (let i = 0; i < steps; i++) {
        ang += (r() - 0.5) * 0.5;
        px += Math.cos(ang) * len / steps; py += Math.sin(ang) * len / steps;
        pts.push([px, py]);
        if (depth < 2 && r() < 0.12 * k) walk(px, py, ang + (r() < .5 ? -1 : 1) * (0.5 + r()), len * (0.25 + r() * 0.3), depth + 1);
      }
      stroke(pts, depth ? 0.6 : 1, 0.55 + k * 0.35);
    };
    for (let i = 0; i < arms; i++) walk(ox, oy, (i / arms) * Math.PI * 2 + r() * 0.4, Math.max(W, H) * (0.25 + r() * 0.8 * k), 0);
    // concentric fracture rings round the impact
    for (let ring = 1; ring <= 2 + Math.round(k * 2); ring++) {
      const pts = [], rad = ring * (14 + k * 16);
      for (let a = 0; a <= Math.PI * 2 + .01; a += 0.35) pts.push([ox + Math.cos(a) * rad * (0.8 + r() * 0.4), oy + Math.sin(a) * rad * (0.8 + r() * 0.4)]);
      stroke(pts, 0.6, 0.35 + k * 0.3);
    }
    // crushed glass at the impact point
    for (let i = 0; i < 160 * k; i++) {
      const a = r() * Math.PI * 2, d = r() * (18 + 30 * k);
      x.fillStyle = `rgba(255,255,255,${0.2 + r() * 0.5})`;
      x.fillRect(ox + Math.cos(a) * d, oy + Math.sin(a) * d, 1.2, 1.2);
    }
  }

  function drawBlot() {
    const k = level('blot'), x = ctxFor('#fx-blot');
    if (!k) return;
    const r = rng(11), e = edge();
    x.beginPath(); x.moveTo(0, 0);
    e.forEach(([px, py]) => x.lineTo(px, py * (0.55 + k * 0.6)));
    x.lineTo(W * 0.74, 0); x.closePath();
    const g = x.createLinearGradient(0, 0, 0, H * 0.35);
    g.addColorStop(0, 'rgba(4,4,8,.9)'); g.addColorStop(1, 'rgba(10,8,16,.8)');
    x.fillStyle = g; x.fill();
    // smaller ink spots
    for (let i = 0; i < 3 + k * 5; i++) {
      const cx = r() * W, cy = H * (0.2 + r() * 0.7), rad = 4 + r() * 22 * k;
      const rg = x.createRadialGradient(cx, cy, 0, cx, cy, rad);
      rg.addColorStop(0, 'rgba(0,0,0,.9)'); rg.addColorStop(.7, 'rgba(20,0,40,.6)'); rg.addColorStop(1, 'rgba(0,0,0,0)');
      x.fillStyle = rg; x.beginPath(); x.arc(cx, cy, rad, 0, Math.PI * 2); x.fill();
    }
  }

  function drawLines() {
    const k = level('lines'), x = ctxFor('#fx-lines');
    if (!k) return;
    const r = rng(99), e = edge();
    const cols = ['#ff2bd6', '#2bff88', '#3b6bff', '#ffffff', '#00e5ff', '#7a00ff', '#ff3b3b', '#1a1a40'];
    const x0 = W * 0.03, x1 = W * Math.min(0.97, 0.3 + k * 0.42 + creep * 0.3), bottom = H * Math.min(1, 0.6 + k * 0.25 + creep * 0.35);
    const top = px => { for (const [ex, ey] of e) if (ex >= px) return ey * (level('blot') ? 0.55 + level('blot') * 0.6 : 1); return H * 0.25; };
    // the dense block of dead columns
    for (let px = x0; px < x1; px += 1 + r() * (6 - k * 4)) {
      const w = r() < 0.75 ? 1 : 2 + r() * 2;
      x.globalAlpha = 0.25 + r() * 0.55 * (0.4 + k * 0.6);
      x.fillStyle = cols[Math.floor(r() * cols.length)];
      x.fillRect(px, top(px), w, bottom - top(px) + (r() - .5) * 40);
    }
    // stray full-height lines across the whole screen
    for (let i = 0; i < 4 + k * 14 + creep * 30; i++) {
      x.globalAlpha = 0.25 + r() * 0.5;
      x.fillStyle = cols[Math.floor(r() * 7)];
      x.fillRect(r() * W, 0, r() < .8 ? 1 : 2, H);
    }
    // a few horizontal tear lines
    for (let i = 0; i < 2 + k * 4; i++) {
      x.globalAlpha = 0.2 + r() * 0.4;
      x.fillStyle = cols[Math.floor(r() * 7)];
      x.fillRect(r() * W * 0.5, H * (0.1 + r() * 0.8), W * (0.2 + r() * 0.6), 1);
    }
    x.globalAlpha = 1;
  }

  function placeBands() {
    const k = level('bands');
    const spots = [[0.58, 0.05, 0.42, 0.22], [0.8, 0.33, 0.2, 0.5], [0.12, 0.72, 0.3, 0.035]];
    bands.forEach((b, i) => {
      const [l, t, w, h] = spots[i];
      Object.assign(b.style, { left: l * 100 + '%', top: t * 100 + '%', width: w * 100 + '%', height: h * 100 + '%', opacity: k ? 0.25 + k * 0.75 : 0, display: k ? '' : 'none' });
    });
  }

  function redraw() {
    W = innerWidth; H = innerHeight; DPR = Math.min(devicePixelRatio || 1, 2);
    drawLines(); drawBlot(); drawCracks(); placeBands(); drawTaps(); drawTape();
  }

  // ---------- page-level effects ----------
  let timers = [];
  const clearTimers = () => { timers.forEach(clearTimeout); timers = []; };
  const later = (fn, ms) => timers.push(setTimeout(fn, ms));
  const targets = () => [...document.querySelectorAll('h1, .group h2, .card, .page-qr, .desc, footer')];

  function joltLoop() {
    const k = level('jolt');
    if (!k || still.matches) return;
    later(() => {
      const pool = targets(), n = 1 + Math.floor(Math.random() * (1 + k * 2));
      for (let i = 0; i < n; i++) {
        const el = pool[Math.floor(Math.random() * pool.length)];
        const t = Math.random() * 60, b = Math.random() * (90 - t);
        el.style.setProperty('--jx', ((Math.random() - .5) * 26 * k) + 'px');
        el.style.setProperty('--jy', ((Math.random() - .5) * 4) + 'px');
        el.style.setProperty('--js', ((Math.random() - .5) * 8 * k) + 'deg');
        el.style.setProperty('--jh', Math.round(Math.random() * 300) + 'deg');
        el.style.setProperty('--jt', t + '%'); el.style.setProperty('--jb', b + '%');
        el.classList.add('fx-jolt');
        if (i === 0) sfx('buzz');
        setTimeout(() => el.classList.remove('fx-jolt'), 70 + Math.random() * 110);
      }
      joltLoop();
    }, 600 + Math.random() * (5200 - 4400 * k));
  }

  const GLYPHS = '█▓▒░#@$%&*!?<>/\\|01_';
  function corruptLoop() {
    const k = level('corrupt');
    if (!k) return;
    later(() => {
      const pool = [...document.querySelectorAll('h1, .group h2, .toggle, .desc, footer a')];
      const el = pool[Math.floor(Math.random() * pool.length)];
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, { acceptNode: n => n.nodeValue.trim() ? 1 : 2 });
      const nodes = []; while (walker.nextNode()) nodes.push(walker.currentNode);
      const saved = nodes.map(n => n.nodeValue);
      let frames = 0;
      sfx('click');
      const tick = () => {
        nodes.forEach((n, i) => {
          n.nodeValue = [...saved[i]].map(c => c !== ' ' && Math.random() < 0.12 + k * 0.25 ? GLYPHS[Math.floor(Math.random() * GLYPHS.length)] : c).join('');
        });
        if (++frames < 5) setTimeout(tick, 60); else nodes.forEach((n, i) => { n.nodeValue = saved[i]; });
      };
      tick();
      corruptLoop();
    }, 900 + Math.random() * (7000 - 5500 * k));
  }

  const LOG = [
    '> display controller: fault 0x3F, running on backup',
    '> panel row 1184-1920: no signal',
    '> touch layer: 61% responsive (good enough)',
    '> intruder session attached from 127.0.0.1',
    '> rerouting render through spare GPU',
    '> warning: glass integrity 14%',
    '> salvaged module "projects.list" mounted',
    '> checksum mismatch, ignoring',
    '> backlight: flicker compensation enabled',
    '> still serving pages. somehow.',
    "> maintenance hint: type 'fix'",
  ];
  const CHAT = [
    'nice portfolio. shame about the glass.',
    'who builds a drone game on a cracked screen?',
    'i left your projects alone. mostly.',
    'that study app is actually useful. dont tell anyone.',
    'tried to delete the QR code. it fought back.',
    'you know duct tape is not a repair, right?',
    'still here. still watching the SOS.',
    'ok the meditation timer helped. thanks.',
  ];
  function termLoop() {
    const k = level('term');
    if (!k) { term.textContent = ''; return; }
    let i = 0;
    const lines = [];
    const next = () => {
      if (!level('term')) { term.textContent = ''; return; }
      const msg = Math.random() < level('chat') * 0.6 ? '<intruder> ' + CHAT[Math.floor(Math.random() * CHAT.length)] : LOG[i++ % LOG.length];
      lines.push(''); if (lines.length > 1 + Math.round(k * 3)) lines.shift();
      let c = 0;
      const type = () => {
        lines[lines.length - 1] = msg.slice(0, ++c) + (c < msg.length ? '▌' : '');
        term.textContent = lines.join('\n');
        if (c < msg.length) later(type, still.matches ? 0 : 28); else later(next, 1800 + Math.random() * (5000 - 3000 * k));
      };
      type();
    };
    later(next, 400);
  }

  // ---------- sound (opt-in; needs a tap first, as browsers require) ----------
  let actx = null;
  const audio = () => { if (!actx) { try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) {} } if (actx && actx.state === 'suspended') actx.resume(); return actx; };
  function sfx(kind) {
    const k = level('sound'); if (!k || !actx) return;
    const t = actx.currentTime, g = actx.createGain();
    g.connect(actx.destination);
    if (kind === 'buzz') {
      const o = actx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 55 + Math.random() * 40;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.09 * k, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
      o.connect(g); o.start(t); o.stop(t + 0.15);
    } else {
      const len = Math.floor(actx.sampleRate * 0.03), buf = actx.createBuffer(1, len, actx.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
      const n = actx.createBufferSource(); n.buffer = buf;
      g.gain.value = (kind === 'crack' ? 0.5 : 0.18) * k; n.connect(g); n.start(t);
    }
  }

  // ---------- cracks where you tap + phantom touches ----------
  let taps = [];
  function drawTaps() {
    const x = ctxFor('#fx-taps'), k = level('tapcrack');
    if (!k) return;
    taps.forEach(([tx, ty, seed]) => {
      const r = rng(seed), arms = 5 + Math.floor(r() * 5), len = 30 + k * 90;
      for (let i = 0; i < arms; i++) {
        let a = (i / arms) * Math.PI * 2 + r(), px = tx, py = ty;
        x.beginPath(); x.moveTo(px, py);
        const steps = 5, L = len * (0.4 + r() * 0.8);
        for (let j = 0; j < steps; j++) { a += (r() - 0.5) * 0.6; px += Math.cos(a) * L / steps; py += Math.sin(a) * L / steps; x.lineTo(px, py); }
        x.strokeStyle = 'rgba(0,0,0,.45)'; x.lineWidth = 1.8; x.stroke();
        x.strokeStyle = 'rgba(255,255,255,.85)'; x.lineWidth = 0.8; x.stroke();
      }
      x.fillStyle = 'rgba(255,255,255,.5)';
      for (let i = 0; i < 25; i++) { const a = r() * 6.3, d = r() * 7; x.fillRect(tx + Math.cos(a) * d, ty + Math.sin(a) * d, 1, 1); }
    });
  }
  function ripple(cx, cy) {
    const el = document.createElement('span');
    el.className = 'fx-ripple';
    el.style.left = cx + 'px'; el.style.top = cy + 'px';
    layer.appendChild(el);
    setTimeout(() => el.remove(), 700);
  }
  document.addEventListener('pointerdown', e => {
    if (!state.on || panel.contains(e.target) || btn.contains(e.target)) return;
    if (level('sound')) audio();
    if (level('tapcrack')) {
      taps.push([e.clientX, e.clientY, Math.floor(Math.random() * 1e9)]);
      if (taps.length > 40) taps.shift();
      drawTaps(); sfx('crack');
    }
    if (level('phantom')) {
      const k = level('phantom'), a = Math.random() * 6.3, d = 20 + Math.random() * 50 * k;
      ripple(e.clientX + Math.cos(a) * d, e.clientY + Math.sin(a) * d);
    }
  }, true);
  function phantomLoop() {
    const k = level('phantom'); if (!k) return;
    later(() => { ripple(Math.random() * innerWidth, Math.random() * innerHeight); phantomLoop(); }, 2500 + Math.random() * (12000 - 9000 * k));
  }

  // ---------- lagging ghost cursor (mouse only) ----------
  const ghost = () => $('.fx-ghost');
  let gx = -50, gy = -50, mx = -50, my = -50, ghostRaf = 0;
  addEventListener('pointermove', e => { if (e.pointerType === 'mouse') { mx = e.clientX; my = e.clientY; } }, { passive: true });
  function ghostLoop() {
    cancelAnimationFrame(ghostRaf);
    const k = level('ghost'), g = ghost();
    g.style.display = k && matchMedia('(pointer: fine)').matches ? '' : 'none';
    if (g.style.display) return;
    const ease = 0.22 - k * 0.18;
    const step = () => {
      if (!level('ghost')) return;
      gx += (mx - gx) * (still.matches ? 1 : ease); gy += (my - gy) * (still.matches ? 1 : ease);
      g.style.transform = `translate(${gx}px, ${gy}px)`;
      ghostRaf = requestAnimationFrame(step);
    };
    step();
  }

  // ---------- dying battery ----------
  let pct = 100;
  function batteryLoop() {
    const k = level('battery'), box = $('.fx-batt'), dim = $('.fx-dim');
    box.style.display = k ? '' : 'none';
    if (!k) { dim.style.opacity = 0; return; }
    const show = charging => {
      box.querySelector('b').textContent = (charging ? '⚡' : '') + Math.round(pct) + '%';
      box.querySelector('i').style.width = pct + '%';
      box.classList.toggle('low', pct <= 10 && !charging);
      box.classList.toggle('charging', charging);
      dim.style.opacity = charging ? 0 : ((100 - pct) / 100) * (0.2 + k * 0.35);
    };
    const drain = () => {
      pct = Math.max(2, pct - (0.5 + k * 1.5));
      show(false);
      if (pct <= 2) later(charge, 2500); else later(drain, 1000);
    };
    const charge = () => {
      pct = Math.min(100, pct + 9);
      show(true);
      if (pct >= 100) later(drain, 4000); else later(charge, 120);
    };
    show(false); later(drain, 1000);
  }

  // ---------- salvaged part tags ----------
  const TAGS = {
    'Lore Compendium': 'salvaged from: old library terminal',
    '3D Game Prototype': 'pulled from: arcade cab #2',
    'Car Maintenance App': 'from: 2001 Mustang dash',
    'Haptic Pulse Meditation': 'ripped out of: broken pager',
    "Mike's Study App": 'from: school calculator',
    'Iron Sparrow': 'parts: crashed quad',
  };
  let fontLoaded = false;
  function labels() {
    const on = !!level('labels');
    document.body.classList.toggle('fx-labels', on);
    if (!on) return;
    if (!fontLoaded) {
      fontLoaded = true;
      const l = document.createElement('link'); l.rel = 'stylesheet';
      l.href = 'https://fonts.googleapis.com/css2?family=Caveat:wght@600&display=swap';
      document.head.appendChild(l);
    }
    document.querySelectorAll('.card').forEach((card, i) => {
      if (card.querySelector('.fx-tag')) return;
      const name = card.querySelector('.toggle').textContent.trim();
      const group = card.closest('section')?.querySelector('h2')?.id;
      const text = TAGS[name] || (group === 'g-concept' ? 'blueprint only' : 'untested, do not power on');
      const tag = document.createElement('span');
      tag.className = 'fx-tag'; tag.setAttribute('aria-hidden', 'true');
      tag.textContent = text;
      tag.style.setProperty('--r', ((i % 3) - 1) * 3 + 2 + 'deg');
      card.appendChild(tag);
    });
  }

  // ---------- boot screen ----------
  const BOOT = [
    'ARTHERIA BIOS v0.16  (c) salvage yard',
    'CPU ........................ OK',
    'MEMORY 640K ................ OK (probably)',
    'DISPLAY PANEL .............. FAIL',
    'TOUCH LAYER ................ 61%',
    'GLASS ...................... CRACKED',
    'mounting projects.list ..... OK',
    'continuing anyway_',
  ];
  function boot() {
    const k = level('boot'); if (!k) return;
    const el = document.createElement('div');
    el.className = 'fx-boot'; el.setAttribute('role', 'status');
    document.body.appendChild(el);
    const lines = BOOT.slice(0, 4 + Math.round(k * 4));
    let i = 0, done = false;
    const end = () => { if (done) return; done = true; el.classList.add('out'); setTimeout(() => el.remove(), 400); };
    el.addEventListener('pointerdown', end);
    addEventListener('keydown', end, { once: true });
    const next = () => {
      if (done) return;
      if (i < lines.length) { el.textContent += lines[i++] + '\n'; sfx('click'); setTimeout(next, still.matches ? 40 : 110 + Math.random() * 120); }
      else setTimeout(end, 500);
    };
    next();
  }

  // ---------- dead pixels spread over time ----------
  function creepLoop() {
    const k = level('creep'); if (!k || !level('lines') || repaired) return;
    later(() => { creep = Math.min(1, creep + 0.01 + k * 0.03); drawLines(); creepLoop(); }, 5000);
  }

  // ---------- duct-tape repair ----------
  function drawTape() {
    const x = ctxFor('#fx-tape');
    if (!repaired || !state.on || suspended) return;
    const strip = (cx, cy, len, ang, seed) => {
      const r = rng(seed);
      x.save(); x.translate(cx, cy); x.rotate(ang);
      const w = 30 + r() * 8;
      x.beginPath(); x.moveTo(-len / 2, -w / 2);
      for (let i = 0; i <= 6; i++) x.lineTo(-len / 2 + (len * i) / 6, -w / 2 + (r() - .5) * 3);
      x.lineTo(len / 2 + (r() - .5) * 6, w / 2);
      for (let i = 6; i >= 0; i--) x.lineTo(-len / 2 + (len * i) / 6, w / 2 + (r() - .5) * 3);
      x.closePath();
      const g = x.createLinearGradient(0, -w / 2, 0, w / 2);
      g.addColorStop(0, 'rgba(170,174,180,.92)'); g.addColorStop(.5, 'rgba(205,208,214,.92)'); g.addColorStop(1, 'rgba(150,154,160,.92)');
      x.fillStyle = g; x.shadowColor = 'rgba(0,0,0,.35)'; x.shadowBlur = 4; x.shadowOffsetY = 2; x.fill();
      x.shadowColor = 'transparent'; x.strokeStyle = 'rgba(255,255,255,.12)'; x.lineWidth = 1;
      for (let i = -w / 2 + 4; i < w / 2; i += 3) { x.beginPath(); x.moveTo(-len / 2, i); x.lineTo(len / 2, i); x.stroke(); }
      x.restore();
    };
    if (level('cracks')) { strip(W * .3, H * .13, 190, -0.6, 1); strip(W * .3, H * .13, 170, 0.75, 2); }
    taps.forEach(([tx, ty, seed]) => strip(tx, ty, 90, (seed % 100) / 30, seed));
  }
  function logRepair(what) {
    state.log = state.log || [];
    const d = new Date(), stamp = (d.getMonth() + 1) + '/' + d.getDate();
    const again = state.log.some(l => l.endsWith(what) || l.endsWith(what + ', again'));
    state.log.push(stamp + ': ' + what + (again ? ', again' : ''));
    state.log = state.log.slice(-6); save(); drawNote();
  }
  function drawNote() {
    const n = $('.fx-note');
    const lines = level('replog') && state.log && state.log.length ? state.log : [];
    n.style.display = lines.length ? '' : 'none';
    n.textContent = lines.length ? 'REPAIR LOG\n' + lines.join('\n') : '';
  }
  function repair() {
    if (!state.on) { state.on = true; save(); syncPanel(); apply(); }
    repaired = true; drawTape(); sfx('crack'); logRepair('taped the glass');
    say('> duct tape applied. damage contained.');
  }
  function say(msg) {
    if (!level('term')) return;
    term.textContent = (term.textContent ? term.textContent.split('\n').slice(-2).join('\n') + '\n' : '') + msg;
  }

  // ---------- burn-in: a ghost of the card you just closed ----------
  const burnObs = new MutationObserver(muts => {
    for (const m of muts) {
      const k = level('burnin');
      if (!k || !m.oldValue || !/\bopen\b/.test(m.oldValue) || m.target.classList.contains('open')) continue;
      const card = m.target, rc = card.getBoundingClientRect();
      if (rc.bottom < 0 || rc.top > innerHeight) continue;
      const el = document.createElement('div');
      el.className = 'fx-burn';
      Object.assign(el.style, { left: rc.left + 'px', top: rc.top + 'px', width: rc.width + 'px', height: rc.height + 'px', opacity: (0.08 + k * 0.17).toFixed(2), transitionDuration: (10 + k * 30) + 's' });
      el.textContent = card.querySelector('.toggle').textContent.trim();
      layer.appendChild(el);
      requestAnimationFrame(() => requestAnimationFrame(() => { el.style.opacity = 0; }));
      setTimeout(() => el.remove(), (10 + k * 30) * 1000 + 200);
      const old = layer.querySelectorAll('.fx-burn'); if (old.length > 3) old[0].remove();
    }
  });
  document.querySelectorAll('.card').forEach(c => burnObs.observe(c, { attributes: true, attributeFilter: ['class'], attributeOldValue: true }));

  // ---------- hacker takeover of the title ----------
  const h1 = document.querySelector('h1');
  const h1HTML = h1 ? h1.innerHTML : '';
  function pwnLoop() {
    const k = level('pwned'); if (!k || !h1) return;
    later(() => {
      const msg = 'PWNED BY ' + '█'.repeat(3 + Math.floor(Math.random() * 4));
      let c = 0;
      h1.setAttribute('aria-hidden', 'true');
      const type = () => {
        h1.textContent = msg.slice(0, ++c);
        if (c < msg.length) setTimeout(type, still.matches ? 0 : 45);
        else setTimeout(() => { h1.innerHTML = h1HTML; h1.removeAttribute('aria-hidden'); sfx('click'); }, 900);
      };
      sfx('buzz'); type(); pwnLoop();
    }, 6000 + Math.random() * (40000 - 30000 * k));
  }

  // ---------- signal loss on a card ----------
  function signalLoop() {
    const k = level('signal'); if (!k) return;
    later(() => {
      const vis = [...document.querySelectorAll('.card .toggle')].filter(t => { const r = t.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight && r.width; });
      if (vis.length) {
        const t = vis[Math.floor(Math.random() * vis.length)], rc = t.getBoundingClientRect();
        const el = document.createElement('div');
        el.className = 'fx-sig ' + (Math.random() < 0.5 ? 'bars' : 'nosig');
        Object.assign(el.style, { left: rc.left + 'px', top: rc.top + 'px', width: rc.width + 'px', height: rc.height + 'px' });
        if (el.classList.contains('nosig')) el.textContent = 'NO SIGNAL';
        layer.appendChild(el); sfx('buzz');
        setTimeout(() => el.remove(), 450 + Math.random() * 700);
      }
      signalLoop();
    }, 3000 + Math.random() * (22000 - 17000 * k));
  }

  // ---------- Morse SOS in the flicker ----------
  function sosLoop() {
    const k = level('sos'), el = $('.fx-sos'); if (!k || still.matches) return;
    later(() => {
      const U = 170, seq = [];   // [on ms, off ms]
      ['...', '---', '...'].forEach((letter, li) => [...letter].forEach((sym, si) => {
        const last = si === letter.length - 1;
        seq.push([sym === '.' ? U : 3 * U, last ? (li < 2 ? 3 * U : 0) : U]);
      }));
      const peak = (0.12 + k * 0.3).toFixed(2);
      let t = 0;
      seq.forEach(([on, off]) => {
        timers.push(setTimeout(() => { el.style.opacity = peak; }, t));
        timers.push(setTimeout(() => { el.style.opacity = 0; }, t + on));
        t += on + off;
      });
      sosLoop();
    }, 12000 + Math.random() * (50000 - 35000 * k));
  }

  // ---------- easter egg: type "fix" ----------
  let keys = '';
  addEventListener('keydown', e => {
    if (!state.on || suspended || e.ctrlKey || e.metaKey || e.altKey || /input|textarea|select/i.test(e.target.tagName)) return;
    keys = (keys + (e.key || '').toLowerCase()).slice(-3);
    if (keys !== 'fix') return;
    keys = '';
    logRepair("typed fix. it didn't last");
    suspended = true; apply();
    const toast = document.createElement('div');
    toast.className = 'fx-toast'; toast.setAttribute('role', 'status');
    toast.textContent = 'REPAIR COMPLETE ✓  all systems nominal';
    document.body.appendChild(toast);
    setTimeout(() => toast.remove(), 2800);
    setTimeout(() => { suspended = false; if (state.on) apply({ burst: true }); }, 60000);
  });

  // ---------- leaking source code ----------
  function sourceLeak() {
    const k = level('source'), box = $('.fx-src');
    box.style.display = k ? '' : 'none';
    if (!k) return;
    const pre = box.querySelector('pre');
    if (!pre.textContent) pre.textContent = SOURCE.replace(/\s+\n/g, '\n').slice(0, 9000) + '\n' + SOURCE.slice(0, 3000);
    box.style.opacity = (0.15 + k * 0.45).toFixed(2);
    box.style.width = Math.round(80 + k * 140) + 'px';
  }

  // ---------- cracked QR codes (finder squares left clean so they still scan) ----------
  function qrCracks() {
    const k = level('qrbreak');
    document.body.classList.toggle('fx-qrbreak', !!k);
    document.body.style.setProperty('--fx-qr', k.toFixed(2));
    if (!k || document.querySelector('.qr-crack')) return;
    document.querySelectorAll('.qr-wrap').forEach((w, i) => {
      const r = rng(500 + i), lines = [];
      const sx = 45 + r() * 20, sy = 45 + r() * 20;
      for (let a = 0; a < 7; a++) {
        let x = sx, y = sy, ang = a * 0.9 + r(); let d = 'M' + x.toFixed(1) + ' ' + y.toFixed(1);
        for (let j = 0; j < 5; j++) {
          ang += (r() - .5) * .7; x += Math.cos(ang) * 6; y += Math.sin(ang) * 6;
          // keep clear of the three finder squares
          if ((x < 30 && y < 30) || (x > 70 && y < 30) || (x < 30 && y > 70)) break;
          d += ' L' + x.toFixed(1) + ' ' + y.toFixed(1);
        }
        lines.push(d);
      }
      const svg = `<svg class="qr-crack" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><g fill="none" stroke-linecap="round">${lines.map(d => `<path d="${d}" stroke="rgba(0,0,0,.35)" stroke-width=".9"/><path d="${d}" stroke="rgba(255,255,255,.95)" stroke-width=".45"/>`).join('')}</g></svg>`;
      w.insertAdjacentHTML('beforeend', svg);
    });
  }

  // ---------- one mismatched part ----------
  function oddPart() {
    const k = level('oddpart');
    document.querySelectorAll('.fx-odd').forEach(c => c.classList.remove('fx-odd'));
    if (!k) return;
    const cards = [...document.querySelectorAll('.card.has-video')];
    const pick = cards[3] || cards[0];
    if (pick) pick.classList.add('fx-odd');
  }

  // ---------- pressure bruise while a finger or mouse is held down ----------
  let bruise = null, bruiseRaf = 0;
  document.addEventListener('pointerdown', e => {
    const k = level('bruise');
    if (!k || panel.contains(e.target) || btn.contains(e.target)) return;
    const el = document.createElement('span');
    el.className = 'fx-bruise';
    el.style.left = e.clientX + 'px'; el.style.top = e.clientY + 'px';
    layer.appendChild(el);
    const t0 = performance.now(), max = 40 + k * 140;
    bruise = el;
    const grow = now => {
      if (bruise !== el) return;
      const t = Math.max(0, (now - t0 - 300) / 1500);     // starts after a short hold
      const size = Math.min(max, t * max);
      el.style.width = el.style.height = size + 'px';
      el.style.opacity = size ? 1 : 0;
      bruiseRaf = requestAnimationFrame(grow);
    };
    bruiseRaf = requestAnimationFrame(grow);
  }, true);
  const releaseBruise = () => {
    if (!bruise) return;
    const el = bruise; bruise = null; cancelAnimationFrame(bruiseRaf);
    el.classList.add('fade'); setTimeout(() => el.remove(), 900);
  };
  ['pointerup', 'pointercancel'].forEach(t => addEventListener(t, releaseBruise, true));
  addEventListener('blur', e => { if (e.target === window) releaseBruise(); });

  // ---------- scroll smear ----------
  const main = document.querySelector('main');
  const blurNode = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  blurNode.setAttribute('width', 0); blurNode.setAttribute('height', 0); blurNode.style.position = 'absolute';
  blurNode.innerHTML = '<defs><filter id="fx-vblur" x="0" y="-5%" width="100%" height="110%"><feGaussianBlur stdDeviation="0 0"/></filter><filter id="fx-pixel" x="0" y="0"><feFlood x="3" y="3" height="1" width="1"/><feComposite width="7" height="7"/><feTile result="a"/><feComposite in="SourceGraphic" in2="a" operator="in"/><feMorphology operator="dilate" radius="3"/></filter></defs>';
  document.body.appendChild(blurNode);
  const gblur = blurNode.querySelector('feGaussianBlur');
  let lastY = scrollY, lastT = performance.now(), smear = 0, smearRaf = 0;
  addEventListener('scroll', () => {
    const k = level('lag');
    if (!k || still.matches) return;
    const now = performance.now(), v = (scrollY - lastY) / Math.max(1, now - lastT);
    lastY = scrollY; lastT = now;
    smear = Math.max(-1, Math.min(1, smear + v * 0.25));
    if (!smearRaf) smearRaf = requestAnimationFrame(settle);
  }, { passive: true });
  function settle() {
    const k = level('lag');
    smear *= 0.86;
    if (!k || Math.abs(smear) < 0.01) { smear = 0; main.style.transform = ''; main.style.filter = ''; smearRaf = 0; return; }
    main.style.transform = `translateY(${(smear * 26 * k).toFixed(1)}px)`;
    gblur.setAttribute('stdDeviation', '0 ' + Math.abs(smear * 7 * k).toFixed(2));
    main.style.filter = 'url(#fx-vblur)';
    smearRaf = requestAnimationFrame(settle);
  }

  // ---------- safe mode: plain fallback rendering, everything still works ----------
  let safeSheet = null, safeBar = null, offSheets = [];
  function safeMode(on) {
    if (on && !safeSheet) {
      closePanel();
      offSheets = [...document.styleSheets].filter(sh => !sh.disabled);
      offSheets.forEach(sh => { sh.disabled = true; });
      safeSheet = document.createElement('style');
      safeSheet.textContent = `
        body { background: #000; color: #c8c8c8; font: 15px/1.55 ui-monospace, Menlo, Consolas, monospace; max-width: 680px; margin: 0 auto; padding: 64px 16px 40px; }
        a { color: #6cf; } h1, h2 { font-size: 1.1em; color: #fff; }
        img { max-width: 160px; height: auto; display: block; margin: 6px 0; }
        video, svg, #fx-layer, .fx-panel, .fx-toggle, .theme-toggle, .tape, .fx-tag, .qr-crack { display: none !important; }
        button { font: inherit; background: none; color: #fff; border: 1px solid #555; padding: 4px 8px; cursor: pointer; text-align: left; }
        ul { padding-left: 18px; } li { margin: 8px 0; }
        .fx-safebar { position: fixed; top: 0; left: 0; right: 0; background: #1a3cff; color: #fff; padding: 10px 16px; display: flex; gap: 12px; align-items: center; justify-content: space-between; z-index: 9; }
        .fx-safebar button { border-color: #fff; }`;
      document.head.appendChild(safeSheet);
      safeBar = document.createElement('div');
      safeBar.className = 'fx-safebar'; safeBar.setAttribute('role', 'status');
      safeBar.innerHTML = '<span>SAFE MODE: display driver failed. Links still work.</span><button type="button">Exit safe mode</button>';
      safeBar.querySelector('button').addEventListener('click', () => safeMode(false));
      document.body.prepend(safeBar);
      safeBar.querySelector('button').focus();
    } else if (!on && safeSheet) {
      offSheets.forEach(sh => { sh.disabled = false; });
      safeSheet.remove(); safeBar.remove(); safeSheet = safeBar = null;
      btn.focus();
    }
  }

  // ---------- apply ----------
  function apply({ burst = false } = {}) {
    clearTimers();
    const on = state.on;
    layer.hidden = !on || suspended;
    btn.setAttribute('aria-pressed', String(on));
    const b = document.body;
    b.classList.toggle('fx-ca', !!level('ca'));
    b.style.setProperty('--fx-ca', (0.6 + level('ca') * 3.4).toFixed(2) + 'px');
    b.classList.toggle('fx-scav', !!level('scav'));
    b.style.setProperty('--fx-scav', level('scav').toFixed(2));
    const scan = $('.fx-scan'); scan.style.opacity = level('scan'); scan.style.display = level('scan') ? '' : 'none';
    $('#fx-flick').classList.toggle('fx-flicker', !!level('scan') && !still.matches);
    labels(); sourceLeak(); qrCracks(); oddPart(); drawNote();
    if (!level('lag')) { main.style.transform = ''; main.style.filter = ''; }
    if (!on || suspended) {
      if (!on) { taps = []; repaired = false; creep = 0; }
      term.textContent = ''; cancelAnimationFrame(ghostRaf); $('.fx-dim').style.opacity = 0;
      document.querySelectorAll('.fx-jolt').forEach(e => e.classList.remove('fx-jolt'));
      return;
    }
    redraw();
    drawTaps();
    joltLoop(); corruptLoop(); termLoop(); phantomLoop(); ghostLoop(); batteryLoop();
    if (burst) { creep = 0; repaired = false; drawTape(); drawLines(); if (level('sound')) audio(); boot(); }
    creepLoop(); pwnLoop(); signalLoop(); sosLoop();
    if (burst && !still.matches) {
      b.classList.remove('fx-shake'); void b.offsetWidth; b.classList.add('fx-shake');
      setTimeout(() => b.classList.remove('fx-shake'), 800);
    }
  }
  let rt; addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => state.on && redraw(), 150); });

  // ---------- panel ----------
  const panel = document.createElement('aside');
  panel.className = 'fx-panel';
  panel.id = 'fx-panel';
  panel.setAttribute('aria-label', 'Broken screen effects');
  panel.setAttribute('aria-hidden', 'true');
  panel.inert = true;
  panel.innerHTML = `
    <header><div><h2>DIAGNOSTICS // display.fx</h2><small>damage you can dial in</small></div><button class="x" type="button" aria-label="Close effects panel">✕</button></header>
    <div class="master"><label class="row"><input type="checkbox" id="fx-master"><span>Filter enabled</span></label></div>
    <ul>${EFFECTS.map(e => `
      <li data-id="${e.id}">
        <label class="row"><input type="checkbox" data-k="on"><span>${e.label}</span><span class="val"></span></label>
        <input type="range" min="0" max="100" step="5" data-k="s" aria-label="${e.label} strength">
      </li>`).join('')}
    </ul>
    <footer><button type="button" data-act="reset">Reset defaults</button><button type="button" data-act="none">All effects off</button><button type="button" data-act="tape">Duct-tape repair</button><button type="button" data-act="safe">Safe mode</button></footer>`;
  document.body.appendChild(panel);
  btn.setAttribute('aria-controls', 'fx-panel');

  function syncPanel() {
    panel.querySelector('#fx-master').checked = state.on;
    panel.querySelectorAll('li[data-id]').forEach(li => {
      const f = state.fx[li.dataset.id];
      li.querySelector('[data-k=on]').checked = f.on;
      li.querySelector('[data-k=s]').value = f.s;
      li.querySelector('.val').textContent = f.s + '%';
      li.classList.toggle('off', !f.on);
    });
  }
  panel.addEventListener('input', e => {
    const li = e.target.closest('li[data-id]');
    if (e.target.id === 'fx-master') { state.on = e.target.checked; save(); apply({ burst: state.on }); return; }
    if (!li) return;
    const f = state.fx[li.dataset.id];
    if (e.target.dataset.k === 'on') f.on = e.target.checked; else { f.s = +e.target.value; f.on = f.s > 0; }
    if (!state.on && f.on) state.on = true;   // touching a setting switches the filter on
    if (li.dataset.id === 'sound' && f.on) audio();
    save(); syncPanel(); apply();
  });
  panel.addEventListener('click', e => {
    const act = e.target.dataset.act;
    if (act === 'tape') { repair(); return; }
    if (act === 'safe') { safeMode(true); return; }
    if (act === 'reset') { state = { ...defaults(), on: true, log: state.log }; }
    else if (act === 'none') { for (const id in state.fx) state.fx[id].on = false; }
    else if (e.target.closest('.x')) { closePanel(); return; }
    else return;
    save(); syncPanel(); apply();
  });
  let lastFocus = null;
  function openPanel() {
    syncPanel();
    lastFocus = document.activeElement;
    panel.inert = false; panel.setAttribute('aria-hidden', 'false'); panel.classList.add('open');
    btn.setAttribute('aria-expanded', 'true');
    panel.querySelector('#fx-master').focus();
  }
  function closePanel() {
    panel.classList.remove('open'); panel.setAttribute('aria-hidden', 'true'); panel.inert = true;
    btn.setAttribute('aria-expanded', 'false');
    (lastFocus || btn).focus();
  }
  addEventListener('keydown', e => { if (e.key === 'Escape' && panel.classList.contains('open')) closePanel(); });
  document.addEventListener('pointerdown', e => {
    if (panel.classList.contains('open') && !panel.contains(e.target) && !btn.contains(e.target)) closePanel();
  });

  // ---------- button: click toggles, hold opens the panel ----------
  let holdTimer = null, held = false;
  const startHold = () => {
    held = false; btn.classList.add('holding');
    holdTimer = setTimeout(() => { held = true; btn.classList.remove('holding'); openPanel(); if (navigator.vibrate) navigator.vibrate(15); }, 500);
  };
  const endHold = () => { clearTimeout(holdTimer); btn.classList.remove('holding'); };
  btn.addEventListener('pointerdown', e => { if (e.button === 0) startHold(); });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach(t => btn.addEventListener(t, endHold));
  btn.addEventListener('contextmenu', e => { e.preventDefault(); endHold(); held = true; openPanel(); });
  // keyboard: holding Enter auto-repeats, which opens the panel
  btn.addEventListener('keydown', e => { if (e.key === 'Enter' && e.repeat && !held) { held = true; e.preventDefault(); openPanel(); } });
  btn.addEventListener('keyup', e => { if (e.key === 'Enter' && held) { e.preventDefault(); held = false; } });
  btn.addEventListener('click', e => {
    if (held) { held = false; e.preventDefault(); return; }
    state.on = !state.on; save(); syncPanel(); apply({ burst: state.on });
  });

  syncPanel();
  apply();
})();
