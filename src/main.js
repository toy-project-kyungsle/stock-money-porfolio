// Glue: input → Car (logic) → FX (feel) → Renderer (pixels), plus the DOM UI around the canvas.
import { SITES, OPEN_IN_NEW_TAB } from './config.js';
import { BRANCHES, BRANCH, PLAZA_R, plazaAt, scenery, buildingRect } from './world.js';
import { Car } from './car.js';
import { FX } from './fx.js';
import { Renderer } from './render2d.js';

const $ = (id) => document.getElementById(id);
const canvas = $('world'), stage = $('stage'), card = $('card'), iris = $('iris');

const load = (src) => new Promise((ok, fail) => { const i = new Image(); i.onload = () => ok(i); i.onerror = fail; i.src = src; });
const FACINGS = ['up', 'down', 'left', 'right'];
const imgs = await Promise.all(FACINGS.map((f) => load(`assets/car-${f}.png`)));
const sprites = Object.fromEntries(FACINGS.map((f, i) => [f, imgs[i]]));

const scene = scenery();
let fx;
const car = new Car((type, e) => { fx.on(type, e); onCarEvent(type, e); });
fx = new FX(car, scene);
const R = new Renderer(canvas, sprites, scene);
new ResizeObserver(() => R.resize()).observe(stage);
R.resize();

// ── UI: destination chips, hidden links, live region ──
const chips = $('chips');
chips.innerHTML = BRANCHES.map((b) => `<button class="chip" type="button" data-id="${b.id}"><b>${b.id}</b><span></span></button>`).join('');
for (const el of chips.querySelectorAll('.chip')) {
  el.querySelector('span').textContent = SITES[el.dataset.id]?.name || '';
  el.addEventListener('click', () => goTo(BRANCH[el.dataset.id]));
}
const links = document.createElement('nav');
links.className = 'sr-only';
links.setAttribute('aria-label', '웹사이트 바로가기');
for (const b of BRANCHES) {
  const site = SITES[b.id];
  if (!site?.url) continue;
  const a = document.createElement('a');
  a.href = site.url;
  a.textContent = `${b.id}. ${site.name}`;
  links.append(a);
}
document.body.append(links);
const live = document.createElement('p');
live.className = 'sr-only';
live.setAttribute('aria-live', 'polite');
document.body.append(live);
const say = (t) => { live.textContent = t; };

function goTo(b) {
  if (fx.enter) return;
  if (plazaAt(car) === b && !car.corner) { fx.on('arrive', { id: b.id }); return; }
  car.goTo(b);
  held.length = 0;
}

// ── input ──
const KEYS = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', KeyW: 'up', KeyS: 'down', KeyA: 'left', KeyD: 'right' };
const held = [];
const press = (d) => { if (fx.enter) return; if (!held.includes(d)) held.push(d); car.blockKey = null; };
const release = (d) => { const i = held.indexOf(d); if (i >= 0) held.splice(i, 1); };

addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const d = KEYS[e.code];
  if (d) { e.preventDefault(); if (!e.repeat) press(d); return; }
  // Enter goes into the building you're parked at — unless focus sits on a control that means something else
  const onControl = e.target.closest?.('button, a');
  const chipHere = onControl?.classList.contains('chip') && +onControl.dataset.id === here;
  if ((e.code === 'Enter' || e.code === 'Space' || e.code === 'NumpadEnter') && (!onControl || chipHere) && here) {
    e.preventDefault();
    enter(BRANCH[here]);
  } else if (/^Digit[1-3]$|^Numpad[1-3]$/.test(e.code)) {
    goTo(BRANCH[e.code.slice(-1)]);
  }
});
addEventListener('keyup', (e) => { const d = KEYS[e.code]; if (d) release(d); });
addEventListener('blur', () => (held.length = 0));

for (const btn of document.querySelectorAll('#pad button')) {
  const d = btn.dataset.dir;
  btn.addEventListener('pointerdown', (e) => { e.preventDefault(); btn.setPointerCapture(e.pointerId); btn.classList.add('down-now'); press(d); });
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) btn.addEventListener(ev, () => { btn.classList.remove('down-now'); release(d); });
  btn.addEventListener('contextmenu', (e) => e.preventDefault());
}

// tap/click a building (or its plaza) to drive there
let hover = null;
const pick = (e) => {
  const p = R.screenToWorld(e.offsetX, e.offsetY);
  for (const b of BRANCHES) {
    const r = buildingRect(b);
    if ((p.x > r[0] + 30 && p.x < r[2] - 30 && p.y > r[1] && p.y < r[3] + 20) || Math.hypot(p.x - b.endX, p.y - b.y) < PLAZA_R) return b;
  }
  return null;
};
canvas.addEventListener('pointermove', (e) => { hover = pick(e)?.id ?? null; canvas.classList.toggle('hot', !!hover); });
canvas.addEventListener('pointerleave', () => { hover = null; canvas.classList.remove('hot'); });
canvas.addEventListener('click', (e) => { const b = pick(e); if (b) goTo(b); });

// ── arrival card ──
let here = null, cardFor = null, cardTimer = 0;
const enterBtn = $('enterBtn');
function showCard(id) {
  const site = SITES[id] || {};
  cardFor = id;
  $('cardNum').textContent = id;
  $('cardName').textContent = site.name || `${id}번`;
  $('cardDesc').textContent = site.desc || '';
  enterBtn.href = site.url || '#';
  enterBtn.target = OPEN_IN_NEW_TAB && site.url ? '_blank' : '';
  card.classList.remove('out', 'locked');
  card.hidden = false;
}
function hideCard() {
  if (card.hidden || card.classList.contains('out')) return;
  card.classList.add('out');
  setTimeout(() => { if (card.classList.contains('out')) { card.hidden = true; cardFor = null; } }, 150);
}
enterBtn.addEventListener('click', (e) => {
  // modifier / middle clicks fall through to the real link
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1) return;
  e.preventDefault();
  if (cardFor) enter(BRANCH[cardFor]);
});

function enter(b) {
  if (fx.enter) return;
  const url = SITES[b.id]?.url;
  if (!url) {
    fx.lockDoor(b.id);
    card.classList.remove('locked');
    void card.offsetWidth;
    card.classList.add('locked');
    say('아직 준비 중이에요.');
    return;
  }
  if (OPEN_IN_NEW_TAB) { window.open(url, '_blank', 'noopener'); return; }
  held.length = 0;
  hideCard();
  fx.startEnter(b, url, () => location.assign(url));
}

// Back button: the page comes back from the cache with the iris shut — open it again.
addEventListener('pageshow', (e) => {
  if (!e.persisted) return;
  fx.enter = null;
  fx.irisK = 1;
  cardFor = null;
});

function onCarEvent(type, e) {
  if (type === 'arrive') {
    const site = SITES[e.id] || {};
    say(`${e.id}번 ${site.name || ''}에 도착했어요. Enter를 누르면 들어가요.`);
  }
}

// ── loop ──
let last = performance.now();
function frame(now) {
  const dt = Math.min(1 / 30, Math.max(0, (now - last) / 1000));
  last = now;
  if (fx.hitstop > 0) fx.hitstop -= dt;
  else {
    if (!fx.enter) car.update(dt, held[held.length - 1] || null);
    fx.update(dt, R);
  }

  const parked = !car.corner && !fx.enter ? plazaAt(car, 30) : null;
  here = parked && car.v < 60 ? parked.id : null;
  if (here && (here !== cardFor || card.classList.contains('out'))) {
    cardTimer += dt;
    if (cardTimer > 0.22 || card.hidden === false) { showCard(here); cardTimer = 0; }
  } else if (!here) {
    cardTimer = 0;
    if (!fx.enter) hideCard();
  }
  const target = car.dest && car.dest !== 'start' ? car.dest.id : here;
  for (const el of chips.children) el.classList.toggle('on', +el.dataset.id === target);

  R.insetBottom = card.hidden || card.classList.contains('out') ? 0 : card.offsetHeight + 16;
  const pose = fx.carPose();
  R.draw({
    time: fx.t, cam: fx.cam, car: pose, bfx: fx.bfx, barr: fx.barr.x, hover, here,
    puffs: fx.puffs, sparks: fx.sparks, rings: fx.rings, lines: fx.lines, skids: fx.skids, hints: fx.hintArrows(),
  });

  // iris (DOM, so it also covers the header and footer)
  if (fx.irisK > 0.001) {
    iris.hidden = false;
    const b = fx.enter?.b || BRANCH[cardFor || here || 1];
    const s = R.view.s;
    const cr = canvas.getBoundingClientRect();
    const px = cr.left + R.w / 2 + (b.endX - R.view.x) * s;
    const py = cr.top + R.h / 2 + (b.y - PLAZA_R - R.view.y) * s;
    const maxR = Math.hypot(Math.max(px, innerWidth - px), Math.max(py, innerHeight - py));
    iris.style.setProperty('--x', `${px}px`);
    iris.style.setProperty('--y', `${py}px`);
    iris.style.setProperty('--r', `${Math.max(0, (1 - fx.irisK) * maxR)}px`);
    iris.classList.toggle('fade', !fx.M);
    iris.classList.toggle('shut', fx.M && fx.irisK >= 0.999); // no leftover rim dot once fully closed
    iris.style.opacity = fx.M ? 1 : fx.irisK;
  } else if (!iris.hidden) iris.hidden = true;

  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
