// Canvas 2D presentation layer. Draws whatever state main.js hands it; owns no game logic.
// A future Three.js renderer can replace this file and keep world.js / car.js / fx.js.
import { WORLD, ROAD_W, PLAZA_R, MAIN, BRANCHES, BUILDING_SIZE, POND, signFor, LAYOUT } from './world.js';
import { SITES } from './config.js';

const INK = '#161616', PAPER = '#ffffff', BG = '#ffd23f', SHADE = '#e9b300', TUFT = '#c99a00';
const LW = 3.4, LW2 = 2.8; // ink weights, close to the sprites' own line
const FONT = 'Jua, "Apple SD Gothic Neo", "Malgun Gothic", system-ui, sans-serif';
export const CAR_H = 142; // sprite height in world units
export const AIR_Y = 50; // a flying sprite is centred this far above its ground point (before lift): where the car's middle is
// the upright rockets are slim drawings: draw them taller so the driver reads at the car's size
const SPRITE_H = { 'rocket-up': CAR_H * 1.45, 'rocket-down': CAR_H * 1.45 };
const WHEEL = 26; // wheel line below the car's road point

export class Renderer {
  constructor(canvas, sprites, scene) {
    this.c = canvas;
    this.ctx = canvas.getContext('2d');
    this.sprites = sprites;
    this.scene = scene;
    this.base = 1; // world→css px at zoom 1
    this.follow = false;
    this.view = { x: WORLD.w / 2, y: WORLD.h / 2, s: 1 };
  }

  resize() {
    const r = this.c.getBoundingClientRect();
    this.w = Math.max(1, r.width);
    this.h = Math.max(1, r.height);
    this.dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    this.c.width = Math.round(this.w * this.dpr);
    this.c.height = Math.round(this.h * this.dpr);
    // Show the whole width of the town, and if the map is taller than the screen, pan up and down with
    // the car instead of shrinking it. Portrait phones get the narrow 'compact' town (main.js picks it),
    // so this holds there too; only short landscape screens follow the car up close.
    const fw = this.w / (WORLD.w + 40), fh = this.h / (WORLD.h + 30);
    this.follow = LAYOUT === 'wide' && (fw < 0.42 || this.h < 420);
    this.base = this.follow ? 0.62 : Math.max(Math.min(fw, fh), Math.min(0.52, fw));
    this.buildStatic();
  }

  // Visible half-extent in world units at a zoom, used by the camera to clamp.
  halfView(zoom = 1) {
    const s = this.base * zoom;
    return { hw: this.w / 2 / s, hh: this.h / 2 / s };
  }

  screenToWorld(px, py) {
    const { x, y, s } = this.view;
    return { x: x + (px - this.w / 2) / s, y: y + (py - this.h / 2) / s };
  }

  // ── static ground layer: roads, plazas, pond, grass — drawn once per resize ──
  buildStatic() {
    const k = Math.min(this.base * this.dpr * 1.25, 3200 / WORLD.w);
    const g = document.createElement('canvas');
    g.width = Math.ceil(WORLD.w * k);
    g.height = Math.ceil(WORLD.h * k);
    const x = g.getContext('2d');
    x.scale(k, k);
    x.lineCap = 'round';
    x.lineJoin = 'round';

    for (const t of this.scene.tufts) drawTuft(x, t);
    drawPond(x);

    const segs = [[MAIN.x, MAIN.capTop, MAIN.x, MAIN.capBottom], ...BRANCHES.map((b) => [MAIN.x, b.y, b.endX, b.y])];
    const road = (pad, color, dx = 0, dy = 0) => {
      x.strokeStyle = x.fillStyle = color;
      x.lineWidth = ROAD_W + pad * 2;
      x.beginPath();
      for (const s of segs) { x.moveTo(s[0] + dx, s[1] + dy); x.lineTo(s[2] + dx, s[3] + dy); }
      x.stroke();
      for (const b of BRANCHES) { x.beginPath(); x.arc(b.endX + dx, b.y + dy, PLAZA_R + pad, 0, 7); x.fill(); }
    };
    road(3.5, SHADE, 7, 10);
    road(3.5, INK);
    road(0, PAPER);

    // centre dashes, broken at junctions
    x.strokeStyle = INK;
    x.lineWidth = 3;
    x.setLineDash([22, 18]);
    const gaps = BRANCHES.map((b) => b.y).sort((a, b) => a - b);
    let y0 = MAIN.capTop + 26;
    x.beginPath();
    for (const gy of [...gaps, MAIN.capBottom - 60 + ROAD_W / 2 + 18]) {
      x.moveTo(MAIN.x, y0);
      x.lineTo(MAIN.x, gy - ROAD_W / 2 - 18);
      y0 = gy + ROAD_W / 2 + 18;
    }
    for (const b of BRANCHES) {
      x.moveTo(MAIN.x + b.dir * (ROAD_W / 2 + 18), b.y);
      x.lineTo(b.endX - b.dir * (PLAZA_R + 6), b.y);
    }
    x.stroke();
    x.setLineDash([9, 9]);
    x.lineWidth = 2.4;
    for (const b of BRANCHES) { x.beginPath(); x.arc(b.endX, b.y, PLAZA_R - 22, 0, 7); x.stroke(); }
    x.setLineDash([]);

    // chequered start line
    const sq = 10, cols = Math.floor((ROAD_W - 8) / sq), left = MAIN.x - (cols * sq) / 2, top = MAIN.bottom + 30;
    for (let r = 0; r < 2; r++) for (let c = 0; c < cols; c++) {
      x.fillStyle = (r + c) % 2 ? INK : PAPER;
      x.fillRect(left + c * sq, top + r * sq, sq, sq);
    }
    x.strokeStyle = INK; x.lineWidth = 2; x.strokeRect(left, top, cols * sq, sq * 2);

    this.ground = g;
    this.groundK = k;
  }

  // ── per frame ──
  draw(st) {
    const { ctx } = this;
    const s = this.base * st.cam.zoom;
    this.view = { x: st.cam.x, y: st.cam.y, s };
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = BG;
    ctx.fillRect(0, 0, this.c.width, this.c.height);
    const d = this.dpr;
    ctx.setTransform(d * s, 0, 0, d * s, d * (this.w / 2 - (st.cam.x + st.cam.sx) * s), d * (this.h / 2 - (st.cam.y + st.cam.sy) * s));
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.drawImage(this.ground, 0, 0, WORLD.w, WORLD.h);

    // ground decals: skid marks (alpha is fine here: no outline), speed lines, shockwaves, hints
    ctx.strokeStyle = INK;
    for (const m of st.skids) {
      ctx.globalAlpha = Math.max(0, m.life) * 0.22;
      ctx.lineWidth = m.w;
      ctx.beginPath(); ctx.moveTo(m.x0, m.y0); ctx.lineTo(m.x1, m.y1); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    drawLines(ctx, st.lines.filter((l) => !l.air));
    for (const r of st.rings) {
      ctx.lineWidth = Math.max(0.01, r.w);
      ctx.beginPath(); ctx.ellipse(r.x, r.y, r.r, r.r * 0.55, 0, 0, 7); ctx.stroke();
    }
    for (const a of st.hints) drawHint(ctx, a);
    const air = st.car.pose.air; // the rocket: its shadow runs along the ground, the rest flies over everything
    if (air) this.drawCar(st.car, 'shadow');

    // depth-sorted things that stand up out of the ground
    const items = [];
    for (const t of this.scene.trees) items.push([t.y, () => drawTree(ctx, t, st.time)]);
    for (const b of BRANCHES) {
      items.push([b.y - PLAZA_R + 22, () => drawBuilding(ctx, b, st.bfx[b.id], st.time, st.hover === b.id || st.here === b.id)]);
      const sg = signFor(b);
      items.push([sg.y, () => drawSign(ctx, sg, st.time)]);
    }
    items.push([118, () => drawBarricade(ctx, st.barr)]);
    items.push([MAIN.bottom + 24, () => drawFlag(ctx, MAIN.x + 92, MAIN.bottom + 24, st.time)]);
    const carKey = st.car.y + WHEEL;
    // dust behind the car and in front of it, each batch inked as one merged cloud
    items.push([carKey - 0.01, () => drawPuffs(ctx, st.puffs.filter((p) => !p.air && p.y <= carKey))]);
    items.push([carKey + 0.01, () => drawPuffs(ctx, st.puffs.filter((p) => !p.air && p.y > carKey))]);
    if (!st.car.pose.hidden && !air) items.push([carKey, () => this.drawCar(st.car)]);
    items.sort((a, b) => a[0] - b[0]);
    for (const it of items) it[1]();

    // up in the air: speed lines, exhaust, then the rocket
    ctx.strokeStyle = INK;
    drawLines(ctx, st.lines.filter((l) => l.air));
    drawPuffs(ctx, st.puffs.filter((p) => p.air));
    if (air) this.drawCar(st.car, 'body');

    for (const p of st.sparks) drawSpark(ctx, p);
  }

  // Sprites are pre-scaled once per resize: shrinking a 400px drawing every frame aliases its thin ink.
  spriteFor(facing) {
    const k = Math.round(this.base * this.dpr * 1.15 * 100) / 100;
    if (this.spriteK !== k) {
      this.spriteK = k;
      this.scaled = {};
      for (const [name, img] of Object.entries(this.sprites)) {
        const h = Math.max(8, Math.round((SPRITE_H[name] || CAR_H) * k));
        const w = Math.round((h * img.width) / img.height);
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        const x = c.getContext('2d');
        x.imageSmoothingQuality = 'high';
        x.drawImage(img, 0, 0, w, h);
        this.scaled[name] = c;
      }
    }
    return this.scaled[facing];
  }

  // part: 'shadow', 'body' or both. A flying sprite (pose.air) turns about its middle, AIR_Y above the ground.
  drawCar(car, part) {
    const { ctx } = this;
    const img = this.spriteFor(car.facing);
    const p = car.pose;
    const h = SPRITE_H[car.facing] || CAR_H;
    const w = (h * img.width) / img.height;
    ctx.save();
    ctx.translate(car.x, car.y + WHEEL - 4);
    if (part !== 'body') {
      // the shadow stays on the ground while the body hops (or flies)
      const sh = (1 - Math.min(0.3, p.lift / 50)) * Math.min(1, Math.abs(p.sx) + 0.3);
      ctx.fillStyle = SHADE;
      ctx.beginPath();
      ctx.ellipse(p.ox * 0.5, 2 + p.oy, Math.max(4, w * 0.42 * sh), 12 * sh, 0, 0, 7);
      ctx.fill();
    }
    if (part !== 'shadow') {
      ctx.translate(p.ox, p.oy - p.lift);
      if (p.air) {
        ctx.translate(0, -(WHEEL - 4) - AIR_Y);
        ctx.rotate(p.rot);
        ctx.scale(p.sx, p.sy);
        ctx.drawImage(img, -w / 2, -h / 2, w, h);
      } else {
        ctx.rotate(p.rot);
        ctx.scale(p.sx, p.sy);
        ctx.drawImage(img, -w / 2, -h + 4, w, h);
      }
    }
    ctx.restore();
  }
}

// ── ground bits ──
function drawTuft(x, t) {
  x.save();
  x.translate(t.x, t.y);
  x.scale(t.s, t.s);
  if (t.flower) {
    x.fillStyle = PAPER; x.strokeStyle = INK; x.lineWidth = 1.6;
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * 6.283;
      x.beginPath(); x.arc(Math.cos(a) * 5, Math.sin(a) * 5, 4, 0, 7); x.fill(); x.stroke();
    }
    x.fillStyle = INK; x.beginPath(); x.arc(0, 0, 2.6, 0, 7); x.fill();
  } else {
    x.strokeStyle = TUFT; x.lineWidth = 2.6;
    x.beginPath();
    x.moveTo(-7, 0); x.lineTo(-10, -10);
    x.moveTo(0, 0); x.lineTo(0, -13);
    x.moveTo(7, 0); x.lineTo(10, -10);
    x.stroke();
  }
  x.restore();
}

function drawPond(x) {
  const { x: px, y: py, rx, ry } = POND;
  x.fillStyle = SHADE; x.beginPath(); x.ellipse(px + 7, py + 9, rx + 5, ry + 5, 0, 0, 7); x.fill();
  x.fillStyle = INK; x.beginPath(); x.ellipse(px, py, rx + 3.5, ry + 3.5, 0, 0, 7); x.fill();
  x.fillStyle = PAPER; x.beginPath(); x.ellipse(px, py, rx, ry, 0, 0, 7); x.fill();
  x.strokeStyle = INK; x.lineWidth = 2.6;
  for (const [wx, wy] of [[-80, -18], [30, -30], [-20, 22], [80, 14]]) {
    x.beginPath();
    x.moveTo(px + wx - 18, py + wy);
    x.quadraticCurveTo(px + wx - 9, py + wy - 7, px + wx, py + wy);
    x.quadraticCurveTo(px + wx + 9, py + wy + 7, px + wx + 18, py + wy);
    x.stroke();
  }
}

// ── standing things ──
function outlined(ctx, path, fill = PAPER, lw = LW) {
  ctx.save(); ctx.translate(5, 6); ctx.fillStyle = SHADE; path(); ctx.fill(); ctx.restore();
  ctx.fillStyle = fill; path(); ctx.fill();
  ctx.strokeStyle = INK; ctx.lineWidth = lw; path(); ctx.stroke();
}

function drawTree(ctx, t, time) {
  const s = t.size;
  ctx.save();
  ctx.translate(t.x, t.y);
  ctx.rotate(t.wob + Math.sin(time * 1.3 + t.phase) * 0.015);
  ctx.scale(s, s);
  if (t.kind === 'bush') {
    outlined(ctx, () => {
      ctx.beginPath();
      ctx.arc(-20, -16, 20, 0, 7); ctx.moveTo(30, -18); ctx.arc(18, -18, 22, 0, 7); ctx.moveTo(14, -36); ctx.arc(0, -30, 24, 0, 7);
    });
    ctx.fillStyle = PAPER;
    ctx.beginPath(); ctx.ellipse(-2, -10, 36, 12, 0, 0, 7); ctx.fill();
    ctx.strokeStyle = INK; ctx.lineWidth = LW2;
    ctx.beginPath(); ctx.moveTo(-38, 0); ctx.lineTo(38, 0); ctx.stroke();
  } else {
    outlined(ctx, () => { ctx.beginPath(); ctx.rect(-7, -46, 14, 46); }, PAPER, LW2);
    if (t.kind === 'round') {
      outlined(ctx, () => { ctx.beginPath(); ctx.arc(0, -82, 40, 0, 7); });
      ctx.strokeStyle = INK; ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.arc(0, -82, 24, 2.4, 3.6); ctx.stroke();
    } else {
      outlined(ctx, () => {
        ctx.beginPath();
        ctx.moveTo(0, -128); ctx.lineTo(30, -84); ctx.lineTo(18, -84); ctx.lineTo(42, -44); ctx.lineTo(-42, -44);
        ctx.lineTo(-18, -84); ctx.lineTo(-30, -84); ctx.closePath();
      });
    }
  }
  ctx.restore();
}

function drawSign(ctx, sg, time) {
  const { x, y, b } = sg;
  ctx.save();
  ctx.translate(x, y);
  outlined(ctx, () => { ctx.beginPath(); ctx.rect(-5, -78, 10, 78); }, PAPER, LW2);
  ctx.rotate(Math.sin(time * 2 + b.id) * 0.02);
  const d = b.dir, w = 96, h = 40, top = -100;
  outlined(ctx, () => {
    ctx.beginPath();
    ctx.moveTo(-d * w / 2, top); ctx.lineTo(d * (w / 2 - 18), top); ctx.lineTo(d * (w / 2 + 4), top + h / 2);
    ctx.lineTo(d * (w / 2 - 18), top + h); ctx.lineTo(-d * w / 2, top + h); ctx.closePath();
  }, PAPER, LW2);
  ctx.fillStyle = INK;
  ctx.font = `30px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(b.id), -d * 8, top + h / 2 + 2);
  ctx.restore();
}

function drawBarricade(ctx, wob = 0) {
  ctx.save();
  ctx.translate(MAIN.x, 118);
  ctx.rotate(wob * 0.5);
  for (const lx of [-58, 58]) outlined(ctx, () => { ctx.beginPath(); ctx.rect(lx - 5, -44, 10, 44); }, PAPER, LW2);
  const plank = () => { ctx.beginPath(); ctx.roundRect(-82, -62, 164, 30, 6); };
  outlined(ctx, plank);
  ctx.save(); plank(); ctx.clip();
  ctx.fillStyle = INK;
  for (let i = -100; i < 100; i += 28) { ctx.beginPath(); ctx.moveTo(i, -32); ctx.lineTo(i + 14, -32); ctx.lineTo(i + 34, -62); ctx.lineTo(i + 20, -62); ctx.fill(); }
  ctx.restore();
  ctx.strokeStyle = INK; ctx.lineWidth = LW; plank(); ctx.stroke();
  outlined(ctx, () => { ctx.beginPath(); ctx.roundRect(-52, -104, 104, 36, 10); }, PAPER, LW2);
  ctx.fillStyle = INK; ctx.font = `22px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('공사 중', 0, -85);
  ctx.restore();
}

function drawFlag(ctx, x, y, time) {
  ctx.save();
  ctx.translate(x, y);
  outlined(ctx, () => { ctx.beginPath(); ctx.rect(-4, -110, 8, 110); }, PAPER, LW2);
  const wave = (u) => Math.sin(time * 6 - u * 0.12) * 5 * (u / 60);
  const path = () => {
    ctx.beginPath();
    ctx.moveTo(4, -108);
    for (let u = 0; u <= 60; u += 10) ctx.lineTo(4 + u, -108 + wave(u));
    for (let u = 60; u >= 0; u -= 10) ctx.lineTo(4 + u, -72 + wave(u));
    ctx.closePath();
  };
  outlined(ctx, path, PAPER, LW2);
  ctx.save(); path(); ctx.clip();
  ctx.fillStyle = INK;
  for (let r = 0; r < 3; r++) for (let c = 0; c < 5; c++) if ((r + c) % 2) ctx.fillRect(4 + c * 12, -108 + r * 12 + wave(c * 12 + 6), 12, 12);
  ctx.restore();
  ctx.strokeStyle = INK; ctx.lineWidth = LW2; path(); ctx.stroke();
  ctx.restore();
}

function fitText(ctx, text, max, size) {
  let s = size;
  ctx.font = `${s}px ${FONT}`;
  while (s > 12 && ctx.measureText(text).width > max) { s -= 1; ctx.font = `${s}px ${FONT}`; }
}

// ── the buildings: drawn around their door at (0, 0), bottom centre, rising to -h ──
const win = (ctx, x, y, w, h, lit, r = 6) => outlined(ctx, () => { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); }, lit ? BG : PAPER, LW2);
const knob = (ctx, x, y) => { ctx.fillStyle = INK; ctx.beginPath(); ctx.arc(x, y, 4, 0, 7); ctx.fill(); };
function line(ctx, pts, lw = LW2) {
  ctx.strokeStyle = INK; ctx.lineWidth = lw;
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.stroke();
}

const BUILDINGS = {
  // 1 · 월부 학교 — a schoolhouse with a clock tower
  school(ctx, b, lit) {
    outlined(ctx, () => { ctx.beginPath(); ctx.rect(-34, -190, 68, 64); });
    outlined(ctx, () => { ctx.beginPath(); ctx.moveTo(-46, -186); ctx.lineTo(0, -222); ctx.lineTo(46, -186); ctx.closePath(); });
    outlined(ctx, () => { ctx.beginPath(); ctx.arc(0, -160, 17, 0, 7); }, lit ? BG : PAPER, LW2);
    line(ctx, [[0, -171], [0, -160], [9, -155]], 2.6);
    outlined(ctx, () => { ctx.beginPath(); ctx.rect(-112, -120, 224, 120); });
    outlined(ctx, () => { ctx.beginPath(); ctx.rect(-122, -134, 244, 18); });
    for (const x of [-100, -66, 40, 74]) for (const y of [-102, -56]) win(ctx, x, y, 26, 26, lit, 5);
    outlined(ctx, () => { ctx.beginPath(); ctx.roundRect(-26, -68, 52, 68, [10, 10, 0, 0]); });
    line(ctx, [[0, -68], [0, 0]], 3);
    knob(ctx, -8, -34); knob(ctx, 8, -34);
    plate(ctx, b, -124, 170);
  },

  // 2 · 시세 복덕방 — a corner estate agent: black sign, windows papered with listings, a price chart on the roof
  office(ctx, b, lit, time) {
    line(ctx, [[-30, -190], [-30, -204]]);
    line(ctx, [[30, -190], [30, -204]]);
    outlined(ctx, () => { ctx.beginPath(); ctx.roundRect(-48, -236, 96, 36, 8); });
    const w = Math.sin(time * 2.2) * 1.6;
    line(ctx, [[-36, -208], [-18, -217 + w], [-2, -212], [16, -224 - w], [31, -228]], 3);
    ctx.fillStyle = INK;
    ctx.beginPath(); ctx.moveTo(40, -230); ctx.lineTo(31, -222.5); ctx.lineTo(28.8, -232.5); ctx.closePath(); ctx.fill();
    outlined(ctx, () => { ctx.beginPath(); ctx.rect(-112, -152, 224, 152); });
    outlined(ctx, () => { ctx.beginPath(); ctx.roundRect(-122, -196, 244, 50, 8); }, INK);
    const name = SITES[b.id]?.name || '';
    fitText(ctx, name, 206, 30);
    ctx.fillStyle = BG;
    ctx.fillText(name, 0, -170);
    for (const wx of [-100, 32]) {
      win(ctx, wx, -126, 68, 96, lit, 6);
      for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
        const sx = wx + 7 + i * 29, sy = -118 + j * 42;
        ctx.fillStyle = PAPER; ctx.strokeStyle = INK; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.rect(sx, sy, 25, 34); ctx.fill(); ctx.stroke();
        line(ctx, [[sx + 5, sy + 14], [sx + 12.5, sy + 7], [sx + 20, sy + 14]], 2);
        ctx.strokeRect(sx + 8, sy + 14, 9, 7);
        line(ctx, [[sx + 5, sy + 27], [sx + 20, sy + 27]], 1.6);
      }
    }
    outlined(ctx, () => { ctx.beginPath(); ctx.rect(-24, -102, 48, 102); });
    win(ctx, -16, -92, 32, 46, lit, 4);
    line(ctx, [[-12, -30], [12, -30]], 4);
  },

  // 3 · 홍부네 집 — a thatched cottage ("홍부가 기가막혀" is a pun on 흥부가): Heungbu's gourds
  // on the straw roof and a map pin for the site visits, lattice doors and windows on a stone base
  hanok(ctx, b, lit) {
    // stone base, with a step up to the door
    outlined(ctx, () => { ctx.beginPath(); ctx.rect(-112, -20, 224, 20); });
    line(ctx, [[-70, -20], [-70, 0]], 2); line(ctx, [[-36, -20], [-36, 0]], 2); line(ctx, [[36, -20], [36, 0]], 2); line(ctx, [[70, -20], [70, 0]], 2);
    // earthen wall between wooden posts
    outlined(ctx, () => { ctx.beginPath(); ctx.rect(-98, -104, 196, 84); });
    for (const x of [-98, -38, 30, 88]) outlined(ctx, () => { ctx.beginPath(); ctx.rect(x, -104, 10, 84); }, PAPER, LW2);
    // lattice windows and the lattice door
    for (const wx of [-78, 46]) {
      win(ctx, wx, -88, 34, 34, lit, 3);
      line(ctx, [[wx + 17, -88], [wx + 17, -54]], 1.8);
      line(ctx, [[wx, -71], [wx + 34, -71]], 1.8);
    }
    outlined(ctx, () => { ctx.beginPath(); ctx.rect(-24, -92, 48, 92); }, lit ? BG : PAPER);
    ctx.strokeStyle = INK; ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (const x of [-8, 8]) { ctx.moveTo(x, -92); ctx.lineTo(x, -24); }
    for (let y = -76; y < -24; y += 16) { ctx.moveTo(-24, y); ctx.lineTo(24, y); }
    ctx.stroke();
    line(ctx, [[-24, -24], [24, -24]], 2.6);
    knob(ctx, 0, -40);
    // a round straw roof, tied down with rope
    const roof = () => {
      ctx.beginPath();
      ctx.moveTo(-132, -96);
      ctx.bezierCurveTo(-128, -150, -74, -170, 0, -170);
      ctx.bezierCurveTo(74, -170, 128, -150, 132, -96);
      ctx.quadraticCurveTo(66, -88, 0, -92);
      ctx.quadraticCurveTo(-66, -88, -132, -96);
      ctx.closePath();
    };
    outlined(ctx, roof, SHADE);
    ctx.save(); roof(); ctx.clip();
    ctx.strokeStyle = INK; ctx.lineWidth = 1.8;
    ctx.beginPath();
    for (const k of [0.3, 0.62]) { ctx.moveTo(-132, -96 - k * 46); ctx.bezierCurveTo(-90, -96 - k * 92, 90, -96 - k * 92, 132, -96 - k * 46); }
    for (const x of [-84, -42, 0, 42, 84]) { ctx.moveTo(x * 1.05, -92); ctx.quadraticCurveTo(x * 0.92, -140, x * 0.7, -175); }
    ctx.stroke();
    ctx.restore();
    // the gourds on the ridge, on a curly vine with a leaf
    line(ctx, [[-54, -166], [-30, -178], [-6, -172], [16, -180], [38, -168]], 2.4);
    outlined(ctx, () => { ctx.beginPath(); ctx.ellipse(-2, -186, 11, 7, -0.5, 0, 7); }, lit ? BG : PAPER, 2.2);
    for (const [gx, gy, r] of [[-42, -186, 25], [34, -181, 19]]) {
      outlined(ctx, () => { ctx.beginPath(); ctx.ellipse(gx, gy, r, r * 0.86, 0, 0, 7); }, PAPER, LW2);
      line(ctx, [[gx, gy - r * 0.86], [gx + 3, gy - r * 0.86 - 7]], 2.6);
      ctx.strokeStyle = INK; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(gx + r * 0.28, gy - r * 0.18, r * 0.42, -1.2, 0.1); ctx.stroke();
    }
    // the map pin: "we went to see it"
    ctx.save();
    ctx.translate(92, -150);
    ctx.rotate(0.18);
    outlined(ctx, () => { ctx.beginPath(); ctx.arc(0, -16, 13, Math.PI * 0.8, Math.PI * 0.2); ctx.lineTo(0, 6); ctx.closePath(); }, lit ? BG : INK, LW2);
    outlined(ctx, () => { ctx.beginPath(); ctx.arc(0, -17, 5, 0, 7); }, PAPER, 2);
    ctx.restore();
    plate(ctx, b, -110, 150);
  },

  // 4 · 경희대 도서관 — columns, a pediment with an open book, front steps
  library(ctx, b, lit) {
    outlined(ctx, () => { ctx.beginPath(); ctx.rect(-104, -138, 208, 114); });
    outlined(ctx, () => { ctx.beginPath(); ctx.moveTo(-124, -150); ctx.lineTo(0, -192); ctx.lineTo(124, -150); ctx.closePath(); });
    outlined(ctx, () => {
      ctx.beginPath();
      ctx.moveTo(0, -178); ctx.quadraticCurveTo(-9, -184, -18, -181); ctx.lineTo(-18, -170); ctx.quadraticCurveTo(-9, -173, 0, -167);
      ctx.quadraticCurveTo(9, -173, 18, -170); ctx.lineTo(18, -181); ctx.quadraticCurveTo(9, -184, 0, -178); ctx.closePath();
    }, lit ? BG : PAPER, 2.4);
    line(ctx, [[0, -178], [0, -167]], 2.4);
    outlined(ctx, () => { ctx.beginPath(); ctx.rect(-118, -152, 236, 18); });
    for (const cx of [-88, -60, 46, 74]) {
      outlined(ctx, () => { ctx.beginPath(); ctx.rect(cx, -132, 14, 106); }, PAPER, LW2);
      outlined(ctx, () => { ctx.beginPath(); ctx.rect(cx - 4, -136, 22, 7); }, PAPER, 2.4);
    }
    outlined(ctx, () => { ctx.beginPath(); ctx.roundRect(-24, -92, 48, 66, [24, 24, 0, 0]); }, lit ? BG : PAPER);
    line(ctx, [[0, -92], [0, -26]], 3);
    outlined(ctx, () => { ctx.beginPath(); ctx.rect(-114, -28, 228, 14); });
    outlined(ctx, () => { ctx.beginPath(); ctx.rect(-126, -14, 252, 14); });
    plate(ctx, b, -143, 200);
  },

  // 5 · 월부 서재 — a reading house roofed with a big open book, shelves in the windows
  reader(ctx, b, lit) {
    outlined(ctx, () => { ctx.beginPath(); ctx.rect(-94, -120, 188, 120); });
    const roof = () => { ctx.beginPath(); ctx.moveTo(-112, -112); ctx.lineTo(0, -198); ctx.lineTo(112, -112); ctx.closePath(); };
    outlined(ctx, roof);
    ctx.save(); roof(); ctx.clip();
    for (let i = 1; i <= 3; i++) line(ctx, [[-112 + i * 13, -112], [0, -198 + i * 15], [112 - i * 13, -112]], 1.8);
    ctx.restore();
    outlined(ctx, () => { ctx.beginPath(); ctx.moveTo(6, -190); ctx.lineTo(17, -182); ctx.lineTo(17, -158); ctx.lineTo(11.5, -164); ctx.lineTo(6, -158); ctx.closePath(); }, BG, 2.2);
    line(ctx, [[-124, -102], [0, -206], [124, -102]], 13);
    ctx.strokeStyle = lit ? PAPER : BG; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(-124, -102); ctx.lineTo(0, -206); ctx.lineTo(124, -102); ctx.stroke();
    for (const wx of [-80, 30]) {
      win(ctx, wx, -98, 50, 46, lit, 6);
      const hs = [30, 22, 34, 26, 20, 31];
      ctx.lineWidth = 1.6; ctx.strokeStyle = INK;
      for (let i = 0; i < 6; i++) {
        const bh = hs[(i + (wx > 0 ? 3 : 0)) % 6];
        ctx.fillStyle = i % 2 ? INK : PAPER;
        ctx.beginPath(); ctx.rect(wx + 4 + i * 7, -56 - bh, 6, bh); ctx.fill(); ctx.stroke();
      }
      line(ctx, [[wx + 3, -56], [wx + 47, -56]], 2.4);
    }
    outlined(ctx, () => { ctx.beginPath(); ctx.roundRect(-22, -80, 44, 80, [22, 22, 0, 0]); });
    knob(ctx, 10, -38);
    plate(ctx, b, -134, 150);
  },

  // 6 · 노트 서재 — a spiral notebook standing up, with a pencil leaning on it
  notes(ctx, b, lit) {
    outlined(ctx, () => { ctx.beginPath(); ctx.roundRect(-82, -190, 164, 190, [12, 12, 0, 0]); });
    ctx.save();
    ctx.globalAlpha = 0.28;
    ctx.beginPath();
    for (let y = -148; y < -8; y += 17) { ctx.moveTo(-70, y); ctx.lineTo(70, y); }
    ctx.strokeStyle = INK; ctx.lineWidth = 1.8; ctx.stroke();
    ctx.restore();
    ctx.setLineDash([6, 6]); line(ctx, [[-56, -168], [-56, -6]], 2); ctx.setLineDash([]);
    for (let i = 0; i < 7; i++) {
      const x = -63 + i * 21;
      ctx.fillStyle = INK; ctx.beginPath(); ctx.arc(x, -176, 3.2, 0, 7); ctx.fill();
      ctx.strokeStyle = INK; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.ellipse(x, -188, 6, 12, 0, Math.PI / 2, -Math.PI / 2, true); ctx.stroke();
    }
    win(ctx, -64, -118, 36, 30, lit, 5);
    win(ctx, 28, -118, 36, 30, lit, 5);
    outlined(ctx, () => { ctx.beginPath(); ctx.roundRect(-22, -76, 44, 76, [22, 22, 0, 0]); });
    knob(ctx, 10, -36);
    plate(ctx, b, -152, 150);
    // the pencil, in front
    ctx.save();
    ctx.translate(98, 0);
    ctx.rotate(-0.2);
    outlined(ctx, () => { ctx.beginPath(); ctx.rect(-10, -176, 20, 146); }, BG, LW2);
    line(ctx, [[-3.3, -176], [-3.3, -30]], 1.6);
    line(ctx, [[3.3, -176], [3.3, -30]], 1.6);
    outlined(ctx, () => { ctx.beginPath(); ctx.moveTo(-10, -30); ctx.lineTo(10, -30); ctx.lineTo(0, 0); ctx.closePath(); }, PAPER, LW2);
    ctx.fillStyle = INK; ctx.beginPath(); ctx.moveTo(-3.6, -10); ctx.lineTo(3.6, -10); ctx.lineTo(0, 0); ctx.closePath(); ctx.fill();
    outlined(ctx, () => { ctx.beginPath(); ctx.roundRect(-10, -196, 20, 22, [8, 8, 0, 0]); }, PAPER, LW2);
    line(ctx, [[-10, -180], [10, -180]], 2.4);
    ctx.restore();
  },
};

function drawBuilding(ctx, b, fx, time, lit) {
  const [w, h] = BUILDING_SIZE[b.kind];
  const base = b.y - PLAZA_R + 22;
  ctx.save();
  ctx.translate(b.endX + (fx?.dx || 0), base);
  ctx.scale(fx?.sx || 1, fx?.sy || 1);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  BUILDINGS[b.kind](ctx, b, lit, time);

  // big number badge, stuck on like a sticker
  ctx.save();
  ctx.translate(-w / 2 - 4, -h + 26 + (fx?.badgeY || 0));
  ctx.rotate(-0.16 + (fx?.badgeR || 0));
  ctx.scale(fx?.badgeS || 1, fx?.badgeS || 1);
  outlined(ctx, () => { ctx.beginPath(); ctx.arc(0, 0, 34, 0, 7); }, lit ? BG : PAPER, LW);
  ctx.fillStyle = INK;
  ctx.font = `48px ${FONT}`;
  ctx.fillText(String(b.id), 0, 3);
  ctx.restore();
  ctx.restore();
}

function plate(ctx, b, y, maxW) {
  const name = SITES[b.id]?.name || '';
  if (!name) return;
  fitText(ctx, name, maxW - 24, 24);
  const tw = Math.min(maxW, ctx.measureText(name).width + 28);
  outlined(ctx, () => { ctx.beginPath(); ctx.roundRect(-tw / 2, y - 18, tw, 36, 10); }, PAPER, LW2);
  ctx.fillStyle = INK;
  ctx.fillText(name, 0, y + 1);
}

// ── effects ──
function drawLines(ctx, list) {
  if (!list.length) return;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  for (const l of list) { ctx.moveTo(l.x, l.y); ctx.lineTo(l.x + l.dx * l.len, l.y + l.dy * l.len); }
  ctx.stroke();
}

function drawPuffs(ctx, list) {
  if (!list.length) return;
  ctx.fillStyle = INK;
  ctx.beginPath();
  for (const p of list) if (p.r > 0.3) { ctx.moveTo(p.x + p.r + 2.4, p.y - p.h); ctx.arc(p.x, p.y - p.h, p.r + 2.4, 0, 7); }
  ctx.fill();
  ctx.fillStyle = PAPER;
  ctx.beginPath();
  for (const p of list) if (p.r > 0.3) { ctx.moveTo(p.x + p.r, p.y - p.h); ctx.arc(p.x, p.y - p.h, p.r, 0, 7); }
  ctx.fill();
}

function drawSpark(ctx, p) {
  const k = Math.max(0, p.k ?? 0);
  if (k <= 0.01) return;
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(p.rot);
  ctx.scale(k, k);
  ctx.fillStyle = p.fill || PAPER;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const r = i % 2 ? p.r * 0.38 : p.r;
    const a = (i / 8) * 6.283;
    ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

// a chunky doodle arrow painted on the road, pointing where you can drive
function drawHint(ctx, a) {
  if (a.k <= 0.01) return;
  const ang = { right: 0, down: Math.PI / 2, left: Math.PI, up: -Math.PI / 2 }[a.d];
  ctx.save();
  ctx.translate(a.x, a.y);
  ctx.rotate(ang);
  ctx.scale(a.k, a.k);
  const path = () => {
    ctx.beginPath();
    ctx.moveTo(-16, -9); ctx.lineTo(4, -9); ctx.lineTo(4, -20); ctx.lineTo(24, 0); ctx.lineTo(4, 20); ctx.lineTo(4, 9); ctx.lineTo(-16, 9);
    ctx.closePath();
  };
  ctx.fillStyle = BG; path(); ctx.fill();
  ctx.strokeStyle = INK; ctx.lineWidth = LW2; path(); ctx.stroke();
  ctx.restore();
}
