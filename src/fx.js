// Presentation-only "juice": springs, particles, camera, arrival/enter cutscenes.
// Listens to Car events and reads Car state; never moves the car itself (except the enter cutscene pose).
import { WORLD, BRANCHES, BRANCH, PLAZA_R, MAIN, isOnMain, branchAt, plazaAt } from './world.js';
import { CAR_H, AIR_Y } from './render2d.js';
import { TUNE } from './car.js';

const TAU = Math.PI * 2, DEG = Math.PI / 180;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const easeInQuad = (t) => t * t;
const easeInCubic = (t) => t * t * t;
const easeInQuart = (t) => t ** 4;
const easeOutCubic = (t) => 1 - (1 - t) ** 3;
const easeOutBack = (t, s = 1.7) => 1 + (s + 1) * (t - 1) ** 3 + s * (t - 1) ** 2;
const easeInOutCubic = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const VEC = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
const OUT_HOP = 0.5; // seconds for the car to hop back out of a door
export const ROCKET_T = 0.3; // seconds of rocket flight when you pick a building directly
const AXIS = { right: 0, down: Math.PI / 2, left: Math.PI, up: -Math.PI / 2 };
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

class Spring {
  constructor(k, c) { this.k = k; this.c = c; this.x = 0; this.v = 0; }
  step(dt, target = 0) { this.v += (this.k * (target - this.x) - this.c * this.v) * dt; this.x += this.v * dt; return this.x; }
  get busy() { return Math.abs(this.x) > 1e-4 || Math.abs(this.v) > 1e-4; }
}
// yaw-flip: squeeze the sprite to a sliver, swap views at u=.4, spring back out
const flipScale = (u) => (u < 0.4 ? 1 - 0.9 * easeInQuad(u / 0.4) : 0.1 + 0.9 * easeOutBack((u - 0.4) / 0.6, 1.7));

export class FX {
  constructor(car, scene) {
    this.car = car;
    this.scene = scene;
    this.mq = matchMedia('(prefers-reduced-motion: reduce)');
    this.M = this.mq.matches ? 0 : 1;
    this.mq.addEventListener?.('change', () => (this.M = this.mq.matches ? 0 : 1));
    this.t = 0;
    this.pitch = new Spring(220, 14);
    this.qy = new Spring(300, 12);
    this.qx = new Spring(300, 12);
    this.slip = new Spring(160, 9);
    this.slipVec = [0, 0];
    this.slipRot = 0;
    this.barr = new Spring(120, 5);
    this.flip = null;
    this.phase = 0;
    this.idle = 0;
    this.puttT = 0;
    this.rev = 0;
    this.lift = 0;
    this.puffs = []; this.sparks = []; this.rings = []; this.lines = []; this.skids = [];
    this.dustAcc = 0; this.lineAcc = 0;
    this.trauma = 0;
    this.timers = [];
    this.hint = 0;
    this.enter = null;
    this.hop = null; // rocket flight to a building
    this.irisK = 0; // 0 open … 1 closed
    this.bfx = {};
    BRANCHES.forEach((b, i) => (this.bfx[b.id] = { i, sq: new Spring(260, 9), pop: new Spring(200, 8), wig: new Spring(200, 6), lockT: 9, sx: 1, sy: 1, dx: 0, badgeS: 1, badgeR: 0, badgeY: 0 }));
    this.cam = { x: WORLD.w / 2, y: WORLD.h / 2, zoom: 1, sx: 0, sy: 0 };
    this.camInit = false;
  }

  after(sec, fn) { this.timers.push({ at: this.t + sec, fn }); }
  shake(tr) { this.trauma = Math.min(0.8, this.trauma + tr * this.M); }

  // where the exhaust / rear wheels are, by facing
  rear(facing, spread = 0) {
    const c = this.car;
    const r = (Math.random() - 0.5) * spread;
    if (facing === 'right') return [c.x - 70, c.y + 20 + r];
    if (facing === 'left') return [c.x + 70, c.y + 20 + r];
    if (facing === 'up') return [c.x + r * 2, c.y + 30];
    return [c.x + r * 2, c.y - 34];
  }

  puff(x, y, vx, vy, r0, life, h = 0) {
    if (!this.M) return;
    if (this.puffs.length > 95) this.puffs.shift();
    this.puffs.push({ x, y, vx, vy, r0: r0 * 1.3, life, max: life, h, r: 0 });
  }

  // ── events from the car ──
  on(type, e) {
    const c = this.car;
    const M = this.M;
    if (type === 'start') {
      this.rev = 6;
      this.qy.v -= 2.5 * M;
      const [hx, hy] = e.dir;
      const [rx, ry] = this.rear(c.facing, 10);
      for (let i = 0; i < 3; i++) this.puff(rx, ry, -hx * 40 + (Math.random() - 0.5) * 40, -hy * 40 + (Math.random() - 0.5) * 30, 7, 0.5, 6);
      for (let i = 0; i < 4; i++) {
        const a = Math.atan2(-hy, -hx) + (Math.random() - 0.5) * 40 * DEG * 2;
        this.puff(rx, ry, Math.cos(a) * 160, Math.sin(a) * 160, 9, 0.5);
      }
    } else if (type === 'turnStart') {
      this.shake(0.2 * e.intensity);
    } else if (type === 'apex') {
      this.slipVec = e.d1;
      this.slipRot = Math.sign(e.d1[0] * e.d2[1] - e.d1[1] * e.d2[0]) || 1;
      this.slip.v += 14 * e.intensity * M;
      if (e.intensity > 0.3) {
        for (let i = 0; i < 6; i++) this.puff(c.x + (Math.random() - 0.5) * 40, c.y + 18, e.d1[0] * 140 + (Math.random() - 0.5) * 60, e.d1[1] * 140 + (Math.random() - 0.5) * 40, 10, 0.55);
      }
    } else if (type === 'turnEnd') {
      this.qy.v -= 1.5 * M;
      const [rx, ry] = this.rear(c.facing, 16);
      this.puff(rx, ry, 0, 0, 8, 0.45);
      this.puff(c.x, c.y + 22, 0, 0, 7, 0.4);
    } else if (type === 'pivot' || type === 'uturn') {
      const u = type === 'uturn';
      const mid = u ? (e.from === 'up' || e.from === 'down' ? 'right' : 'down') : null;
      this.flip = { t: 0, dur: u ? 0.24 : 0.14, seq: u ? [e.from, mid, e.to] : [e.from, e.to], hop: u ? 14 : 8, uturn: u };
    } else if (type === 'bump') {
      const side = c.facing === 'left' || c.facing === 'right';
      if (side) this.qx.v -= 3.2 * M; else this.qy.v -= 3 * M;
      this.shake(0.65 * e.impact);
      this.barr.v += 2.2 * e.impact * M;
      this.hitstop = 0.05 * M;
      for (let i = 0; i < 3; i++) this.sparks.push({ orbit: true, i, life: 0.7, max: 0.7, r: 9, rot: 0, x: c.x, y: c.y, fill: '#ffd23f' });
      for (let i = 0; i < 5; i++) this.puff(c.x + (Math.random() - 0.5) * 60, c.y - 40, (Math.random() - 0.5) * 120, -60 - Math.random() * 60, 8, 0.45);
    } else if (type === 'arrive') {
      const f = this.bfx[e.id];
      this.after(0.04, () => { f.sq.x = 0.14 * M; f.sq.v = 0; f.pop.v += 6 * M; f.wig.v += 9 * M; });
      this.after(0.06, () => {
        this.shake(0.3);
        if (!M) return;
        this.rings.push({ x: c.x, y: c.y + 10, life: 0.35, max: 0.35 });
        // a ring of stars bursting out around the car, clear of the driver's face
        for (let i = 0; i < 10; i++) {
          const a = (i / 10) * TAU + Math.random() * 0.3;
          const cx = c.x, cy = c.y - 55;
          this.sparks.push({ x: cx + Math.cos(a) * 60, y: cy + Math.sin(a) * 45, vx: Math.cos(a) * 480, vy: Math.sin(a) * 360, life: 0.65, max: 0.65, r: 13, rot: Math.random() * 6, spin: 6 * (Math.random() < 0.5 ? -1 : 1) });
        }
      });
    }
  }

  // ── per frame ──
  update(dt, R) {
    this.t += dt;
    const c = this.car;
    const M = this.M;
    const s = c.speed01;
    for (let i = this.timers.length - 1; i >= 0; i--) if (this.t >= this.timers[i].at) { this.timers[i].fn(); this.timers.splice(i, 1); }

    // body springs
    this.pitch.step(dt, M * clamp(c.a / 1500, -1, 1));
    this.qy.step(dt); this.qx.step(dt); this.slip.step(dt); this.barr.step(dt);
    if (this.flip) { this.flip.t += dt; if (this.flip.t >= this.flip.dur) { this.flip = null; this.qy.v -= 1.5 * M; if (M) this.landing(); } }
    const moving = c.v > 1;
    this.phase += dt * TAU * (2.5 + 4.5 * s) * (moving ? 1 : 0);
    this.idle = moving || c.corner ? 0 : this.idle + dt;
    if (this.rev > 0) this.rev--;
    if (this.idle > 0.3 && M && !this.enter && !this.hop) {
      this.puttT += dt;
      if (this.puttT > 2.6) { this.puttT = 0; const [rx, ry] = this.rear(c.facing, 6); this.puff(rx, ry, 0, -20, 6, 0.4, 8); this.puttHop = 0.06; }
    } else this.puttT = 0;
    if (this.puttHop > 0) this.puttHop -= dt;

    // wheel dust while accelerating, speed lines when flat out
    if (M && moving && !c.corner) {
      const [hx, hy] = c.dir;
      if (c.a > 0 && c.v > 60) {
        this.dustAcc += dt * 16;
        while (this.dustAcc >= 1) {
          this.dustAcc--;
          const [rx, ry] = this.rear(c.facing, 14);
          this.puff(rx, ry, -hx * 70 + (Math.random() - 0.5) * 60, -hy * 70 + (Math.random() - 0.5) * 40, 6 + (Math.random() - 0.5) * 4, 0.45);
        }
      }
      if (s > 0.8) {
        this.lineAcc += dt * 14;
        while (this.lineAcc >= 1) {
          this.lineAcc--;
          const lane = (Math.floor(Math.random() * 3) - 1) * 30;
          const side = hx ? [c.x - hx * 60, c.y - 30 + lane] : [c.x + lane * 1.3, c.y - hy * 70 - 20];
          this.lines.push({ x: side[0], y: side[1], dx: -hx, dy: -hy, len: 50, life: 0.2, max: 0.2 });
        }
      }
    }
    // skid marks on hard corners
    if (c.corner && c.corner.intensity > 0.5 && M) {
      const cn = c.corner;
      const th = cn.u * Math.PI / 2;
      const tx = -cn.d2[0] * Math.sin(th) + cn.d1[0] * Math.cos(th), ty = -cn.d2[1] * Math.sin(th) + cn.d1[1] * Math.cos(th);
      const nx = -ty, ny = tx;
      for (const o of [-25, 25]) {
        const px = c.x + nx * o, py = c.y + 16 + ny * o;
        const key = o < 0 ? 'skA' : 'skB';
        if (this[key] && this[key].corner === cn) this.skids.push({ x0: this[key].x, y0: this[key].y, x1: px, y1: py, w: 5, life: 1 });
        this[key] = { x: px, y: py, corner: cn };
      }
      if (this.skids.length > 160) this.skids.splice(0, this.skids.length - 160);
    }

    // particles
    for (const p of this.puffs) {
      p.life -= dt;
      const damp = Math.exp(-4 * dt);
      p.vx *= damp; p.vy *= damp;
      p.x += p.vx * dt; p.y += p.vy * dt;
      const k = 1 - p.life / p.max;
      p.r = k < 0.3 ? p.r0 * (1 + 0.5 * easeOutCubic(k / 0.3)) : p.r0 * 1.5 * (1 - easeInQuad((k - 0.3) / 0.7));
    }
    this.puffs = this.puffs.filter((p) => p.life > 0);
    for (const p of this.sparks) {
      p.life -= dt;
      const k = 1 - p.life / p.max;
      p.k = k < 0.3 ? 1.2 * easeOutCubic(k / 0.3) : 1.2 * (1 - easeInQuad((k - 0.3) / 0.7));
      if (p.orbit) {
        const a = this.t * 8 + p.i * TAU / 3;
        p.x = c.x + Math.cos(a) * 34;
        p.y = c.y - CAR_H + 8 + Math.sin(a) * 9;
        p.rot += dt * 5;
      } else {
        const damp = Math.exp(-6 * dt);
        p.vx *= damp; p.vy *= damp;
        p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.spin * dt;
      }
    }
    this.sparks = this.sparks.filter((p) => p.life > 0);
    for (const r of this.rings) { r.life -= dt; const k = easeOutCubic(1 - r.life / r.max); r.r = 20 + 100 * k; r.w = 5 * (1 - k); }
    this.rings = this.rings.filter((r) => r.life > 0);
    for (const l of this.lines) { l.life -= dt; l.len = (l.L || 50) * (l.life / l.max); }
    this.lines = this.lines.filter((l) => l.life > 0);
    for (const m of this.skids) m.life -= dt / 3;
    this.skids = this.skids.filter((m) => m.life > 0);

    // trees lean away as the car passes; only springs that are moving get stepped
    for (const tr of this.scene.trees) {
      const d = Math.hypot(tr.x - c.x, tr.y - c.y);
      if (d < 110 && moving) {
        if (!tr.near) { tr.wobV += 2.2 * s * Math.sign(tr.x - c.x || 1) * M; tr.near = true; }
      } else if (d > 130) tr.near = false;
      if (Math.abs(tr.wob) > 1e-4 || Math.abs(tr.wobV) > 1e-4) {
        tr.wobV += (-120 * tr.wob - 5 * tr.wobV) * dt;
        tr.wob += tr.wobV * dt;
      }
    }

    // buildings: breathe, react, badge hops while you're on their road
    const onBranch = !isOnMain(c) && !c.corner ? branchAt(c) : null;
    for (const b of BRANCHES) {
      const f = this.bfx[b.id];
      f.sq.step(dt); f.pop.step(dt); f.wig.step(dt);
      f.lockT += dt;
      f.dx = f.lockT < 0.3 ? 5 * Math.sin(f.lockT * TAU * 10) : 0;
      f.sy = 1 - f.sq.x + 0.012 * Math.sin(TAU * 0.45 * this.t + f.i * 2.1) * M;
      f.sx = 1 + f.sq.x * 0.7;
      f.badgeS = 1 + f.pop.x * 0.4;
      f.badgeR = f.wig.x * 14 * DEG * 0.1;
      f.badgeY = onBranch === b ? -Math.abs(Math.sin(TAU * 1.5 * this.t)) * 6 * M : 0;
    }

    // junction hints pop in when idle where roads meet
    const showHint = this.idle > 0.6 && !this.enter && !this.hop && !plazaAt(c);
    this.hint = clamp(this.hint + (showHint ? dt / 0.2 : -dt / 0.12), 0, 1);

    this.updateEnter(dt);
    this.updateHop(dt);
    this.updateCamera(dt, R);
  }

  landing() {
    const c = this.car;
    for (let i = 0; i < (this.flip?.uturn ? 5 : 2); i++) {
      const a = (i / 5) * TAU;
      this.puff(c.x + Math.cos(a) * 40, c.y + 22, Math.cos(a) * 80, Math.sin(a) * 30, 8, 0.45);
    }
  }

  hintArrows() {
    const c = this.car;
    const out = [];
    if (this.hint <= 0) return out;
    if (isOnMain(c)) {
      if (c.y > MAIN.top + 1) out.push('up');
      if (c.y < MAIN.bottom - 1) out.push('down');
      for (const b of BRANCHES) if (Math.abs(b.y - c.y) < 0.5) out.push(b.dir < 0 ? 'left' : 'right');
    } else {
      out.push('left', 'right');
    }
    const k = easeOutBack(this.hint, 2);
    const bob = Math.sin(this.t * TAU * 1.4) * 4 * this.M;
    return out.map((d) => ({ x: c.x + VEC[d][0] * (d === 'up' ? 120 : 100) + VEC[d][0] * bob, y: c.y + (d === 'up' ? -CAR_H - 20 : 0) + VEC[d][1] * (d === 'up' ? 0 : 90) + VEC[d][1] * bob, d, k }));
  }

  // ── the car's on-screen pose ──
  carPose() {
    const c = this.car;
    const M = this.M;
    if (this.hop) return this.rocketPose(this.hop);
    const s = c.speed01;
    let facing = c.facing;
    let sx = 1, sy = 1, rot = 0, lift = 0, ox = 0, oy = 0, scale = 1, hidden = false;
    let x = c.x, y = c.y;
    if (c.corner) {
      const u = c.corner.u;
      if (M) { sx *= flipScale(u); lift += 10 * Math.sin(Math.PI * u); }
    } else if (this.flip) {
      const f = this.flip;
      const n = f.seq.length - 1;
      const g = Math.min(n - 0.0001, (f.t / f.dur) * n);
      const seg = Math.floor(g), u = g - seg;
      facing = u < 0.4 ? f.seq[seg] : f.seq[seg + 1];
      if (M) { sx *= flipScale(u); lift += f.hop * Math.sin(Math.PI * Math.min(1, f.t / f.dur)); }
    }
    const side = facing === 'left' || facing === 'right';
    const p = this.pitch.x;
    if (side) rot += -p * 6 * DEG * (facing === 'right' ? 1 : -1);
    else {
      const k = facing === 'up' ? 1 - 0.07 * p : 1 + 0.05 * p;
      sy *= k; sx *= 1 / Math.sqrt(k);
    }
    if (M) {
      lift += Math.abs(Math.sin(this.phase)) * (1 + 3 * s);
      rot += Math.sin(this.phase) * 1.2 * DEG * s;
      if (this.idle > 0.3) sy *= 1 + 0.018 * Math.sin(TAU * 0.7 * this.t);
      if (this.puttHop > 0) lift += 2;
      if (this.rev > 0) ox += this.rev % 2 ? 1.5 : -1.5;
    }
    sy *= 1 + this.qy.x; sx *= 1 - 0.6 * this.qy.x;
    if (side) { sx *= 1 + this.qx.x; sy *= 1 - 0.4 * this.qx.x; } else { sy *= 1 + this.qx.x; }
    ox += this.slip.x * 10 * this.slipVec[0];
    oy += this.slip.x * 10 * this.slipVec[1];
    rot += this.slip.x * 7 * DEG * this.slipRot;
    rot = clamp(rot, -8 * DEG, 8 * DEG);

    const e = this.enter;
    if (e) {
      const b = e.b;
      const doorY = b.y - PLAZA_R + 14;
      x = b.endX;
      if (e.out !== null) {
        // back from the visit: popped out of the door, hopping down onto the plaza facing us
        const k = clamp(e.out / OUT_HOP, 0, 1);
        y = doorY + (b.y - doorY) * easeOutCubic(k);
        scale = 0.3 + 0.7 * easeOutBack(k, 2.2);
        lift += Math.sin(Math.PI * k) * 46;
        facing = 'down';
      } else {
        if (e.t < 0.11) { y = b.y + 10 * easeOutCubic(e.t / 0.11); sy *= 1 - 0.15 * Math.sin((Math.PI * e.t) / 0.11) * M; }
        else if (e.t < 0.45) { const k = easeInCubic((e.t - 0.11) / 0.34); y = b.y + 10 + (doorY - b.y - 10) * k; scale = 1 - 0.7 * k; }
        else hidden = true;
        if (!this.flip) facing = 'up'; // drive away from us, into the door
      }
    }
    return { x, y, facing, pose: { sx: sx * scale, sy: sy * scale, rot, lift, ox, oy, hidden } };
  }

  // ── entering a building ──
  // visit = the site opened in a new tab: the car goes in, waits inside while you're away,
  // and pops back out of the door once this tab is in view again. Otherwise the iris closes and go() navigates.
  startEnter(b, url, go, visit = false) {
    const c = this.car;
    this.enter = { b, t: 0, url, go, done: false, gulp: false, poof: false, visit, away: false, backAt: null, out: null, landed: false };
    this.flip = { t: 0, dur: 0.11, seq: [c.facing, 'up'], hop: 6, uturn: false };
    this.qy.v -= 2 * this.M;
  }
  // main.js reports tab visibility; while hidden, frames stop, so the car simply waits inside
  visibility(hidden) {
    const e = this.enter;
    if (!e?.visit) return;
    if (hidden) { e.away = true; e.backAt = null; } else e.backAt = e.t;
  }
  updateEnter(dt) {
    const e = this.enter;
    if (!e) { this.irisK = Math.max(0, this.irisK - dt / 0.45); return; }
    e.t += dt;
    const b = e.b;
    if (e.visit && this.M) { this.updateVisit(e, dt); return; }
    if (!this.M) { // reduced motion: a quick fade, then go
      this.irisK = clamp(e.t / 0.2, 0, 1);
      if (e.t >= 0.2 && !e.done) { e.done = true; e.go(); }
      return;
    }
    if (e.t > 0.11 && e.t < 0.45) {
      this.lineAcc += dt * 40;
      while (this.lineAcc >= 1) { this.lineAcc--; this.lines.push({ x: b.endX + (Math.random() - 0.5) * 70, y: this.car.y - 20 + Math.random() * 30, dx: 0, dy: 1, len: 50, life: 0.2, max: 0.2 }); }
    }
    if (e.t >= 0.43 && !e.gulp) { e.gulp = true; this.bfx[b.id].sq.v -= 3; }
    if (e.t >= 0.45 && !e.poof) {
      e.poof = true;
      for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU; this.puff(b.endX + Math.cos(a) * 20, b.y - PLAZA_R + 20, Math.cos(a) * 120, Math.sin(a) * 60, 10, 0.5, 30); }
    }
    this.irisK = e.t < 0.45 ? 0 : easeInQuart(clamp((e.t - 0.45) / 0.4, 0, 1));
    if (e.t >= 0.9 && !e.done) { e.done = true; e.go(); }
  }
  updateVisit(e, dt) {
    const b = e.b, f = this.bfx[b.id];
    const doorY = b.y - PLAZA_R + 20;
    this.irisK = 0;
    if (e.out === null) {
      // the way in is the same dash, gulp and poof as a normal entry
      if (e.t > 0.11 && e.t < 0.45) {
        this.lineAcc += dt * 40;
        while (this.lineAcc >= 1) { this.lineAcc--; this.lines.push({ x: b.endX + (Math.random() - 0.5) * 70, y: this.car.y - 20 + Math.random() * 30, dx: 0, dy: 1, len: 50, life: 0.2, max: 0.2 }); }
      }
      if (e.t >= 0.43 && !e.gulp) { e.gulp = true; f.sq.v -= 3; }
      if (e.t >= 0.45 && !e.poof) {
        e.poof = true;
        for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU; this.puff(b.endX + Math.cos(a) * 20, doorY, Math.cos(a) * 120, Math.sin(a) * 60, 10, 0.5, 30); }
      }
      // inside: wobble now and then, then come out once you're back looking at this tab
      if (e.t > 0.6) f.wig.v += Math.sin(e.t * 9) * 0.25;
      const back = !e.away || (e.backAt !== null && e.t - e.backAt >= 0.35);
      if (e.t >= 1.2 && back) {
        e.out = 0;
        f.sq.x = -0.12; f.sq.v = -2; // the building stretches up and spits the car out
        f.pop.v += 5;
        for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; this.puff(b.endX + Math.cos(a) * 24, doorY, Math.cos(a) * 140, Math.sin(a) * 70, 11, 0.5, 30); }
      }
      return;
    }
    e.out += dt;
    if (e.out >= OUT_HOP && !e.landed) {
      e.landed = true;
      this.qy.v -= 3;
      this.shake(0.25);
      for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; this.puff(b.endX + Math.cos(a) * 44, b.y + 22, Math.cos(a) * 110, Math.sin(a) * 36, 9, 0.45); }
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU + 0.3;
        this.sparks.push({ x: b.endX + Math.cos(a) * 50, y: b.y - 60 + Math.sin(a) * 40, vx: Math.cos(a) * 360, vy: Math.sin(a) * 260, life: 0.55, max: 0.55, r: 11, rot: Math.random() * 6, spin: 5 });
      }
    }
    if (e.out >= OUT_HOP + 0.12) {
      this.enter = null;
      this.car.dir = [0, 1]; // parked facing us, smiling
      e.go();
    }
  }
  // ── rocket: picking a building (tap, number chip or key) flies straight there in ROCKET_T ──
  // The car swaps for a rocket in a puff, arcs over the map with the camera on the same curve,
  // and lands on the plaza in another puff; land() then puts the real car there (main.js).
  startRocket(b, land) {
    const c = this.car;
    const ax = c.x, ay = c.y, bx = b.endX, by = b.y;
    const dx = bx - ax, dy = by - ay, d = Math.hypot(dx, dy);
    // one view for the whole flight, by the main way it goes; the rest is a tilt
    const facing = Math.abs(dx) >= Math.abs(dy) * 0.8 ? (dx < 0 ? 'left' : 'right') : dy < 0 ? 'up' : 'down';
    const side = facing === 'left' || facing === 'right';
    const tilt = clamp(wrap(Math.atan2(dy, dx) - AXIS[facing]), -40 * DEG, 40 * DEG);
    this.flip = null;
    this.hop = { b, t: 0, u: 0, k: 0, ax, ay, bx, by, facing, side, tilt, H: clamp(d * 0.16, 50, 130) * (side ? 1 : 0.5), land, cam0: null, acc: 0 };
    this.shake(0.15);
    this.rings.push({ x: ax, y: ay + 10, life: 0.3, max: 0.3 });
    this.poofAt(ax, ay);
  }
  // a puff that hides the car ↔ rocket swap, plus dust kicked out along the ground
  poofAt(x, y) {
    for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU + 0.4; this.puff(x + Math.cos(a) * 36, y + 30, Math.cos(a) * 90, Math.sin(a) * 30, 12, 0.4, 50 + Math.sin(a) * 26); }
    for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; this.puff(x + Math.cos(a) * 44, y + 22, Math.cos(a) * 150, Math.sin(a) * 50, 9, 0.45); }
  }
  // where the rocket is: its spot on the ground (the shadow) and how high above it
  hopAt(h) {
    return { x: h.ax + (h.bx - h.ax) * h.k, y: h.ay + (h.by - h.ay) * h.k, lift: Math.sin(Math.PI * h.u) * h.H };
  }
  rocketAngle(h) {
    // horizontal: nose up while climbing, down while coming in to land; vertical: a little wobble
    const pitch = h.side ? (h.facing === 'right' ? -1 : 1) * 22 * DEG * Math.cos(Math.PI * h.u) : Math.sin(h.u * 3 * Math.PI) * 4 * DEG;
    return clamp(h.tilt + pitch, -50 * DEG, 50 * DEG);
  }
  updateHop(dt) {
    const h = this.hop;
    if (!h) return;
    h.t += dt;
    h.u = clamp(h.t / ROCKET_T, 0, 1);
    h.k = easeInOutCubic(h.u);
    const g = this.hopAt(h);
    // exhaust out of the tail and speed lines streaming past, both up in the air with the rocket
    const ang = AXIS[h.facing] + this.rocketAngle(h);
    const nx = Math.cos(ang), ny = Math.sin(ang);
    const cx = g.x, cy = g.y - AIR_Y - g.lift;
    if (h.u < 0.97) {
      h.acc += dt * 110;
      while (h.acc >= 1) {
        h.acc--;
        const j = (Math.random() - 0.5) * 22;
        const tx = cx - nx * 92 - ny * j, ty = cy - ny * 92 + nx * j;
        const r0 = 7 + Math.random() * 5;
        this.puffs.push({ x: tx, y: ty, vx: -nx * 140 + (Math.random() - 0.5) * 70, vy: -ny * 140 + (Math.random() - 0.5) * 70, r0: r0 * 1.3, life: 0.38, max: 0.38, h: 0, r: 0, air: true });
        if (Math.random() < 0.5) {
          const o = (Math.random() - 0.5) * 120;
          this.lines.push({ x: cx - ny * o - nx * 40, y: cy + nx * o - ny * 40, dx: -nx, dy: -ny, L: 90, len: 90, life: 0.16, max: 0.16, air: true });
        }
      }
      if (this.puffs.length > 140) this.puffs.splice(0, this.puffs.length - 140);
    }
    if (h.u >= 1) {
      this.hop = null;
      this.qy.v -= 3; // the car drops out of the rocket with a squash
      this.poofAt(h.bx, h.by);
      h.land();
    }
  }
  rocketPose(h) {
    const g = this.hopAt(h);
    const stretch = 1 + 0.2 * Math.sin(Math.PI * h.u); // longer at full speed
    const grow = 1 + 0.12 * Math.sin(Math.PI * h.u); // nearer the camera at the top of the arc
    const along = stretch * grow, across = grow / Math.sqrt(stretch);
    return {
      x: g.x, y: g.y, facing: `rocket-${h.facing}`,
      pose: { sx: h.side ? along : across, sy: h.side ? across : along, rot: this.rocketAngle(h), lift: g.lift, ox: 0, oy: 0, hidden: false, air: true },
    };
  }

  // The town switched layouts (main.js): effects in flight were placed for the old map, so drop them,
  // keep a rocket on course for its building, and snap the camera instead of sweeping across.
  relayout(mapX) {
    this.puffs = []; this.sparks = []; this.rings = []; this.lines = []; this.skids = [];
    this.skA = this.skB = null;
    const h = this.hop;
    if (h) { h.ax = mapX(h.ax, h.ay); h.bx = h.b.endX; h.cam0 = null; }
    this.camInit = false;
  }

  lockDoor(id) { this.bfx[id].lockT = 0; this.bfx[id].wig.v += 6 * this.M; }

  // ── camera ──
  // where the camera wants to be for a car-like state {x, y, dir, v, corner}
  camGoal(R, c) {
    const M = this.M;
    if (R.follow) {
      const look = M ? Math.min(180, c.v * 0.35) : 0;
      let tx = c.x + c.dir[0] * look;
      let ty = c.y - 40 + c.dir[1] * look;
      let tz = 1 - 0.1 * (Math.max(0, c.v) / TUNE.VMAX) * M;
      if (plazaAt(c) && !c.corner) { tz = 1.12; ty = c.y - 130; }
      // keep the car centred in the part of the stage the arrival card doesn't cover
      ty += (R.insetBottom || 0) / 2 / (R.base * tz);
      return { tx, ty, tz, rate: M ? 5 : 8 };
    }
    // whole-width view: when the map is taller than the screen, glide along with the car
    // (the clamp turns this into a fixed overview whenever everything fits)
    return { tx: c.x, ty: c.y - 70 + (R.insetBottom || 0) / 2 / R.base, tz: 1, rate: M ? 2.6 : 8 };
  }
  clampView(R, tx, ty, zoom) {
    const { hw, hh } = R.halfView(zoom);
    return [
      2 * hw >= WORLD.w ? WORLD.w / 2 : clamp(tx, hw - 30, WORLD.w - hw + 30),
      2 * hh >= WORLD.h ? WORLD.h / 2 : clamp(ty, hh - 30, WORLD.h - hh + 30),
    ];
  }
  updateCamera(dt, R) {
    const cam = this.cam;
    const M = this.M;
    const g = this.camGoal(R, this.car);
    const a = this.camInit ? 1 - Math.exp(-g.rate * dt) : 1;
    const e = this.enter, h = this.hop;
    if (e && M && !e.visit) {
      // dive into the door: blend from where the camera is toward the door, zooming to 2.4×
      if (!e.cam0) e.cam0 = { x: cam.x, y: cam.y, z: cam.zoom };
      const k = easeInCubic(clamp((e.t - 0.35) / 0.55, 0, 1));
      const dx = e.b.endX, dy = e.b.y - PLAZA_R - 10;
      cam.x = e.cam0.x + (dx - e.cam0.x) * k;
      cam.y = e.cam0.y + (dy - e.cam0.y) * k;
      cam.zoom = e.cam0.z + (2.4 - e.cam0.z) * k;
    } else if (h) {
      // the rocket is too quick to chase: fly the camera on the rocket's own curve, pulling back a little mid-air
      if (!h.cam0) h.cam0 = { x: cam.x, y: cam.y, z: cam.zoom };
      const d = this.camGoal(R, { x: h.bx, y: h.by, dir: [0, 1], v: 0, corner: null });
      const [dx, dy] = this.clampView(R, d.tx, d.ty, d.tz);
      cam.zoom = (h.cam0.z + (d.tz - h.cam0.z) * h.k) * (1 - 0.1 * Math.sin(Math.PI * h.u));
      cam.x = h.cam0.x + (dx - h.cam0.x) * h.k;
      cam.y = h.cam0.y + (dy - h.cam0.y) * h.k;
    } else {
      cam.zoom = this.camInit ? cam.zoom + (g.tz - cam.zoom) * (1 - Math.exp(-2.5 * dt)) : g.tz;
      const [tx, ty] = this.clampView(R, g.tx, g.ty, cam.zoom);
      cam.x += (tx - cam.x) * a;
      cam.y += (ty - cam.y) * a;
    }
    this.camInit = true;
    this.trauma = Math.max(0, this.trauma - 2 * dt);
    const amp = (12 * this.trauma ** 2) / (R.base * cam.zoom);
    const t = this.t;
    cam.sx = amp * (0.6 * Math.sin(53.1 * t + 1.3) + 0.4 * Math.sin(91.7 * t + 0.4));
    cam.sy = amp * (0.6 * Math.sin(53.1 * t + 4.1) + 0.4 * Math.sin(91.7 * t + 2.2));
  }
}
