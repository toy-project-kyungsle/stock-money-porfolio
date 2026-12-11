// Rail driving controller. Logic only (world units, seconds) — no drawing, so a 3D renderer can reuse it.
// Emits events the presentation layer reacts to: start, turnStart, apex, turnEnd, pivot, uturn, bump, arrive, stop.
import { MAIN, START, isOnMain, nextWaypoint, routeTo, plazaAt } from './world.js';

export const TUNE = {
  VMAX: 520, // u/s
  ACCEL: 1500, // ×(1-0.6·s²): punchy off the line, 0→max in ~0.46 s
  BRAKE: 2600, // opposite key
  COAST: 900, // no key: ~150 u roll-out
  V_CORNER: 260, // speed cap entering a 90° corner
  CORNER_DECEL: 1800, // late, hard braking into corners
  ARRIVE_DECEL: 1400, // glide into a plaza and stop on the mark
  R: 40, // corner fillet radius
  BUMP_V: 80, // hit the barricade faster than this → bump
};

const nameOf = (d) => (d[0] < 0 ? 'left' : d[0] > 0 ? 'right' : d[1] < 0 ? 'up' : 'down');
const dist = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
const unit = (a, b) => { const d = dist(a, b) || 1; return [(b.x - a.x) / d, (b.y - a.y) / d]; };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];

export class Car {
  constructor(emit) {
    this.emit = emit;
    this.x = START.x;
    this.y = START.y;
    this.dir = [0, 1]; // facing the viewer at the start line, smiling
    this.v = 0;
    this.a = 0;
    this.corner = null;
    this.turnLock = 0;
    this.blockKey = null; // after a bump, ignore that key until it is pressed again
    this.dest = null; // autopilot: a branch, or 'start'
  }

  get facing() {
    const c = this.corner;
    if (c) return nameOf(c.u < 0.4 ? c.d1 : c.d2);
    return nameOf(this.dir);
  }
  get speed01() { return Math.max(0, this.v) / TUNE.VMAX; }

  goTo(dest) { this.dest = dest; this.blockKey = null; }

  // Fast travel (the rocket): stop where you are, then land on a building's plaza in one step.
  // The flight in between is only drawn (fx.js); the car itself never travels the road.
  halt() { this.v = 0; this.a = 0; this.dest = null; this.corner = null; }
  warp(b) {
    this.halt();
    this.x = b.endX;
    this.y = b.y;
    this.dir = [0, 1]; // climbs out facing us, smiling
    this.turnLock = 0;
    this.blockKey = null;
    this.emit('arrive', { id: b.id });
  }

  update(dt, key) {
    const T = TUNE;
    const v0 = this.v;
    if (key && key === this.blockKey) key = null;
    if (key) this.dest = null;
    const auto = !!this.dest;
    const drive = !!key || auto;
    // With no key held the car rolls on in the direction it faces.
    const k = key || (auto ? null : this.v > 1 ? nameOf(this.dir) : null);
    const plan = (p) => (auto ? routeTo(p, this.dest) : k ? nextWaypoint(p, k) : null);

    if (this.v < 0) { // rebound after a bump
      this.v = Math.min(0, this.v + T.BRAKE * dt);
      this.x += this.dir[0] * this.v * dt;
      this.y += this.dir[1] * this.v * dt;
      this.a = (this.v - v0) / dt;
      return;
    }
    if (this.turnLock > 0) this.turnLock -= dt;

    if (this.corner) {
      if (drive) this.v = Math.min(T.VMAX, this.v + T.ACCEL * 0.4 * dt);
      this.v = Math.max(this.v, this.corner.vmin); // corners are atomic: finish them
    } else {
      const p = { x: this.x, y: this.y };
      const W1 = plan(p);
      if (!W1 || dist(p, W1) < 0.01) {
        this.v = 0;
        this.a = (this.v - v0) / dt;
        return;
      }
      const hd = unit(p, W1);
      const dp = dot(hd, this.dir);
      if (dp < -0.5) {
        if (this.v > 1) { // brake before reversing
          this.v = Math.max(0, this.v - T.BRAKE * dt);
          const stop = nextWaypoint(p, nameOf(this.dir));
          const room = stop ? dist(p, stop) : 0;
          const m = Math.min(this.v * dt, room);
          this.x += this.dir[0] * m;
          this.y += this.dir[1] * m;
          this.a = (this.v - v0) / dt;
          return;
        }
        this.emit('uturn', { from: nameOf(this.dir), to: nameOf(hd) });
        this.dir = hd;
        this.turnLock = 0.12;
      } else if (dp < 0.5) {
        this.emit('pivot', { from: nameOf(this.dir), to: nameOf(hd), moving: this.v > 1 });
        this.dir = hd;
        this.v = Math.min(this.v, T.V_CORNER * 0.5);
        this.turnLock = this.v > 1 ? 0 : 0.07;
      }

      if (drive && this.turnLock <= 0) {
        if (this.v < 1) this.emit('start', { dir: this.dir });
        const s = this.v / T.VMAX;
        this.v = Math.min(T.VMAX, this.v + T.ACCEL * (1 - 0.6 * s * s) * dt);
      } else if (!drive) {
        this.v = Math.max(0, this.v - T.COAST * dt);
      }

      // look ahead: brake late and hard for the next corner or stop
      const d = dist(p, W1);
      const W2 = plan(W1);
      const turn = W2 && dist(W1, W2) > 0.01 ? dot(unit(W1, W2), hd) : null;
      if (turn === null) {
        const barricade = isOnMain(W1) && W1.y <= MAIN.top + 0.5 && !auto;
        if (!barricade) this.v = Math.min(this.v, Math.sqrt(2 * T.ARRIVE_DECEL * d));
      } else if (turn < 0.5) {
        this.v = Math.min(this.v, Math.sqrt(T.V_CORNER ** 2 + 2 * T.CORNER_DECEL * Math.max(0, d - T.R)));
      }
    }

    // integrate: spend this frame's distance, flowing through corners
    let m = this.v * dt;
    for (let i = 0; i < 5 && m > 1e-6; i++) {
      if (this.corner) { m = this.stepCorner(m); continue; }
      const p = { x: this.x, y: this.y };
      const W1 = plan(p);
      if (!W1) break;
      const d = dist(p, W1);
      const hd = unit(p, W1);
      if (d > 1e-6 && dot(hd, this.dir) < 0.5) break; // needs to turn first (next frame)
      const W2 = plan(W1);
      const turn = W2 && dist(W1, W2) > 0.01 ? dot(unit(W1, W2), hd) : null;
      if (turn !== null && turn < 0.5) {
        const r = Math.min(T.R, d);
        const entry = d - r;
        if (m < entry) { this.move(hd, m); m = 0; break; }
        this.move(hd, entry);
        m -= entry;
        const d2 = unit(W1, W2);
        if (r < 4) { // too close for a fillet: snap and pivot
          this.x = W1.x; this.y = W1.y;
          this.emit('pivot', { from: nameOf(this.dir), to: nameOf(d2), moving: true });
          this.dir = d2;
          continue;
        }
        // 0 = rolled in gently, 1 = arrived at the corner speed cap
        const intensity = Math.min(1, Math.max(0, (this.v - 120) / (T.V_CORNER - 120)));
        this.corner = {
          d1: hd, d2, r, u: 0, len: (Math.PI / 2) * r, intensity, vmin: Math.min(this.v, 200),
          cx: W1.x - hd[0] * r + d2[0] * r, cy: W1.y - hd[1] * r + d2[1] * r,
          bx: W1.x + d2[0] * r, by: W1.y + d2[1] * r,
        };
        this.emit('turnStart', { from: nameOf(hd), to: nameOf(d2), intensity, x: W1.x, y: W1.y });
        continue;
      }
      if (m < d) { this.move(hd, m); m = 0; break; }
      this.x = W1.x; this.y = W1.y;
      m -= d;
      if (turn !== null) continue; // straight on through a waypoint
      this.arriveAt(W1, key);
      break;
    }
    this.a = (this.v - v0) / dt;
  }

  move(d, m) { this.x += d[0] * m; this.y += d[1] * m; }

  stepCorner(m) {
    const c = this.corner;
    const u0 = c.u;
    c.u = Math.min(1, c.u + m / c.len);
    if (u0 < 0.5 && c.u >= 0.5) this.emit('apex', { intensity: c.intensity, d1: c.d1, d2: c.d2, x: this.x, y: this.y });
    const th = c.u * Math.PI / 2;
    this.x = c.cx + c.r * (-c.d2[0] * Math.cos(th) + c.d1[0] * Math.sin(th));
    this.y = c.cy + c.r * (-c.d2[1] * Math.cos(th) + c.d1[1] * Math.sin(th));
    const used = (c.u - u0) * c.len;
    if (c.u >= 1) {
      this.x = c.bx; this.y = c.by;
      this.dir = c.d2;
      this.corner = null;
      this.emit('turnEnd', { to: nameOf(c.d2) });
    }
    return m - used;
  }

  arriveAt(W, key) {
    const plaza = plazaAt(W, 1);
    const vIn = this.v;
    if (plaza) {
      this.v = 0;
      this.dest = null;
      this.emit('arrive', { id: plaza.id });
    } else if (isOnMain(W) && W.y <= MAIN.top + 0.5 && vIn > TUNE.BUMP_V) {
      this.emit('bump', { impact: vIn / TUNE.VMAX });
      this.v = -0.3 * vIn;
      this.blockKey = key || null;
    } else {
      this.v = 0;
      if (this.dest === 'start') this.dest = null;
      this.emit('stop', {});
    }
  }
}
