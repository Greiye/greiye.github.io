/* Vehicle definitions: low-poly models, physics and control mapping. */
const C = window.Cesium;
export const DEG = Math.PI / 180;
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const G = 9.81;

// ---------- model helpers (vehicle frame: +x right, +y forward, +z up; metres) ----------
const VF = C.PerInstanceColorAppearance.VERTEX_FORMAT;
const rot = (rx = 0, ry = 0, rz = 0) => {
  const r = C.Matrix3.fromRotationZ(rz);
  C.Matrix3.multiply(r, C.Matrix3.fromRotationX(rx), r);
  return C.Matrix3.multiply(r, C.Matrix3.fromRotationY(ry), r);
};
export const mat = (x, y, z, rx, ry, rz) => C.Matrix4.fromRotationTranslation(rot(rx, ry, rz), new C.Cartesian3(x, y, z));
const color = (c) => C.ColorGeometryInstanceAttribute.fromColor(typeof c === 'string' ? C.Color.fromCssColorString(c) : c);
const box = (dx, dy, dz, x, y, z, c, rx, ry, rz) => new C.GeometryInstance({
  geometry: C.BoxGeometry.fromDimensions({ dimensions: new C.Cartesian3(dx, dy, dz), vertexFormat: VF }),
  modelMatrix: mat(x, y, z, rx, ry, rz), attributes: { color: color(c) },
});
// axis: 'z' (default), 'x' (wheels/axles), 'y' (fore-aft)
const cyl = (len, r, x, y, z, c, axis = 'z') => new C.GeometryInstance({
  geometry: new C.CylinderGeometry({ length: len, topRadius: r, bottomRadius: r, vertexFormat: VF }),
  modelMatrix: mat(x, y, z, axis === 'y' ? Math.PI / 2 : 0, axis === 'x' ? Math.PI / 2 : 0, 0),
  attributes: { color: color(c) },
});
const glass = (a) => new C.Color(0.55, 0.75, 0.95, a);

// Reusable scratch matrices for part animation.
const scratch = [...Array(8)].map(() => new C.Matrix4());
const spinAt = (i, x, y, z, rx, ry, rz) => C.Matrix4.fromRotationTranslation(rot(rx, ry, rz), new C.Cartesian3(x, y, z), scratch[i]);

// ---------- shared physics helpers ----------
export function integrate(st, dt) {
  const R = 6378137 + st.h;
  st.lat += (st.vy * dt) / R;
  st.lon += (st.vx * dt) / (R * Math.cos(st.lat));
  st.h += st.vz * dt;
}

// Push velocity out of an obstacle found by the look-ahead ray. Returns impact speed (m/s).
function wall(st, env, restitution) {
  const d = env.aheadDir;
  if (!d || env.aheadDist > env.aheadThresh) return 0;
  const vn = st.vx * d.x + st.vy * d.y + st.vz * d.z;
  if (vn <= 0) return 0;
  const k = (1 + restitution) * vn;
  st.vx -= k * d.x; st.vy -= k * d.y; st.vz -= k * d.z;
  return vn;
}

const lerpA = (a, b, rate, dt) => a + (b - a) * (1 - Math.exp(-rate * dt));

// ---------- physics models ----------
function multirotor(v, st, inp, dt, env) {
  const P = v.P, sport = inp.boost;
  st.heading += inp.yaw * P.yawRate * dt;
  const sh = Math.sin(st.heading), ch = Math.cos(st.heading);
  const A = sport ? P.accelSport : P.accel;
  const ax = (inp.pitch * sh + inp.roll * ch) * A;
  const ay = (inp.pitch * ch - inp.roll * sh) * A;
  const idle = Math.abs(inp.pitch) < 0.05 && Math.abs(inp.roll) < 0.05;
  const k = idle ? P.brake : P.drag;
  st.vx += (ax - k * st.vx) * dt;
  st.vy += (ay - k * st.vy) * dt;
  st.vz = lerpA(st.vz, inp.throttle * (sport ? P.climbSport : P.climb), P.vResp, dt);
  if (env.agl > P.maxAgl && st.vz > 0) st.vz = 0;

  const hit = wall(st, env, 0.4);
  if (hit > P.crashSpeed && env.grace <= 0) return `Hit an obstacle at ${Math.round(hit * 3.6)} km/h.`;
  integrate(st, dt);

  if (env.groundH !== null && st.h < env.groundH + v.bottom) {
    if (st.vz < -P.crashVz && env.grace <= 0) return `Hard landing at ${Math.round(-st.vz)} m/s.`;
    st.h = env.groundH + v.bottom;
    if (st.vz < 0) st.vz = 0;
    if (idle) { st.vx *= 0.85; st.vy *= 0.85; }
  }
  const tilt = sport ? P.tiltSport : P.tilt;
  st.pitch = lerpA(st.pitch, -inp.pitch * tilt, P.tiltResp, dt);
  st.roll = lerpA(st.roll, inp.roll * tilt, P.tiltResp, dt);
  st.spin += dt * (P.spin + 10 * inp.throttle);
}

function plane(v, st, inp, dt, env) {
  const P = v.P;
  const onGround = env.groundH !== null && st.h <= env.groundH + v.bottom + 0.05;
  st.thr = clamp(st.thr + inp.throttle * 0.6 * dt, 0, 1);

  st.roll += inp.roll * P.rollRate * dt;
  if (Math.abs(inp.roll) < 0.05) st.roll -= st.roll * 1.1 * dt; // gentle self-levelling
  if (onGround) st.roll = lerpA(st.roll, 0, 8, dt);
  st.roll = clamp(st.roll, -85 * DEG, 85 * DEG);

  st.pitch += -inp.pitch * P.pitchRate * Math.cos(st.roll) * dt;
  if (!onGround && st.speed < P.stall) st.pitch -= (P.stall - st.speed) * 5 * DEG * dt;
  st.pitch = clamp(st.pitch, -75 * DEG, onGround ? 12 * DEG : 75 * DEG);

  st.heading += (G * Math.tan(st.roll) / Math.max(st.speed, 8) + inp.yaw * P.rudder) * dt;

  const thrust = (inp.boost ? P.thrustBoost : P.thrust) * st.thr;
  st.speed += (thrust - P.drag * st.speed * st.speed - G * Math.sin(st.pitch) - (onGround ? 1.2 : 0)) * dt;
  st.speed = Math.max(0, st.speed);

  const cp = Math.cos(st.pitch);
  st.vx = Math.sin(st.heading) * cp * st.speed;
  st.vy = Math.cos(st.heading) * cp * st.speed;
  st.vz = Math.sin(st.pitch) * st.speed;
  if (!onGround && st.speed < P.stall) st.vz -= (P.stall - st.speed) * 0.9;
  if (onGround && st.speed < P.rotate && st.vz > 0) st.vz = 0;
  if (env.agl > P.maxAgl && st.vz > 0) st.vz = 0;

  const hit = wall(st, env, 0.2);
  if (hit > 3 && env.grace <= 0) return `Flew into an obstacle at ${Math.round(hit * 3.6)} km/h.`;
  if (hit) st.speed *= 0.5;
  integrate(st, dt);

  if (env.groundH !== null && st.h < env.groundH + v.bottom) {
    const bad = -st.vz > 3.5 || Math.abs(st.roll) > 25 * DEG || st.pitch < -15 * DEG;
    if (bad && env.grace <= 0) return 'Crash landing! Keep the wings level and descend slowly.';
    st.h = env.groundH + v.bottom;
    if (st.pitch < 0) st.pitch = 0;
  }
  st.spin += dt * (8 + 70 * st.thr);
}

function wheeled(v, st, inp, dt, env) {
  const P = v.P;
  const agl = env.groundH === null ? 0 : st.h - env.groundH;
  const onGround = agl < 0.3;
  const sh = Math.sin(st.heading), ch = Math.cos(st.heading);
  let vF = st.vx * sh + st.vy * ch;
  let vR = st.vx * ch - st.vy * sh;
  let yawRate = 0;
  st.steer = lerpA(st.steer, inp.steer * P.steer / (1 + Math.abs(vF) / P.steerFade), 10, dt);

  if (onGround) {
    const t = inp.throttle, max = inp.boost ? P.maxSport : P.max;
    if (t > 0) vF += vF < -0.5 ? t * P.brake * dt : t * P.accel * Math.max(0, 1 - vF / max) * dt;
    else if (t < 0) vF += vF > 0.5 ? t * P.brake * dt : t * P.accel * 0.6 * Math.max(0, 1 + vF / P.reverse) * dt;
    vF -= vF * P.rolling * dt;
    if (inp.action) vF -= vF * 1.0 * dt;
    yawRate = (vF / P.wheelbase) * Math.tan(st.steer);
    const grip = inp.action ? P.hbGrip : P.grip;
    vR -= vR * Math.min(1, grip * dt);
    if (inp.action && P.hbKick) yawRate *= P.hbKick;
    st.vx = vF * sh + vR * ch;
    st.vy = vF * ch - vR * sh;
    st.heading += yawRate * dt;
  }
  st.vz = onGround && st.vz <= 0.5 ? 0 : st.vz - G * dt;

  wall(st, env, 0.35);
  const h0 = st.h;
  integrate(st, dt);
  if (env.groundH !== null && st.h - env.groundH < (st.vz > 0.5 ? 0 : 0.4)) {
    const dd = Math.hypot(st.vx, st.vy) * dt;
    if (dd > 0.01) st.slope = lerpA(st.slope, Math.atan2(env.groundH - h0, dd) * Math.sign(vF || 1), 6, dt);
    st.h = env.groundH;
    st.vz = 0;
  }
  st.pitch = lerpA(st.pitch, st.slope || 0, 8, dt);
  st.roll = lerpA(st.roll, clamp(-vF * yawRate * P.lean, -0.25, 0.25), 6, dt);
  st.wheel += (vF * dt) / P.wheelR;

  // Drift scoring.
  const sp = Math.hypot(vF, vR), slip = Math.atan2(Math.abs(vR), Math.abs(vF));
  if (onGround && sp > 6 && slip > 12 * DEG) {
    st.combo += sp * slip * dt * 10;
    st.comboT = 0.8;
  } else if (st.combo > 0 && (st.comboT -= dt) <= 0) {
    st.drift += Math.round(st.combo);
    st.lastCombo = Math.round(st.combo);
    st.combo = 0;
  }
}

function boat(v, st, inp, dt, env) {
  const P = v.P;
  const sh = Math.sin(st.heading), ch = Math.cos(st.heading);
  let vF = st.vx * sh + st.vy * ch;
  let vR = st.vx * ch - st.vy * sh;
  const t = inp.throttle, max = inp.boost ? P.maxSport : P.max;
  if (t > 0) vF += t * P.accel * Math.max(0, 1 - vF / max) * dt;
  else if (t < 0) vF += t * P.accel * 0.5 * Math.max(0, 1 + vF / P.reverse) * dt;
  vF -= vF * P.waterDrag * dt;
  vR -= vR * Math.min(1, P.grip * dt);
  const yawRate = inp.steer * (0.35 + 0.8 * Math.min(1, Math.abs(vF) / 6)) * (vF < -0.3 ? -0.6 : 1);
  st.vx = vF * sh + vR * ch;
  st.vy = vF * ch - vR * sh;
  st.vz = 0;
  st.heading += yawRate * dt;

  wall(st, env, 0.3);
  const prev = { lon: st.lon, lat: st.lat };
  integrate(st, dt);
  if (env.groundH !== null && env.groundH > env.waterH + 0.6) {
    // Ran aground: back off.
    st.lon = prev.lon; st.lat = prev.lat;
    st.vx *= -0.3; st.vy *= -0.3;
  }
  st.t += dt;
  st.h = env.waterH + Math.sin(st.t * 1.8) * 0.06;
  st.pitch = lerpA(st.pitch, 6 * DEG * clamp(vF / 8, -0.3, 1) + Math.sin(st.t * 1.3) * 1.5 * DEG, 3, dt);
  st.roll = lerpA(st.roll, -yawRate * vF * 0.025 + Math.sin(st.t * 1.1) * 2 * DEG, 3, dt);
  st.spin += dt * (5 + 40 * Math.abs(t));
}

function walker(v, st, inp, dt, env) {
  const P = v.P;
  const agl = env.groundH === null ? 0 : st.h - env.groundH;
  const onGround = agl < 0.25 && st.vz <= 0.5;
  st.heading += inp.yaw * P.turn * dt;
  const sh = Math.sin(st.heading), ch = Math.cos(st.heading);
  const max = inp.boost ? P.run : P.walk;
  const tx = (inp.fwd * sh + inp.strafe * ch) * max;
  const ty = (inp.fwd * ch - inp.strafe * sh) * max;
  const k = onGround ? 8 : 1.2;
  st.vx = lerpA(st.vx, tx, k, dt);
  st.vy = lerpA(st.vy, ty, k, dt);
  if (onGround && inp.action && !st.jumpHeld) st.vz = P.jump;
  st.jumpHeld = inp.action;
  if (!onGround || st.vz > 0) st.vz -= G * dt;

  wall(st, env, 0);
  integrate(st, dt);
  if (env.groundH !== null && st.h - env.groundH < (st.vz > 0.5 ? 0 : 0.35)) {
    st.h = env.groundH;
    st.vz = 0;
  }
  const sp = Math.hypot(st.vx, st.vy);
  st.phase += sp * dt * 2.1;
  st.stride = lerpA(st.stride, onGround ? Math.min(1, sp / 3) : 0.6, 6, dt);
  const fwdV = st.vx * sh + st.vy * ch;
  st.pitch = lerpA(st.pitch, -fwdV * 0.02, 6, dt);
  st.roll = 0;
}

// ---------- control mappings (K: keyboard axis helper, pad/touch: raw axes) ----------
const pick = (...vals) => vals.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a), 0);
const MAP = {
  air: (k, p, t) => ({
    pitch: pick(k('KeyW') - k('KeyS'), -p.ry, -t.r.y),
    roll: pick(k('KeyD') - k('KeyA'), p.rx, t.r.x),
    yaw: pick(k('KeyE') + k('ArrowRight') - k('KeyQ') - k('ArrowLeft'), p.lx, t.l.x),
    throttle: pick(k('Space') + k('ArrowUp') - k('KeyC') - k('ArrowDown') - k('ControlLeft'), -p.ly, -t.l.y),
  }),
  plane: (k, p, t) => ({ ...MAP.air(k, p, t), throttle: pick(k('Space') + k('ArrowUp') - k('KeyC') - k('ArrowDown') - k('ControlLeft'), -p.ly, p.rt - p.lt, -t.l.y) }),
  drive: (k, p, t) => ({
    throttle: pick(k('KeyW') + k('ArrowUp') - k('KeyS') - k('ArrowDown'), p.rt - p.lt, -p.ry, -t.r.y),
    steer: pick(k('KeyD') + k('ArrowRight') + k('KeyE') - k('KeyA') - k('ArrowLeft') - k('KeyQ'), p.lx, t.l.x),
    action: !!(k('Space') || p.a || t.action),
  }),
  walk: (k, p, t) => ({
    fwd: pick(k('KeyW') + k('ArrowUp') - k('KeyS') - k('ArrowDown'), -p.ly, -t.l.y),
    strafe: pick(k('KeyD') - k('KeyA'), p.lx, t.l.x),
    yaw: pick(k('KeyE') + k('ArrowRight') - k('KeyQ') - k('ArrowLeft'), p.rx, t.r.x),
    action: !!(k('Space') || p.a || t.action),
  }),
};

// ---------- HUD helpers ----------
const kmh = (st) => ['SPD', Math.round(Math.hypot(st.vx, st.vy) * 3.6), 'km/h'];
const agl = (st, env) => ['AGL', env.groundH === null ? '—' : Math.max(0, Math.round(st.h - env.groundH)), 'm'];
const CARD = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const hdg = (st) => { const d = Math.round(((st.heading / DEG) % 360 + 360) % 360) % 360; return ['HDG', d, CARD[Math.round(d / 45) % 8]]; };
const vs = (st) => ['V/S', st.vz.toFixed(1), 'm/s'];
const alt = (st) => ['ALT', Math.round(st.h), 'm'];

// ---------- vehicles ----------
const quadMotors = [[0.42, 0.42, 1], [-0.42, 0.42, -1], [-0.42, -0.42, 1], [0.42, -0.42, -1]];
const wheelPart = (x, y, z, r, w, tire, hub, front) => ({
  inst: [cyl(w, r, 0, 0, 0, tire, 'x'), box(w + 0.02, r * 1.3, r * 0.35, 0, 0, 0, hub)],
  anim: (st, i) => spinAt(i, x, y, z, -st.wheel, 0, front ? st.steer : 0),
});

export const VEHICLES = [
  {
    id: 'drone', name: 'Quad Drone', icon: '✣', cls: 'air', map: 'air', step: multirotor, bottom: 0.12,
    P: { accel: 14, accelSport: 30, drag: 0.7, brake: 2.4, climb: 7, climbSport: 12, vResp: 5, yawRate: 95 * DEG, tilt: 25 * DEG, tiltSport: 35 * DEG, tiltResp: 8, crashSpeed: 11, crashVz: 7.5, maxAgl: 1200, spin: 45 },
    cam: { fpvTilt: 0.3, gimbal: -8, back: 6.5, up: 2, look: 4 },
    hud: (st, env) => [kmh(st), agl(st, env), hdg(st), vs(st)],
    sticks: ['ALT / YAW', 'MOVE'],
    help: 'W/S/A/D move · Q/E turn · Space/C up/down',
    parts: () => [
      { inst: [
        box(0.32, 0.48, 0.13, 0, 0, 0, '#2a2f38'), box(0.26, 0.30, 0.05, 0, -0.02, 0.09, '#3b4250'),
        box(1.25, 0.06, 0.04, 0, 0, 0.02, '#20242b', 0, 0, 45 * DEG), box(1.25, 0.06, 0.04, 0, 0, 0.02, '#20242b', 0, 0, -45 * DEG),
        box(0.12, 0.08, 0.08, 0, 0.27, -0.08, '#0d0f12'), box(0.28, 0.04, 0.03, 0, 0.25, 0.03, '#ffb020'),
        ...quadMotors.map(([x, y]) => cyl(0.09, 0.05, x, y, 0.06, '#555c68')),
        ...quadMotors.map(([x, y], i) => box(0.05, 0.05, 0.03, x, y, -0.02, i < 2 ? '#3ddc97' : '#ff4d5e')),
      ] },
      { translucent: true, inst: quadMotors.map(([x, y]) => cyl(0.006, 0.27, x, y, 0.12, new C.Color(0.85, 0.9, 1, 0.18))) },
      ...quadMotors.map(([x, y, dir], i) => ({
        inst: [box(0.54, 0.035, 0.008, 0, 0, 0, '#cfd6e0')],
        anim: (st, s) => spinAt(s, x, y, 0.12, 0, 0, st.spin * dir + i),
      })),
    ],
  },
  {
    id: 'plane', name: 'RC Plane', icon: '✈', cls: 'air', map: 'plane', step: plane, bottom: 0.37,
    P: { rollRate: 150 * DEG, pitchRate: 70 * DEG, rudder: 35 * DEG, thrust: 16, thrustBoost: 26, drag: 0.011, stall: 11, rotate: 13, maxAgl: 1500 },
    cam: { fpvTilt: 1, gimbal: 0, back: 7.5, up: 1.6, look: 6, pitchFollow: 0.8 },
    hud: (st, env) => [['SPD', Math.round(st.speed * 3.6), 'km/h'], agl(st, env), ['THR', Math.round(st.thr * 100), '%'], vs(st)],
    sticks: ['THR / RUDDER', 'PITCH / ROLL'],
    help: 'W/S nose down/up · A/D roll · Q/E rudder · Space/C throttle',
    init: (st) => { st.speed = 20; st.thr = 0.6; },
    parts: () => [
      { inst: [
        box(0.2, 1.4, 0.22, 0, -0.05, 0, '#f2f4f7'), box(0.22, 0.2, 0.22, 0, 0.72, 0, '#e63946'),
        box(0.17, 0.3, 0.1, 0, 0.3, 0.15, glass(1)),
        box(2.4, 0.36, 0.05, 0, 0.18, 0.15, '#f2f4f7'), box(0.3, 0.37, 0.055, 1.05, 0.18, 0.15, '#e63946'), box(0.3, 0.37, 0.055, -1.05, 0.18, 0.15, '#e63946'),
        box(0.8, 0.22, 0.03, 0, -0.68, 0.04, '#f2f4f7'), box(0.03, 0.26, 0.32, 0, -0.7, 0.2, '#e63946'),
        box(0.5, 0.03, 0.03, 0, 0.35, -0.2, '#333', 0, 0, 0), box(0.03, 0.03, 0.22, 0.24, 0.35, -0.22, '#333'), box(0.03, 0.03, 0.22, -0.24, 0.35, -0.22, '#333'),
        cyl(0.04, 0.07, 0.25, 0.35, -0.3, '#111', 'x'), cyl(0.04, 0.07, -0.25, 0.35, -0.3, '#111', 'x'), cyl(0.03, 0.035, 0, -0.68, -0.08, '#111', 'x'),
      ] },
      { inst: [box(0.6, 0.02, 0.05, 0, 0, 0, '#222'), cyl(0.06, 0.04, 0, 0, 0, '#bbb', 'y')], anim: (st, i) => spinAt(i, 0, 0.85, 0, 0, st.spin, 0) },
    ],
  },
  {
    id: 'heli', name: 'Helicopter', icon: '🚁', cls: 'air', map: 'air', step: multirotor, bottom: 0.47,
    P: { accel: 9, accelSport: 18, drag: 0.35, brake: 0.7, climb: 6, climbSport: 10, vResp: 2, yawRate: 70 * DEG, tilt: 14 * DEG, tiltSport: 22 * DEG, tiltResp: 3, crashSpeed: 9, crashVz: 6, maxAgl: 1500, spin: 30 },
    cam: { fpvTilt: 0.5, gimbal: -6, back: 9, up: 3, look: 5 },
    hud: (st, env) => [kmh(st), agl(st, env), hdg(st), vs(st)],
    sticks: ['COLLECTIVE / YAW', 'CYCLIC'],
    help: 'W/S/A/D cyclic · Q/E tail rotor · Space/C collective',
    parts: () => [
      { inst: [
        box(0.5, 1.1, 0.55, 0, 0, 0, '#ffc531'), box(0.44, 0.38, 0.36, 0, 0.5, 0.06, glass(1)),
        box(0.1, 1.35, 0.1, 0, -1.15, 0.12, '#ffc531'), box(0.03, 0.25, 0.4, 0, -1.8, 0.28, '#1d3557'),
        box(0.45, 0.15, 0.03, 0, -1.6, 0.12, '#1d3557'),
        cyl(0.18, 0.04, 0, 0, 0.36, '#333'),
        box(0.04, 1.25, 0.04, 0.3, 0, -0.45, '#333'), box(0.04, 1.25, 0.04, -0.3, 0, -0.45, '#333'),
        box(0.03, 0.03, 0.2, 0.28, 0.3, -0.35, '#333'), box(0.03, 0.03, 0.2, -0.28, 0.3, -0.35, '#333'),
        box(0.03, 0.03, 0.2, 0.28, -0.3, -0.35, '#333'), box(0.03, 0.03, 0.2, -0.28, -0.3, -0.35, '#333'),
      ] },
      { inst: [box(2.6, 0.09, 0.02, 0, 0, 0, '#2b2b2b')], anim: (st, i) => spinAt(i, 0, 0, 0.46, 0, 0, st.spin) },
      { inst: [box(0.02, 0.05, 0.45, 0, 0, 0, '#2b2b2b')], anim: (st, i) => spinAt(i, 0.07, -1.82, 0.28, st.spin * 3, 0, 0) },
      { translucent: true, inst: [cyl(0.005, 1.3, 0, 0, 0.46, new C.Color(0.2, 0.2, 0.2, 0.12))] },
    ],
  },
  {
    id: 'truck', name: 'RC Truck', icon: '🛻', cls: 'ground', map: 'drive', step: wheeled, bottom: 0,
    P: { accel: 10, max: 18, maxSport: 28, reverse: 6, brake: 16, rolling: 0.35, steer: 32 * DEG, steerFade: 12, wheelbase: 0.95, grip: 12, hbGrip: 2, lean: 0.004, wheelR: 0.3 },
    cam: { fpvTilt: 1, gimbal: -4, back: 5, up: 1.9, look: 3, fpvZ: 0.9 },
    hud: (st) => [kmh(st), hdg(st), alt(st)],
    sticks: ['STEER', 'THROTTLE'],
    help: 'W/S gas/brake · A/D steer · Space handbrake',
    parts: () => [
      { inst: [
        box(0.7, 1.15, 0.12, 0, 0, 0.36, '#2b2b2b'), box(0.88, 1.05, 0.26, 0, 0, 0.6, '#1f7ae0'),
        box(0.7, 0.45, 0.24, 0, -0.08, 0.84, '#1f7ae0'), box(0.66, 0.05, 0.2, 0, 0.15, 0.84, glass(1), -0.4),
        box(0.92, 0.08, 0.1, 0, 0.56, 0.45, '#111'), box(0.92, 0.08, 0.1, 0, -0.56, 0.45, '#111'),
        box(0.1, 0.03, 0.06, 0.3, 0.53, 0.62, '#fff4b0'), box(0.1, 0.03, 0.06, -0.3, 0.53, 0.62, '#fff4b0'),
        box(0.8, 0.04, 0.04, 0, -0.32, 1.0, '#111'),
      ] },
      wheelPart(0.52, 0.42, 0.3, 0.3, 0.24, '#151515', '#d9d9d9', true),
      wheelPart(-0.52, 0.42, 0.3, 0.3, 0.24, '#151515', '#d9d9d9', true),
      wheelPart(0.52, -0.42, 0.3, 0.3, 0.24, '#151515', '#d9d9d9', false),
      wheelPart(-0.52, -0.42, 0.3, 0.3, 0.24, '#151515', '#d9d9d9', false),
    ],
  },
  {
    id: 'drift', name: 'Drift Car', icon: '🏎', cls: 'ground', map: 'drive', step: wheeled, bottom: 0,
    P: { accel: 13, max: 26, maxSport: 38, reverse: 6, brake: 18, rolling: 0.25, steer: 38 * DEG, steerFade: 18, wheelbase: 0.9, grip: 3.2, hbGrip: 0.7, hbKick: 1.6, lean: 0.003, wheelR: 0.17 },
    cam: { fpvTilt: 1, gimbal: -3, back: 4, up: 1.3, look: 3, fpvZ: 0.55 },
    hud: (st) => [kmh(st), hdg(st), ['DRIFT', Math.round(st.drift + st.combo), st.combo > 0 ? `+${Math.round(st.combo)}` : 'pts']],
    sticks: ['STEER', 'THROTTLE'],
    help: 'W/S gas/brake · A/D steer · Space handbrake to drift',
    parts: () => [
      { inst: [
        box(0.86, 1.72, 0.2, 0, 0, 0.24, '#e63946'), box(0.86, 0.5, 0.08, 0, 0.6, 0.36, '#e63946', -0.12),
        box(0.7, 0.8, 0.2, 0, -0.12, 0.44, '#15171c'), box(0.68, 0.05, 0.18, 0, 0.3, 0.43, glass(1), -0.7),
        box(0.88, 0.14, 0.03, 0, -0.84, 0.56, '#15171c'), box(0.04, 0.04, 0.14, 0.3, -0.82, 0.46, '#15171c'), box(0.04, 0.04, 0.14, -0.3, -0.82, 0.46, '#15171c'),
        box(0.16, 0.03, 0.05, 0.3, 0.86, 0.28, '#fff4b0'), box(0.16, 0.03, 0.05, -0.3, 0.86, 0.28, '#fff4b0'),
        box(0.16, 0.03, 0.05, 0.3, -0.86, 0.3, '#ff2030'), box(0.16, 0.03, 0.05, -0.3, -0.86, 0.3, '#ff2030'),
        box(0.06, 1.74, 0.03, 0.15, 0, 0.345, '#ffffff'), box(0.06, 1.74, 0.03, -0.15, 0, 0.345, '#ffffff'),
      ] },
      wheelPart(0.42, 0.55, 0.17, 0.17, 0.16, '#111', '#bfc5cc', true),
      wheelPart(-0.42, 0.55, 0.17, 0.17, 0.16, '#111', '#bfc5cc', true),
      wheelPart(0.42, -0.55, 0.17, 0.17, 0.18, '#111', '#bfc5cc', false),
      wheelPart(-0.42, -0.55, 0.17, 0.17, 0.18, '#111', '#bfc5cc', false),
    ],
  },
  {
    id: 'boat', name: 'Speedboat', icon: '🚤', cls: 'water', map: 'drive', step: boat, bottom: 0,
    P: { accel: 6, max: 16, maxSport: 24, reverse: 4, waterDrag: 0.2, grip: 1.4 },
    cam: { fpvTilt: 1, gimbal: -4, back: 6.5, up: 2.4, look: 4, fpvZ: 1.0 },
    hud: (st) => [kmh(st), ['KTS', Math.round(Math.hypot(st.vx, st.vy) * 1.944), 'kn'], hdg(st)],
    sticks: ['STEER', 'THROTTLE'],
    help: 'W/S throttle · A/D steer · finds the nearest water',
    parts: () => [
      { inst: [
        box(0.95, 2.0, 0.4, 0, -0.2, 0.1, '#f4f4f4'), box(0.67, 0.67, 0.4, 0, 0.8, 0.1, '#f4f4f4', 0, 0, 45 * DEG),
        box(0.97, 2.02, 0.08, 0, -0.2, -0.02, '#1d3557'), box(0.69, 0.69, 0.08, 0, 0.8, -0.02, '#1d3557', 0, 0, 45 * DEG),
        box(0.75, 1.3, 0.05, 0, -0.35, 0.3, '#c9a27a'), box(0.5, 0.4, 0.25, 0, -0.55, 0.42, '#1d3557'),
        box(0.85, 0.04, 0.28, 0, 0.3, 0.45, glass(1), -0.5),
        box(0.22, 0.24, 0.55, 0, -1.3, 0.25, '#151515'),
      ] },
      { inst: [box(0.28, 0.02, 0.04, 0, 0, 0, '#999')], anim: (st, i) => spinAt(i, 0, -1.42, -0.05, 0, st.spin, 0) },
    ],
  },
  {
    id: 'robot', name: 'RC Robot', icon: '🤖', cls: 'ground', map: 'walk', step: walker, bottom: 0,
    P: { walk: 3.2, run: 8, turn: 120 * DEG, jump: 6.5 },
    cam: { fpvTilt: 0.2, gimbal: -4, back: 4.5, up: 2.2, look: 3, fpvZ: 1.7, lookUp: 1.3 },
    hud: (st) => [kmh(st), hdg(st), alt(st)],
    sticks: ['WALK', 'TURN'],
    help: 'W/S/A/D walk · Q/E turn · Space jump · Shift run',
    parts: () => {
      const leg = (side) => ({
        inst: [box(0.2, 0.22, 0.5, 0, 0, -0.25, '#8d99ae'), box(0.17, 0.18, 0.45, 0, 0.02, -0.7, '#2b2d42'), box(0.22, 0.34, 0.08, 0, 0.06, -0.92, '#2b2d42')],
        anim: (st, i) => spinAt(i, side * 0.18, 0, 0.96, Math.sin(st.phase) * 0.55 * st.stride * side, 0, 0),
      });
      const arm = (side) => ({
        inst: [box(0.14, 0.14, 0.55, 0, 0, -0.27, '#8d99ae'), box(0.16, 0.16, 0.14, 0, 0, -0.58, '#ef233c')],
        anim: (st, i) => spinAt(i, side * 0.4, 0, 1.45, -Math.sin(st.phase) * 0.6 * st.stride * side, 0, side * 0.08),
      });
      return [
        { inst: [
          box(0.6, 0.38, 0.55, 0, 0, 1.25, '#edf2f4'), box(0.62, 0.4, 0.08, 0, 0, 1.0, '#2b2d42'),
          box(0.3, 0.3, 0.24, 0, 0, 1.66, '#edf2f4'), box(0.26, 0.04, 0.08, 0, 0.15, 1.68, '#00e5ff'),
          box(0.02, 0.02, 0.2, 0.1, 0, 1.86, '#2b2d42'), box(0.05, 0.05, 0.05, 0.1, 0, 1.96, '#ef233c'),
          box(0.3, 0.12, 0.3, 0, -0.25, 1.3, '#2b2d42'), box(0.2, 0.03, 0.12, 0, 0.2, 1.3, '#ef233c'),
        ] },
        leg(1), leg(-1), arm(1), arm(-1),
      ];
    },
  },
];

export const MAPPINGS = MAP;
