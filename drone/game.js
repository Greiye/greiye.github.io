/* Sky Drone — fly, drive and sail RC vehicles around Google Photorealistic 3D Tiles. */
const C = window.Cesium;
const $ = (s) => document.querySelector(s);

if (!C) {
  const el = $('#menu-msg');
  el.textContent = 'Could not load CesiumJS. Check your connection and reload.';
  el.classList.add('err');
  throw new Error('Cesium missing');
}

const { VEHICLES, MAPPINGS, DEG, clamp } = await import('./vehicles.js');

const store = {
  get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } },
};

// Optional: paste a key restricted (HTTP referrer) to your site so visitors don't need their own.
const DEFAULT_KEY = '';

const PRESETS = [
  { name: 'Manhattan', lat: 40.7484, lng: -73.9857, heading: 20 },
  { name: 'Eiffel Tower', lat: 48.8584, lng: 2.2945, heading: 135 },
  { name: 'Shibuya, Tokyo', lat: 35.6595, lng: 139.7005, heading: 0 },
  { name: 'Golden Gate', lat: 37.8199, lng: -122.4783, heading: 0 },
  { name: 'Sydney Harbour', lat: -33.8568, lng: 151.2153, heading: 20 },
  { name: 'Venice', lat: 45.4337, lng: 12.3390, heading: 300 },
  { name: 'Grand Canyon', lat: 36.0579, lng: -112.1430, heading: 0 },
  { name: 'Rio de Janeiro', lat: -22.9519, lng: -43.2105, heading: 160 },
  { name: 'Westminster, London', lat: 51.5007, lng: -0.1246, heading: 270 },
  { name: 'Burj Khalifa', lat: 25.1972, lng: 55.2744, heading: 0 },
  { name: 'Colosseum, Rome', lat: 41.8902, lng: 12.4922, heading: 60 },
  { name: 'Hong Kong', lat: 22.2830, lng: 114.1590, heading: 330 },
  { name: 'Machu Picchu', lat: -13.1631, lng: -72.5450, heading: 300 },
];

const RING_R = 9;
const RING_COUNT = 8;

// ---------- state ----------
let viewer = null, scene = null, viewerMode = null, viewerKey = null;
let paused = true, alive = false;
let vehicle = VEHICLES.find((v) => v.id === store.get('drone.vehicle')) || VEHICLES[0];
let camMode = store.get('drone.cam') || 'chase';
let gimbal = vehicle.cam.gimbal * DEG;
const freshState = () => ({
  lon: 0, lat: 0, h: 0, heading: 0, vx: 0, vy: 0, vz: 0, pitch: 0, roll: 0,
  spin: 0, speed: 0, thr: 0, steer: 0, wheel: 0, slope: 0, t: 0, phase: 0, stride: 0,
  drift: 0, combo: 0, comboT: 0, jumpHeld: false,
});
let st = freshState();
const env = { groundH: null, aheadDist: Infinity, aheadDir: null, aheadThresh: 1, grace: 0, waterH: 0, agl: 0 };
let lastSafe = null, currentLoc = null;
let model = null, exclude = [];
let chasePos = null;
let frameNo = 0, lastT = 0;
let ringRun = null;
let switching = false;

// ---------- input ----------
const keys = new Set();
const touch = { l: { x: 0, y: 0 }, r: { x: 0, y: 0 }, boost: false, action: false };
const pad = { lx: 0, ly: 0, rx: 0, ry: 0, lt: 0, rt: 0, a: false, boost: false, connected: false };
let padPrev = [];

function readInput() {
  const k = (c) => (keys.has(c) ? 1 : 0);
  const inp = MAPPINGS[vehicle.map](k, pad, touch);
  for (const key of ['pitch', 'roll', 'yaw', 'throttle', 'steer', 'fwd', 'strafe']) if (key in inp) inp[key] = clamp(inp[key], -1, 1);
  inp.boost = keys.has('ShiftLeft') || keys.has('ShiftRight') || touch.boost || pad.boost;
  return inp;
}

// Gamepad polling runs all the time (menu included) so the whole game is controller-friendly.
const dz = (v) => (Math.abs(v) < 0.12 ? 0 : (v - Math.sign(v) * 0.12) / 0.88);
function pollPad() {
  requestAnimationFrame(pollPad);
  const gp = [...(navigator.getGamepads ? navigator.getGamepads() : [])].find(Boolean);
  pad.connected = !!gp;
  if (!gp) return;
  const ax = gp.axes, B = gp.buttons;
  const val = (i) => (B[i] ? B[i].value : 0);
  const btn = (i) => !!(B[i] && B[i].pressed);
  const edge = (i) => btn(i) && !padPrev[i];
  Object.assign(pad, {
    lx: dz(ax[0] || 0), ly: dz(ax[1] || 0), rx: dz(ax[2] || 0), ry: dz(ax[3] || 0),
    lt: val(6), rt: val(7), a: btn(0), boost: btn(5),
  });
  const inMenu = !$('#menu').hidden;
  if (inMenu) {
    if (edge(9) || edge(0)) { currentLoc && !$('#btn-resume').hidden ? resume() : launch(keyInput.value.trim() ? 'google' : 'demo'); }
    if (edge(14)) cycleVehicle(-1, true);
    if (edge(15)) cycleVehicle(1, true);
    if (edge(4)) cyclePreset(-1);
    if (edge(5)) cyclePreset(1);
    if (edge(1) && currentLoc) resume();
  } else if (!paused) {
    if (edge(0) && !alive) respawn();
    if (edge(1)) respawn();
    if (edge(3)) toggleCam();
    if (edge(2)) startRingRun();
    if (edge(4) || edge(8)) cycleVehicle(1);
    if (edge(14)) cycleVehicle(-1);
    if (edge(15)) cycleVehicle(1);
    if (edge(9)) openMenu();
    if (btn(12)) gimbal = clamp(gimbal + 1 * DEG, -90 * DEG, 30 * DEG);
    if (btn(13)) gimbal = clamp(gimbal - 1 * DEG, -90 * DEG, 30 * DEG);
  }
  padPrev = B.map((b) => b.pressed);
}
requestAnimationFrame(pollPad);
window.addEventListener('gamepadconnected', () => { $('#pad-hint').hidden = false; });

const typing = () => /^(INPUT|TEXTAREA)$/.test(document.activeElement && document.activeElement.tagName);
window.addEventListener('keydown', (e) => {
  if (typing()) return;
  if (e.code === 'Escape') { $('#menu').hidden ? openMenu() : resume(); return; }
  if (!$('#menu').hidden) return;
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  keys.add(e.code);
  if (e.repeat) return;
  if (e.code === 'KeyV') toggleCam();
  if (e.code === 'KeyG') startRingRun();
  if (e.code === 'Enter') respawn();
  const n = /^Digit([1-9])$/.exec(e.code);
  if (n && VEHICLES[n[1] - 1]) switchVehicle(VEHICLES[n[1] - 1]);
  if (e.code === 'Tab') { e.preventDefault(); cycleVehicle(1); }
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => keys.clear());
window.addEventListener('wheel', (e) => {
  if (!$('#menu').hidden) return;
  gimbal = clamp(gimbal - e.deltaY * 0.03 * DEG, -90 * DEG, 30 * DEG);
}, { passive: true });

function setupStick(el, target) {
  const knob = el.querySelector('.knob');
  let id = null;
  const move = (e) => {
    const r = el.getBoundingClientRect();
    const max = r.width / 2 - 20;
    let dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
    const d = Math.hypot(dx, dy);
    if (d > max) { dx *= max / d; dy *= max / d; }
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
    target.x = dx / max; target.y = dy / max;
  };
  el.addEventListener('pointerdown', (e) => { id = e.pointerId; el.setPointerCapture(id); move(e); });
  el.addEventListener('pointermove', (e) => { if (e.pointerId === id) move(e); });
  const end = (e) => { if (e.pointerId !== id) return; id = null; target.x = target.y = 0; knob.style.transform = ''; };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
}
setupStick($('#stick-l'), touch.l);
setupStick($('#stick-r'), touch.r);
if (matchMedia('(pointer: coarse)').matches) document.body.classList.add('touch');
window.addEventListener('touchstart', () => document.body.classList.add('touch'), { once: true, passive: true });

$('#btn-menu').addEventListener('click', openMenu);
$('#btn-cam').addEventListener('click', toggleCam);
$('#btn-rings').addEventListener('click', startRingRun);
$('#btn-vehicle').addEventListener('click', () => cycleVehicle(1));
$('#btn-boost').addEventListener('click', (e) => { touch.boost = !touch.boost; e.currentTarget.classList.toggle('on', touch.boost); });
const act = $('#btn-action');
act.addEventListener('pointerdown', () => { touch.action = true; });
['pointerup', 'pointercancel', 'pointerleave'].forEach((ev) => act.addEventListener(ev, () => { touch.action = false; }));
$('#btn-respawn').addEventListener('click', respawn);

// ---------- viewer ----------
async function initViewer(mode, key) {
  if (viewer) { viewer.destroy(); viewer = null; model = null; }
  const opts = {
    animation: false, timeline: false, baseLayerPicker: false, geocoder: false, homeButton: false,
    sceneModePicker: false, navigationHelpButton: false, fullscreenButton: false, infoBox: false,
    selectionIndicator: false, baseLayer: false,
  };
  if (mode === 'demo') {
    opts.baseLayer = new C.ImageryLayer(new C.OpenStreetMapImageryProvider({ url: 'https://tile.openstreetmap.org/' }));
  }
  viewer = new C.Viewer('cesium', opts);
  scene = viewer.scene;
  scene.screenSpaceCameraController.enableInputs = false;
  scene.camera.frustum.near = 0.1;
  viewer.clock.shouldAnimate = false;
  scene.globe.depthTestAgainstTerrain = true;

  if (mode === 'google') {
    scene.globe.show = false;
    let tileset;
    try {
      tileset = await C.Cesium3DTileset.fromUrl(
        'https://tile.googleapis.com/v1/3dtiles/root.json?key=' + encodeURIComponent(key),
        { showCreditsOnScreen: true, maximumScreenSpaceError: document.body.classList.contains('touch') ? 24 : 16 },
      );
    } catch (err) {
      viewer.destroy(); viewer = null;
      const s = String(err && (err.statusCode || err.message || err));
      throw new Error(/403|40[01]/.test(s)
        ? 'Google rejected the key. Check that Map Tiles API is enabled and the key allows this site.'
        : 'Could not load 3D tiles: ' + s);
    }
    scene.primitives.add(tileset);
  }

  buildModel();
  scene.preUpdate.addEventListener(onPreUpdate);
  scene.postRender.addEventListener(onPostRender);
  viewerMode = mode; viewerKey = key;
}

// ---------- vehicle model ----------
function buildModel() {
  if (model) model.parts.forEach((p) => scene.primitives.remove(p.prim));
  const parts = vehicle.parts().map((p) => ({
    anim: p.anim,
    prim: scene.primitives.add(new C.Primitive({
      geometryInstances: p.inst, asynchronous: false, allowPicking: false,
      appearance: new C.PerInstanceColorAppearance({ translucent: !!p.translucent, closed: !p.translucent }),
    })),
  }));
  model = { parts };
  exclude = ringRun ? ringRun.rings.map((r) => r.entity) : [];
}

const mEnu = new C.Matrix4(), mRot3 = new C.Matrix3(), mTmp3 = new C.Matrix3(), mRot = new C.Matrix4(), mVeh = new C.Matrix4();
function updateModel(pos) {
  C.Transforms.eastNorthUpToFixedFrame(pos, undefined, mEnu);
  C.Matrix3.fromRotationZ(-st.heading, mRot3);
  C.Matrix3.multiply(mRot3, C.Matrix3.fromRotationX(st.pitch, mTmp3), mRot3);
  C.Matrix3.multiply(mRot3, C.Matrix3.fromRotationY(st.roll, mTmp3), mRot3);
  C.Matrix4.fromRotationTranslation(mRot3, C.Cartesian3.ZERO, mRot);
  C.Matrix4.multiply(mEnu, mRot, mVeh);
  const show = camMode === 'chase';
  model.parts.forEach((p, i) => {
    p.prim.show = show;
    if (p.anim) C.Matrix4.multiply(mVeh, p.anim(st, i), p.prim.modelMatrix);
    else C.Matrix4.clone(mVeh, p.prim.modelMatrix);
  });
}

// ---------- simulation ----------
function onPreUpdate() {
  const now = performance.now();
  const dt = Math.min(0.05, (now - (lastT || now)) / 1000);
  lastT = now;
  if (paused || !currentLoc || !model) return;
  if (alive) step(dt);
  const pos = C.Cartesian3.fromRadians(st.lon, st.lat, st.h);
  updateModel(pos);
  updateCamera(pos, dt);
  updateHud();
}

let inputState = { boost: false };
function step(dt) {
  const inp = inputState = readInput();
  if (keys.has('KeyR')) gimbal = clamp(gimbal + 40 * DEG * dt, -90 * DEG, 30 * DEG);
  if (keys.has('KeyF')) gimbal = clamp(gimbal - 40 * DEG * dt, -90 * DEG, 30 * DEG);
  env.grace = Math.max(0, env.grace - dt);
  env.agl = env.groundH === null ? 0 : st.h - env.groundH;
  env.aheadThresh = 1.2 + Math.hypot(st.vx, st.vy, st.vz) * 0.15;
  const err = vehicle.step(vehicle, st, inp, dt, env);
  st.heading = ((st.heading % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  if (err) return crash(err);
  if (ringRun && !ringRun.loading) checkRings();
}

const rayOffsets = { air: [1, 0], ground: [1.5, 0.8], water: [1.0, 0.6] };
function onPostRender() {
  if (paused || !alive || !currentLoc) return;
  frameNo++;
  const pos = C.Cartesian3.fromRadians(st.lon, st.lat, st.h);
  const up = C.Ellipsoid.WGS84.geodeticSurfaceNormal(pos, new C.Cartesian3());
  const [downOff, aheadOff] = rayOffsets[vehicle.cls];
  // Hide our own model while ray-picking so rays don't hit the vehicle itself.
  const shown = model.parts.map((p) => p.prim.show);
  model.parts.forEach((p) => { p.prim.show = false; });
  try {
    if (frameNo % 2 === 0) {
      const origin = C.Cartesian3.add(pos, C.Cartesian3.multiplyByScalar(up, downOff, new C.Cartesian3()), new C.Cartesian3());
      const hit = scene.pickFromRay(new C.Ray(origin, C.Cartesian3.negate(up, new C.Cartesian3())), exclude);
      if (hit && hit.position) env.groundH = C.Cartographic.fromCartesian(hit.position).height;
      else if (viewerMode === 'demo') env.groundH = 0;
    } else {
      const flat = vehicle.cls !== 'air';
      const vz = flat ? 0 : st.vz;
      const sp = Math.hypot(st.vx, st.vy, vz);
      if (sp < 0.3) { env.aheadDist = Infinity; return; }
      const dirEnu = new C.Cartesian3(st.vx / sp, st.vy / sp, vz / sp);
      C.Transforms.eastNorthUpToFixedFrame(pos, undefined, mEnu);
      const dirW = C.Cartesian3.normalize(C.Matrix4.multiplyByPointAsVector(mEnu, dirEnu, new C.Cartesian3()), new C.Cartesian3());
      const origin = C.Cartesian3.add(pos, C.Cartesian3.multiplyByScalar(up, aheadOff, new C.Cartesian3()), new C.Cartesian3());
      const hit = scene.pickFromRay(new C.Ray(origin, dirW), exclude);
      env.aheadDist = hit && hit.position ? C.Cartesian3.distance(origin, hit.position) : Infinity;
      env.aheadDir = dirEnu;
    }
  } catch (err) { /* picking can fail while tiles stream; skip this frame */ } finally {
    model.parts.forEach((p, i) => { p.prim.show = shown[i]; });
  }

  // Remember a safe spot to respawn at.
  if (frameNo % 60 === 0 && env.grace <= 0 && env.groundH !== null && env.aheadDist > 10) {
    const agl = st.h - env.groundH;
    const safe = vehicle.cls === 'air' ? agl > 8 : vehicle.cls === 'water' ? env.groundH < env.waterH + 0.5 : agl < 0.5;
    if (safe) lastSafe = { lon: st.lon, lat: st.lat, h: st.h, heading: st.heading };
  }
}

// ---------- camera ----------
function updateCamera(pos, dt) {
  const cam = scene.camera;
  const vc = vehicle.cam;
  C.Transforms.eastNorthUpToFixedFrame(pos, undefined, mEnu);
  const up = C.Matrix4.multiplyByPointAsVector(mEnu, C.Cartesian3.UNIT_Z, new C.Cartesian3());
  if (camMode === 'fpv') {
    chasePos = null;
    const eye = vc.fpvZ ? C.Cartesian3.add(pos, C.Cartesian3.multiplyByScalar(up, vc.fpvZ, new C.Cartesian3()), new C.Cartesian3()) : pos;
    cam.setView({
      destination: eye,
      orientation: { heading: st.heading, pitch: gimbal + st.pitch * vc.fpvTilt, roll: st.roll * vc.fpvTilt },
    });
    return;
  }
  const pf = st.pitch * (vc.pitchFollow || 0);
  const fl = new C.Cartesian3(Math.sin(st.heading) * Math.cos(pf), Math.cos(st.heading) * Math.cos(pf), Math.sin(pf));
  const fwd = C.Matrix4.multiplyByPointAsVector(mEnu, fl, new C.Cartesian3());
  const desired = C.Cartesian3.add(pos, C.Cartesian3.multiplyByScalar(fwd, -vc.back, new C.Cartesian3()), new C.Cartesian3());
  C.Cartesian3.add(desired, C.Cartesian3.multiplyByScalar(up, vc.up, new C.Cartesian3()), desired);
  if (!chasePos || C.Cartesian3.distance(chasePos, desired) > 80) chasePos = desired;
  else C.Cartesian3.lerp(chasePos, desired, 1 - Math.exp(-7 * dt), chasePos);
  const look = C.Cartesian3.add(pos, C.Cartesian3.multiplyByScalar(fwd, vc.look, new C.Cartesian3()), new C.Cartesian3());
  C.Cartesian3.add(look, C.Cartesian3.multiplyByScalar(up, (vc.lookUp || 0.6) + Math.tan(gimbal) * vc.look, new C.Cartesian3()), look);
  const dir = C.Cartesian3.normalize(C.Cartesian3.subtract(look, chasePos, new C.Cartesian3()), new C.Cartesian3());
  const right = C.Cartesian3.normalize(C.Cartesian3.cross(dir, up, new C.Cartesian3()), new C.Cartesian3());
  const camUp = C.Cartesian3.cross(right, dir, new C.Cartesian3());
  cam.setView({ destination: chasePos, orientation: { direction: dir, up: camUp } });
}

function toggleCam() {
  camMode = camMode === 'fpv' ? 'chase' : 'fpv';
  store.set('drone.cam', camMode);
}

// ---------- HUD ----------
const hudEls = { ringPanel: $('#ring-panel'), ringCount: $('#ring-count'), ringDist: $('#ring-dist'), ringTime: $('#ring-time'), arrow: $('#ring-arrow') };
let readouts = [];
function buildHud() {
  const box = $('#readouts');
  box.innerHTML = '';
  readouts = vehicle.hud(st, env).map(() => {
    const d = document.createElement('div');
    d.className = 'readout';
    d.innerHTML = '<span class="lbl"></span><span class="val"></span><span class="unit"></span>';
    box.appendChild(d);
    return d.children;
  });
  const [l, r] = vehicle.sticks;
  $('#stick-l span').textContent = l;
  $('#stick-r span').textContent = r;
  $('#btn-action').hidden = vehicle.cls === 'air' || vehicle.id === 'boat';
  $('#btn-action').textContent = vehicle.id === 'robot' ? '⤒' : '⏚';
  $('#btn-vehicle').textContent = vehicle.icon;
}

function updateHud() {
  if (frameNo % 3) return;
  vehicle.hud(st, env).forEach(([lbl, val, unit], i) => {
    const r = readouts[i];
    if (!r) return;
    r[0].textContent = lbl; r[1].textContent = val; r[2].textContent = unit;
  });
  const mode = $('#h-mode');
  mode.textContent = `${vehicle.name.toUpperCase()} · ${camMode === 'fpv' ? 'FPV' : 'CHASE'}${inputState.boost ? ' · SPORT' : ''}${env.grace > 0 ? ' · STABILIZING' : ''}`;
  mode.classList.toggle('boost', !!inputState.boost);
  $('#reticle').hidden = camMode !== 'fpv' || vehicle.cls !== 'air';
  if (ringRun && ringRun.rings.length) {
    const ring = ringRun.rings[ringRun.next];
    hudEls.ringPanel.hidden = false;
    if (ring) {
      const dLat = ring.lat - st.lat, dLon = (ring.lon - st.lon) * Math.cos(st.lat);
      const dist = Math.hypot(dLat, dLon) * 6378137;
      const bearing = Math.atan2(dLon, dLat);
      hudEls.arrow.style.transform = `rotate(${(bearing - st.heading) / DEG}deg)`;
      const dh = Math.round(ring.h - st.h);
      hudEls.ringCount.textContent = `RING ${ringRun.next + 1}/${ringRun.rings.length}`;
      hudEls.ringDist.textContent = vehicle.cls === 'air' ? `${Math.round(dist)} m · ${dh >= 0 ? '▲' : '▼'}${Math.abs(dh)} m` : `${Math.round(dist)} m`;
    }
    const t = ringRun.start ? (performance.now() - ringRun.start) / 1000 : 0;
    hudEls.ringTime.textContent = `${t.toFixed(1)} s`;
  } else hudEls.ringPanel.hidden = true;
}

let toastTimer = 0;
function toast(msg, ms = 1800) {
  const el = $('#toast');
  el.textContent = msg; el.hidden = false;
  clearTimeout(toastTimer);
  if (ms) toastTimer = setTimeout(() => { el.hidden = true; }, ms);
}

// ---------- crash / respawn ----------
function crash(msg) {
  alive = false;
  st.vx = st.vy = st.vz = 0;
  $('#crash-msg').textContent = msg;
  $('#crash').hidden = false;
  document.body.classList.add('shake');
  setTimeout(() => document.body.classList.remove('shake'), 500);
  if (navigator.vibrate) navigator.vibrate(200);
  rumble(0.9, 400);
}

function rumble(strength, ms) {
  const gp = [...(navigator.getGamepads ? navigator.getGamepads() : [])].find(Boolean);
  const va = gp && gp.vibrationActuator;
  if (va && va.playEffect) va.playEffect('dual-rumble', { duration: ms, strongMagnitude: strength, weakMagnitude: strength }).catch(() => {});
}

function placeVehicle(p) {
  const keep = { drift: st.drift };
  st = freshState();
  Object.assign(st, keep, p);
  if (vehicle.init) vehicle.init(st);
  env.groundH = null; env.aheadDist = Infinity; env.aheadDir = null;
  chasePos = null;
}

function respawn() {
  if (!lastSafe || switching) return;
  $('#crash').hidden = true;
  placeVehicle({ ...lastSafe, h: lastSafe.h + (vehicle.cls === 'air' ? 3 : 0.5) });
  if (vehicle.cls === 'water') st.h = env.waterH;
  env.grace = 2; alive = true;
}

// ---------- spawning ----------
function offset(lat, lng, bearing, dist) {
  const R = 6378137;
  return { lat: lat + (dist * Math.cos(bearing)) / R / DEG, lng: lng + (dist * Math.sin(bearing)) / (R * Math.cos(lat * DEG)) / DEG };
}

function withTimeout(p, ms) {
  return Promise.race([p, new Promise((res) => setTimeout(() => res(null), ms))]);
}

async function sampleHeights(points) {
  if (viewerMode === 'demo') return points.map(() => 0);
  const carts = points.map((p) => C.Cartographic.fromDegrees(p.lng, p.lat));
  const res = await withTimeout(scene.sampleHeightMostDetailed(carts, exclude).catch(() => null), 15000);
  return points.map((_, i) => (res && res[i] && Number.isFinite(res[i].height) ? res[i].height : null));
}

// Lowest sampled point around a centre: streets for cars, water for boats.
async function findLow(center, radius, n) {
  const pts = [center];
  for (let i = 0; i < n; i++) {
    const ring = 1 + Math.floor((i * 3) / n);
    pts.push(offset(center.lat, center.lng, (i * 2.399) % (2 * Math.PI), (radius * ring) / 3));
  }
  const hs = await sampleHeights(pts);
  let best = null;
  pts.forEach((p, i) => { if (hs[i] !== null && (!best || hs[i] < best.h - 0.3)) best = { ...p, h: hs[i] }; });
  return best;
}

function setDaylight(lng) {
  const d = new Date();
  const utc = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) + (13 - lng / 15) * 3600e3;
  viewer.clock.currentTime = C.JulianDate.fromDate(new Date(utc));
}

// here=true spawns the current vehicle at the current spot (vehicle switching).
async function spawnAt(loc, here = false) {
  paused = true; alive = false; switching = true;
  clearRings();
  currentLoc = loc;
  if (!here) setDaylight(loc.lng);
  const approach = (loc.heading || 0) * DEG;
  let sp = here ? { lat: st.lat / DEG, lng: st.lon / DEG } : offset(loc.lat, loc.lng, approach + Math.PI, vehicle.cls === 'air' ? 220 : 90);
  let heading = here ? st.heading : approach;
  if (!here) {
    scene.camera.setView({
      destination: C.Cartesian3.fromDegrees(sp.lng, sp.lat, 2500),
      orientation: { heading: approach, pitch: -35 * DEG, roll: 0 },
    });
  }
  toast(vehicle.cls === 'water' ? 'Looking for water…' : 'Finding the ground…', 0);
  let h, note = '';
  if (vehicle.cls === 'air') {
    const [g1, g2] = await sampleHeights([sp, loc]);
    const g = Math.max(g1 ?? -Infinity, here ? -Infinity : (g2 ?? -Infinity));
    const base = Number.isFinite(g) ? g : (here ? st.h - 20 : 0);
    if (!Number.isFinite(g)) note = ' — terrain still loading';
    h = here ? Math.max(st.h + 2, base + 3) : base + (vehicle.id === 'plane' ? 90 : 70);
  } else {
    const low = await findLow(sp, vehicle.cls === 'water' ? (here ? 400 : 900) : (here ? 20 : 60), vehicle.cls === 'water' ? 40 : 12);
    if (low) { sp = low; h = low.h + (vehicle.cls === 'water' ? 0 : 0.3); } else { h = here ? st.h : 0; note = ' — terrain still loading'; }
    if (vehicle.cls === 'water') env.waterH = h;
    if (!here) heading = Math.atan2((loc.lng - sp.lng) * Math.cos(sp.lat * DEG), loc.lat - sp.lat);
  }
  placeVehicle({ lon: sp.lng * DEG, lat: sp.lat * DEG, h, heading: (heading + 2 * Math.PI) % (2 * Math.PI) });
  lastSafe = { lon: st.lon, lat: st.lat, h: st.h, heading: st.heading };
  $('#crash').hidden = true;
  env.grace = 3; alive = true; paused = false; switching = false;
  toast(`${vehicle.icon} ${vehicle.name}${here ? '' : ' · ' + loc.name}${note}`, 2200);
}

function switchVehicle(v) {
  if (v === vehicle || switching) return;
  vehicle = v;
  store.set('drone.vehicle', v.id);
  gimbal = v.cam.gimbal * DEG;
  syncVehicleCards();
  if (!viewer) return;
  buildModel();
  buildHud();
  if (currentLoc && $('#menu').hidden) spawnAt(currentLoc, true);
}

function cycleVehicle(d, inMenu) {
  const i = (VEHICLES.indexOf(vehicle) + d + VEHICLES.length) % VEHICLES.length;
  if (inMenu) { selectVehicle(VEHICLES[i]); return; }
  switchVehicle(VEHICLES[i]);
}

// ---------- ring run ----------
function clearRings() {
  if (ringRun && viewer) ringRun.rings.forEach((r) => viewer.entities.remove(r.entity));
  ringRun = null;
  exclude = [];
  $('#btn-rings').classList.remove('on');
}

const RING_NEXT = '#ffb020', RING_LATER = '#ffffff';
const ringMaterial = (css, alpha) => new C.PolylineGlowMaterialProperty({ glowPower: 0.25, color: C.Color.fromCssColorString(css).withAlpha(alpha) });

function makeRing(lat, lng, h, bearing) {
  const center = C.Cartesian3.fromDegrees(lng, lat, h);
  const enu = C.Transforms.eastNorthUpToFixedFrame(center);
  const rx = Math.cos(bearing), ry = -Math.sin(bearing);
  const pts = [];
  for (let i = 0; i <= 48; i++) {
    const a = (i / 48) * 2 * Math.PI;
    const l = new C.Cartesian3(rx * RING_R * Math.cos(a), ry * RING_R * Math.cos(a), RING_R * Math.sin(a));
    pts.push(C.Matrix4.multiplyByPoint(enu, l, new C.Cartesian3()));
  }
  const entity = viewer.entities.add({
    show: false,
    polyline: {
      positions: pts, width: 12, arcType: C.ArcType.NONE,
      material: ringMaterial(RING_LATER, 0.6),
      depthFailMaterial: new C.ColorMaterialProperty(C.Color.fromCssColorString(RING_NEXT).withAlpha(0.35)),
    },
  });
  exclude.push(entity);
  return {
    entity, lat: lat * DEG, lon: lng * DEG, h,
    inv: C.Matrix4.inverseTransformation(enu, new C.Matrix4()),
    n: new C.Cartesian3(Math.sin(bearing), Math.cos(bearing), 0),
  };
}

function styleRings() {
  ringRun.rings.forEach((r, i) => {
    r.entity.show = i === ringRun.next || i === ringRun.next + 1;
    r.entity.polyline.material = ringMaterial(i === ringRun.next ? RING_NEXT : RING_LATER, i === ringRun.next ? 1 : 0.45);
  });
}

const bearingTo = (a, b) => Math.atan2((b.lng - a.lng) * Math.cos(a.lat * DEG), b.lat - a.lat);
const distM = (a, b) => Math.hypot(b.lat - a.lat, (b.lng - a.lng) * Math.cos(a.lat * DEG)) * DEG * 6378137;

async function planCourse() {
  const start = { lat: st.lat / DEG, lng: st.lon / DEG };
  if (vehicle.cls === 'air') {
    const pts = [];
    let cur = start, dir = st.heading;
    for (let i = 0; i < RING_COUNT; i++) {
      dir += (Math.random() - 0.5) * 100 * DEG;
      cur = offset(cur.lat, cur.lng, dir, 130 + Math.random() * 120);
      pts.push({ ...cur, dir });
    }
    const hs = await sampleHeights(pts);
    const fallback = env.groundH ?? st.h - 40;
    return pts.map((p, i) => ({ ...p, h: (hs[i] ?? fallback) + 25 + Math.random() * 35 }));
  }
  // Surface vehicles: only use points at about the same level (streets / water) as the vehicle.
  const ref = vehicle.cls === 'water' ? env.waterH : (env.groundH ?? st.h);
  const tol = vehicle.cls === 'water' ? 1.0 : 5;
  const cands = [];
  for (let i = 0; i < 60; i++) cands.push(offset(start.lat, start.lng, Math.random() * 2 * Math.PI, 40 + Math.random() * 520));
  const hs = await sampleHeights(cands);
  let pool = cands.map((p, i) => ({ ...p, h: hs[i] })).filter((p) => p.h !== null && Math.abs(p.h - ref) < tol);
  const out = [];
  let cur = start, dir = st.heading;
  while (out.length < RING_COUNT) {
    let best = null, bestScore = Infinity;
    for (const p of pool) {
      const d = distM(cur, p);
      if (d < 45 || d > 280) continue;
      const turn = Math.abs(((bearingTo(cur, p) - dir + 3 * Math.PI) % (2 * Math.PI)) - Math.PI);
      const score = Math.abs(d - 120) + turn * 60;
      if (score < bestScore) { bestScore = score; best = p; }
    }
    if (!best) break;
    dir = bearingTo(cur, best);
    out.push({ ...best, dir, h: best.h + (vehicle.cls === 'water' ? 3 : 4.5) });
    pool = pool.filter((p) => p !== best && distM(best, p) > 30);
    cur = best;
  }
  return out;
}

async function startRingRun() {
  if (!alive || paused || (ringRun && ringRun.loading)) return;
  clearRings();
  ringRun = { rings: [], next: 0, start: 0, loading: true };
  $('#btn-rings').classList.add('on');
  toast('Building course…', 0);
  const pts = await planCourse();
  if (!ringRun) return;
  if (pts.length < 3) { clearRings(); toast('No course found here — try another spot.', 2500); return; }
  ringRun.rings = pts.map((p) => makeRing(p.lat, p.lng, p.h, p.dir));
  ringRun.loading = false;
  ringRun.best = parseFloat(store.get(bestKey()) || '0') || null;
  styleRings();
  toast(`GO!  ${pts.length} gold rings`, 1500);
  ringRun.start = performance.now();
}

const bestKey = () => `drone.best.${vehicle.id}.${currentLoc.lat.toFixed(2)},${currentLoc.lng.toFixed(2)}`;
const scratchLocal = new C.Cartesian3();
function checkRings() {
  const ring = ringRun.rings[ringRun.next];
  if (!ring) return;
  const p = C.Cartesian3.fromRadians(st.lon, st.lat, st.h + 0.3);
  const l = C.Matrix4.multiplyByPoint(ring.inv, p, scratchLocal);
  const along = l.x * ring.n.x + l.y * ring.n.y;
  const radial = Math.hypot(l.x - along * ring.n.x, l.y - along * ring.n.y, l.z);
  if (Math.abs(along) < 4 && radial < RING_R) {
    ring.entity.show = false;
    ringRun.next++;
    lastSafe = { lon: st.lon, lat: st.lat, h: st.h, heading: st.heading };
    if (navigator.vibrate) navigator.vibrate(40);
    rumble(0.3, 120);
    if (ringRun.next >= ringRun.rings.length) {
      const t = (performance.now() - ringRun.start) / 1000;
      const best = ringRun.best;
      const record = !best || t < best;
      if (record) store.set(bestKey(), t.toFixed(2));
      toast(`FINISHED ${t.toFixed(1)} s${record ? ' — NEW BEST!' : ` (best ${best.toFixed(1)} s)`}`, 4000);
      clearRings();
    } else {
      styleRings();
      toast(`${ringRun.next}/${ringRun.rings.length}`, 700);
    }
  }
}

// ---------- menu ----------
const keyInput = $('#api-key');
const params = new URLSearchParams(location.search);
keyInput.value = params.get('key') || store.get('drone.key') || DEFAULT_KEY;
if (DEFAULT_KEY && !store.get('drone.key')) $('#key-section').hidden = true;
$('#btn-showkey').addEventListener('click', () => { keyInput.type = keyInput.type === 'password' ? 'text' : 'password'; });

// Vehicle picker.
const vehEl = $('#vehicles');
VEHICLES.forEach((v, i) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.dataset.id = v.id;
  b.innerHTML = `<span class="ico">${v.icon}</span><span class="nm">${v.name}</span><kbd>${i + 1}</kbd>`;
  b.title = v.help;
  b.addEventListener('click', () => selectVehicle(v));
  vehEl.appendChild(b);
});
function syncVehicleCards() {
  vehEl.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.id === vehicle.id)));
  $('#veh-help').textContent = vehicle.help;
}
function selectVehicle(v) {
  vehicle = v;
  store.set('drone.vehicle', v.id);
  gimbal = v.cam.gimbal * DEG;
  syncVehicleCards();
  // Changing vehicle in the menu means a fresh spawn on Fly.
  $('#btn-resume').hidden = true;
}
syncVehicleCards();

let selected = null;
try { selected = JSON.parse(store.get('drone.loc')); } catch (e) { /* ignore */ }
if (params.get('lat') && params.get('lng')) {
  selected = { name: 'Custom location', lat: +params.get('lat'), lng: +params.get('lng'), heading: +params.get('heading') || 0 };
}
if (!selected || !Number.isFinite(selected.lat)) selected = PRESETS[0];

function selectLoc(loc, btn) {
  selected = loc;
  document.querySelectorAll('#presets button, #results button').forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
  if (btn) btn.scrollIntoView({ block: 'nearest' });
  msg(`Selected: ${loc.name}`);
  $('#btn-resume').hidden = true;
}

const presetsEl = $('#presets');
PRESETS.forEach((p) => {
  const b = document.createElement('button');
  b.type = 'button'; b.textContent = p.name;
  b.setAttribute('aria-pressed', String(p.name === selected.name));
  b.addEventListener('click', () => selectLoc(p, b));
  presetsEl.appendChild(b);
});
function cyclePreset(d) {
  const i = PRESETS.findIndex((p) => p.name === selected.name);
  const n = (i + d + PRESETS.length) % PRESETS.length;
  selectLoc(PRESETS[n], presetsEl.children[n]);
}

$('#search-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const q = $('#search').value.trim();
  const list = $('#results');
  list.innerHTML = '';
  if (!q) return;
  const m = q.match(/^\s*(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)\s*$/);
  if (m) return selectLoc({ name: `${(+m[1]).toFixed(4)}, ${(+m[2]).toFixed(4)}`, lat: +m[1], lng: +m[2], heading: 0 }, null);
  msg('Searching…');
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&q=${encodeURIComponent(q)}`, { headers: { Accept: 'application/json' } });
    const data = await r.json();
    if (!data.length) return msg('No places found.', true);
    msg('');
    data.forEach((d) => {
      const li = document.createElement('li');
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = d.display_name;
      b.addEventListener('click', () => selectLoc({ name: d.name || d.display_name.split(',')[0], lat: +d.lat, lng: +d.lon, heading: 0 }, b));
      li.appendChild(b); list.appendChild(li);
    });
  } catch (err) {
    msg('Search failed. Try "lat, lng" instead.', true);
  }
});

function msg(text, err) {
  const el = $('#menu-msg');
  el.textContent = text; el.classList.toggle('err', !!err);
}

function openMenu() {
  if (!viewer) return;
  paused = true; keys.clear();
  $('#menu').hidden = false;
  $('#btn-resume').hidden = !currentLoc;
  $('#btn-fly').textContent = 'Go here';
}

function resume() {
  if (!viewer || !currentLoc || $('#btn-resume').hidden) return;
  $('#menu').hidden = true;
  lastT = 0; paused = false;
}

let launching = false;
async function launch(mode) {
  if (launching) return;
  const key = keyInput.value.trim();
  if (mode === 'google' && !key) { msg('Enter a Google Maps API key, or try the demo.', true); keyInput.focus(); return; }
  launching = true;
  const buttons = document.querySelectorAll('.actions button');
  buttons.forEach((b) => { b.disabled = true; });
  try {
    if (mode === 'google') store.set('drone.key', key);
    store.set('drone.loc', JSON.stringify(selected));
    if (!viewer || viewerMode !== mode || (mode === 'google' && viewerKey !== key)) {
      msg('Loading 3D world…');
      currentLoc = null;
      await initViewer(mode, key);
    } else {
      buildModel();
    }
    buildHud();
    msg('');
    $('#menu').hidden = true;
    $('#hud').hidden = false;
    await spawnAt(selected);
  } catch (err) {
    $('#menu').hidden = false;
    msg(err.message || String(err), true);
  } finally {
    launching = false;
    buttons.forEach((b) => { b.disabled = false; });
  }
}

$('#btn-fly').addEventListener('click', () => launch('google'));
$('#btn-demo').addEventListener('click', () => launch('demo'));
$('#btn-resume').addEventListener('click', resume);

// Test hook (read-only snapshot).
window.__game = { get st() { return st; }, env, get vehicle() { return vehicle.id; } };
