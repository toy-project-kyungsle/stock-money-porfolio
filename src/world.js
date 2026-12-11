// World layout + road graph. Renderer-agnostic, in world units (y grows downward).
// For a future 3D version, read (x, y) as (x, z) on the ground plane — nothing here knows about pixels.

export const WORLD = { w: 1600, h: 1690 };
export const ROAD_W = 100;
export const PLAZA_R = 82;
export const MAIN = { x: 800, top: 200, bottom: 1590, capTop: 96, capBottom: 1640 };
export const START = { x: MAIN.x, y: MAIN.bottom };

// Six destinations, alternating sides as in the sketch: odd numbers on the left, even on the right, 1 at the bottom.
// 210 between junctions leaves 420 between buildings on the same side, room for the tallest one.
export const BRANCHES = [
  { id: 1, y: 1380, dir: -1, endX: 330, kind: 'school' },
  { id: 2, y: 1170, dir: 1, endX: 1270, kind: 'office' },
  { id: 3, y: 960, dir: -1, endX: 330, kind: 'hanok' },
  { id: 4, y: 750, dir: 1, endX: 1270, kind: 'library' },
  { id: 5, y: 540, dir: -1, endX: 330, kind: 'reader' },
  { id: 6, y: 330, dir: 1, endX: 1270, kind: 'notes' },
];
export const BRANCH = Object.fromEntries(BRANCHES.map((b) => [b.id, b]));

const EPS = 0.5;
export const isOnMain = (p) => Math.abs(p.x - MAIN.x) < EPS;
export const branchAt = (p) => BRANCHES.find((b) => Math.abs(p.y - b.y) < EPS) || null;
const dirSign = (input) => (input === 'left' ? -1 : 1);

/**
 * Manual driving: where does a held arrow key lead from point p?
 * Up/down follow the main road (or first drive back to it from a branch).
 * Left/right turn into the branch here, or drive to the nearest junction that has a branch on that side.
 * Returns the next waypoint (always axis-aligned with p) or null when that way is closed.
 */
export function nextWaypoint(p, input) {
  const vertical = input === 'up' || input === 'down';
  if (isOnMain(p)) {
    if (vertical) return { x: MAIN.x, y: input === 'up' ? MAIN.top : MAIN.bottom };
    const s = dirSign(input);
    let best = null;
    for (const b of BRANCHES) {
      if (b.dir === s && (!best || Math.abs(b.y - p.y) < Math.abs(best.y - p.y))) best = b;
    }
    if (!best) return null;
    return Math.abs(best.y - p.y) < EPS ? { x: best.endX, y: best.y } : { x: MAIN.x, y: best.y };
  }
  const b = branchAt(p);
  if (!b) return null;
  if (vertical) return { x: MAIN.x, y: b.y };
  return { x: dirSign(input) === b.dir ? b.endX : MAIN.x, y: b.y };
}

/** Autopilot: next waypoint on the way to a branch's end (dest = branch object or 'start'). */
export function routeTo(p, dest) {
  if (dest === 'start') {
    if (isOnMain(p)) return { x: MAIN.x, y: START.y };
    return { x: MAIN.x, y: branchAt(p).y };
  }
  if (isOnMain(p)) {
    return Math.abs(p.y - dest.y) < EPS ? { x: dest.endX, y: dest.y } : { x: MAIN.x, y: dest.y };
  }
  const b = branchAt(p);
  return b === dest ? { x: dest.endX, y: dest.y } : { x: MAIN.x, y: b.y };
}

/** The branch whose plaza the point is parked in (within r), else null. */
export function plazaAt(p, r = 40) {
  for (const b of BRANCHES) {
    if (Math.abs(p.y - b.y) < EPS && Math.abs(p.x - b.endX) < r) return b;
  }
  return null;
}

export const POND = { x: 1290, y: MAIN.bottom - 85, rx: 160, ry: 72 };

// ── Layouts ──
// 'wide' is the sketch as drawn. 'compact' is for narrow portrait screens (phones): the branches are
// shorter, so the whole width of the town fits the screen and you see the buildings, not just road.
// Only x changes; switching mutates these objects in place, so every module keeps the same references.
const LAYOUTS = {
  wide: { w: 1600, main: 800, reach: 470, pond: [490, 160, 72] },
  compact: { w: 880, main: 440, reach: 255, pond: [262, 112, 56] },
};
export const WIDE_W = LAYOUTS.wide.w;
export let LAYOUT = 'wide';
export function setLayout(name) {
  const L = LAYOUTS[name];
  if (!L || name === LAYOUT) return false;
  LAYOUT = name;
  WORLD.w = L.w;
  MAIN.x = START.x = L.main;
  for (const b of BRANCHES) b.endX = L.main + b.dir * L.reach;
  [POND.x, POND.rx, POND.ry] = [L.main + L.pond[0], L.pond[1], L.pond[2]];
  return true;
}

// ── Scenery placement (deterministic) ─────────────────────────
export function rng(seed) {
  let s = seed % 2147483647;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

// Rects (x0,y0,x1,y1) that scenery must keep clear of.
const roadRects = () => [
  [MAIN.x - ROAD_W / 2, MAIN.capTop - 60, MAIN.x + ROAD_W / 2, MAIN.capBottom],
  ...BRANCHES.map((b) => [Math.min(MAIN.x, b.endX) - PLAZA_R, b.y - PLAZA_R, Math.max(MAIN.x, b.endX) + PLAZA_R, b.y + PLAZA_R]),
];
export const BUILDING_SIZE = { school: [240, 222], office: [244, 236], hanok: [256, 200], library: [250, 192], reader: [224, 206], notes: [190, 200] };
export const buildingRect = (b) => {
  const [w, h] = BUILDING_SIZE[b.kind];
  const base = b.y - PLAZA_R + 22;
  return [b.endX - w / 2 - 40, base - h - 40, b.endX + w / 2 + 40, base];
};
// A signpost at each junction, on the corner the car passes on the way up.
export const signFor = (b) => ({ x: MAIN.x + b.dir * 92, y: b.y + 150, b });

export function scenery() {
  const r = rng(7);
  const blocked = [
    ...roadRects(),
    ...BRANCHES.map(buildingRect),
    ...BRANCHES.map((b) => { const s = signFor(b); return [s.x - 70, s.y - 110, s.x + 70, s.y + 20]; }),
    [MAIN.x - 150, 20, MAIN.x + 150, 190], // barricade
    [MAIN.x + 40, MAIN.bottom - 60, MAIN.x + 150, MAIN.bottom + 100], // start flag
    [POND.x - 180, POND.y - 105, POND.x + 180, POND.y + 105], // pond
  ];
  const hit = (box) => blocked.some((q) => box[0] < q[2] && box[2] > q[0] && box[1] < q[3] && box[3] > q[1]);
  const trees = [];
  for (let gy = 110; gy < WORLD.h - 10; gy += 105) {
    for (let gx = 50; gx < WORLD.w - 40; gx += 115) {
      const x = gx + (r() - 0.5) * 60;
      const y = gy + (r() - 0.5) * 50;
      const kind = r() < 0.45 ? 'round' : r() < 0.6 ? 'pine' : 'bush';
      const size = 0.8 + r() * 0.45;
      const half = (kind === 'bush' ? 46 : 42) * size;
      const tall = (kind === 'bush' ? 50 : 125) * size;
      const box = [x - half, y - tall, x + half, y + 12];
      if (box[0] < 10 || box[2] > WORLD.w - 10 || box[1] < 10 || hit(box) || r() < 0.3) continue;
      trees.push({ x, y, kind, size, phase: r() * 6.28, wob: 0, wobV: 0 });
      blocked.push(box);
    }
  }
  const tufts = [];
  for (let i = 0; i < 140; i++) {
    const x = 20 + r() * (WORLD.w - 40);
    const y = 20 + r() * (WORLD.h - 40);
    if (!hit([x - 12, y - 12, x + 12, y + 4])) tufts.push({ x, y, s: 0.7 + r() * 0.6, flower: r() < 0.18 });
  }
  return { trees, tufts };
}


