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
  ];
  const still = matchMedia('(prefers-reduced-motion: reduce)');

  // ---------- state ----------
  const defaults = () => ({ on: false, fx: Object.fromEntries(EFFECTS.map(e => [e.id, { on: true, s: e.def }])) });
  let state = defaults();
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    if (saved && saved.fx) {
      state.on = !!saved.on;
      for (const e of EFFECTS) if (saved.fx[e.id]) state.fx[e.id] = { on: !!saved.fx[e.id].on, s: +saved.fx[e.id].s || 0 };
    }
  } catch (e) {}
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {} };
  const level = id => (state.on && state.fx[id].on) ? state.fx[id].s / 100 : 0;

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
  layer.innerHTML = '<div class="fx-flicker" id="fx-flick"><canvas id="fx-lines"></canvas></div><canvas id="fx-blot"></canvas><div class="fx-band b1"></div><div class="fx-band b2"></div><div class="fx-band b3"></div><div class="fx-scan"></div><canvas id="fx-cracks"></canvas><div class="fx-term"></div>';
  document.body.appendChild(layer);
  const $ = s => layer.querySelector(s);
  const bands = [...layer.querySelectorAll('.fx-band')];
  const term = $('.fx-term');

  // tape for the page QR (only visible with "Scavenged parts")
  const qr = document.querySelector('.page-qr');
  if (qr && !qr.parentElement.classList.contains('qr-wrap')) {
    const wrap = document.createElement('span');
    wrap.className = 'qr-wrap';
    qr.replaceWith(wrap);
    wrap.append(qr);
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
    const x0 = W * 0.03, x1 = W * (0.3 + k * 0.42), bottom = H * (0.6 + k * 0.25);
    const top = px => { for (const [ex, ey] of e) if (ex >= px) return ey * (level('blot') ? 0.55 + level('blot') * 0.6 : 1); return H * 0.25; };
    // the dense block of dead columns
    for (let px = x0; px < x1; px += 1 + r() * (6 - k * 4)) {
      const w = r() < 0.75 ? 1 : 2 + r() * 2;
      x.globalAlpha = 0.25 + r() * 0.55 * (0.4 + k * 0.6);
      x.fillStyle = cols[Math.floor(r() * cols.length)];
      x.fillRect(px, top(px), w, bottom - top(px) + (r() - .5) * 40);
    }
    // stray full-height lines across the whole screen
    for (let i = 0; i < 4 + k * 14; i++) {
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
    drawLines(); drawBlot(); drawCracks(); placeBands();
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
  ];
  function termLoop() {
    const k = level('term');
    if (!k) { term.textContent = ''; return; }
    let i = 0;
    const lines = [];
    const next = () => {
      if (!level('term')) { term.textContent = ''; return; }
      const msg = LOG[i++ % LOG.length];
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

  // ---------- apply ----------
  function apply({ burst = false } = {}) {
    clearTimers();
    const on = state.on;
    layer.hidden = !on;
    btn.setAttribute('aria-pressed', String(on));
    const b = document.body;
    b.classList.toggle('fx-ca', !!level('ca'));
    b.style.setProperty('--fx-ca', (0.6 + level('ca') * 3.4).toFixed(2) + 'px');
    b.classList.toggle('fx-scav', !!level('scav'));
    b.style.setProperty('--fx-scav', level('scav').toFixed(2));
    const scan = $('.fx-scan'); scan.style.opacity = level('scan'); scan.style.display = level('scan') ? '' : 'none';
    $('#fx-flick').classList.toggle('fx-flicker', !!level('scan') && !still.matches);
    if (!on) { term.textContent = ''; document.querySelectorAll('.fx-jolt').forEach(e => e.classList.remove('fx-jolt')); return; }
    redraw();
    joltLoop(); corruptLoop(); termLoop();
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
    <footer><button type="button" data-act="reset">Reset defaults</button><button type="button" data-act="none">All effects off</button></footer>`;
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
    save(); syncPanel(); apply();
  });
  panel.addEventListener('click', e => {
    const act = e.target.dataset.act;
    if (act === 'reset') { state = { ...defaults(), on: true }; }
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
