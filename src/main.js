// Glue: input → Car (logic) → FX (feel) → Renderer (pixels), plus the DOM UI around the canvas.
import { SITES, OPEN_IN_NEW_TAB } from './config.js';
import { BRANCHES, BRANCH, PLAZA_R, MAIN, WIDE_W, plazaAt, scenery, buildingRect, setLayout } from './world.js';
import { Car } from './car.js';
import { FX } from './fx.js';
import { Renderer } from './render2d.js';

const $ = (id) => document.getElementById(id);
const canvas = $('world'), stage = $('stage'), card = $('card'), iris = $('iris');

const load = (src) => new Promise((ok, fail) => { const i = new Image(); i.onload = () => ok(i); i.onerror = fail; i.src = src; });
const FACINGS = ['up', 'down', 'left', 'right'];
const SPRITES = [...FACINGS.map((f) => [f, `assets/car-${f}.png`]), ...FACINGS.map((f) => [`rocket-${f}`, `assets/rocket-${f}.png`])];
const imgs = await Promise.all(SPRITES.map(([, src]) => load(src)));
const sprites = Object.fromEntries(SPRITES.map(([name], i) => [name, imgs[i]]));

// Narrow screens (phones held upright) get the compact town: the full sketch is too wide to show any
// building up close. Short landscape strips keep the wide town and follow the car (render2d.js).
const layoutFor = () => {
  const r = stage.getBoundingClientRect();
  return r.width / (WIDE_W + 40) < 0.42 && r.height >= Math.min(420, r.width) ? 'compact' : 'wide';
};
setLayout(layoutFor());

const scene = scenery();
let fx;
const car = new Car((type, e) => { fx.on(type, e); onCarEvent(type, e); });
fx = new FX(car, scene);
const R = new Renderer(canvas, sprites, scene);

// Rotating the phone (or resizing the window) can switch layouts: carry the car to the same spot on the
// new map — the main road just moves, a branch stretches — and regrow the scenery.
function relayout() {
  const oldMain = MAIN.x;
  const oldEnd = Object.fromEntries(BRANCHES.map((b) => [b.id, b.endX]));
  if (!setLayout(layoutFor())) return;
  const mapX = (x, y) => {
    const b = BRANCHES.find((q) => Math.abs(q.y - y) < 0.5);
    if (!b || Math.abs(x - oldMain) < 0.5) return x - oldMain + MAIN.x;
    return MAIN.x + ((x - oldMain) / (oldEnd[b.id] - oldMain)) * (b.endX - MAIN.x);
  };
  if (car.corner) { car.x = car.corner.bx; car.y = car.corner.by; car.dir = car.corner.d2; car.corner = null; }
  car.x = mapX(car.x, car.y);
  Object.assign(scene, scenery());
  fx.relayout(mapX);
}
new ResizeObserver(() => { relayout(); R.resize(); }).observe(stage);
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
  const site = SITES[b.id] || {};
  const list = site.choices || (site.url ? [{ url: site.url }] : []);
  for (const c of list) {
    const a = document.createElement('a');
    a.href = c.url;
    if (OPEN_IN_NEW_TAB) { a.target = '_blank'; a.rel = 'noopener'; }
    a.textContent = `${b.id}. ${site.name}${c.name ? ` — ${c.name}` : ''}`;
    links.append(a);
  }
}
document.body.append(links);
const live = document.createElement('p');
live.className = 'sr-only';
live.setAttribute('aria-live', 'polite');
document.body.append(live);
const say = (t) => { live.textContent = t; };

// Picking a building (tap, number chip or number key) means "take me there": hop in a rocket
// and land on its plaza in a blink (fx.ROCKET_T). The arrow keys still drive the roads.
function goTo(b) {
  if (fx.enter || fx.hop) return;
  held.length = 0;
  if (plazaAt(car) === b && !car.corner) { fx.on('arrive', { id: b.id }); present(b.id); return; }
  dismiss();
  car.halt();
  const land = () => { car.warp(b); arriveT = 0; present(b.id); };
  if (fx.M) fx.startRocket(b, land);
  else land(); // reduced motion: just be there
}

// ── input ──
const KEYS = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', KeyW: 'up', KeyS: 'down', KeyA: 'left', KeyD: 'right' };
const held = [];
const press = (d) => { if (fx.enter || fx.hop) return; if (!held.includes(d)) held.push(d); car.blockKey = null; };
const release = (d) => { const i = held.indexOf(d); if (i >= 0) held.splice(i, 1); };

const DIGIT = new RegExp(`^(Digit|Numpad)[1-${BRANCHES.length}]$`);
addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  // while the chooser is up: ↑↓ pick, Enter goes in, Esc closes; ←→ and digits still drive away
  if (chooserFor) {
    const step = { ArrowUp: -1, KeyW: -1, ArrowDown: 1, KeyS: 1 }[e.code];
    if (step) { e.preventDefault(); select(sel + step); return; }
    if (e.code === 'Escape') { e.preventDefault(); closeChooser(true); return; }
    if ((e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Space') && !e.target.closest?.('button, a')) {
      e.preventDefault(); choose(sel); return;
    }
  }
  const d = KEYS[e.code];
  if (d) { e.preventDefault(); if (!e.repeat) press(d); return; }
  // Enter goes into the building you're parked at — unless focus sits on a control that means something else
  const onControl = e.target.closest?.('button, a');
  const chipHere = onControl?.classList.contains('chip') && +onControl.dataset.id === here;
  if ((e.code === 'Enter' || e.code === 'Space' || e.code === 'NumpadEnter') && (!onControl || chipHere) && here) {
    e.preventDefault();
    enter(BRANCH[here]);
  } else if (DIGIT.test(e.code)) {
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

// ── arrival: a building with one site goes straight in; one with several opens the chooser window ──
let here = null, shownFor = null, arriveT = 0, cardFor = null;
const enterBtn = $('enterBtn');
const direct = (id) => !!SITES[id]?.url && !SITES[id].choices?.length;
function present(id) {
  shownFor = id;
  if (SITES[id]?.choices?.length) { hideCard(); openChooser(id); }
  else if (direct(id)) { hideCard(); enter(BRANCH[id]); }
  else showCard(id); // no site yet: the card with its "준비 중" stamp
}
function dismiss() {
  shownFor = null;
  hideCard();
  closeChooser(false);
}
function showCard(id) {
  const site = SITES[id] || {};
  cardFor = id;
  $('cardNum').textContent = id;
  $('cardName').textContent = site.name || `${id}번`;
  $('cardDesc').textContent = site.desc || '';
  $('enterLabel').textContent = site.choices ? '고르기' : '들어가기';
  enterBtn.href = site.url || '#';
  enterBtn.target = OPEN_IN_NEW_TAB && site.url ? '_blank' : '';
  enterBtn.rel = OPEN_IN_NEW_TAB ? 'noopener' : '';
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
  if ((e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1) && SITES[cardFor]?.url) return;
  e.preventDefault();
  if (cardFor) enter(BRANCH[cardFor]);
});

// ── chooser ──
const chooser = $('chooser'), opts = $('opts');
let chooserFor = null, sel = 0;
function openChooser(id) {
  const site = SITES[id];
  chooserFor = id;
  $('chooserNum').textContent = id;
  $('chooserTitle').textContent = site.title || '어디로 갈까요?';
  opts.replaceChildren();
  site.choices.forEach((c, i) => {
    const a = document.createElement('a');
    a.className = 'opt';
    a.href = c.url;
    if (OPEN_IN_NEW_TAB) { a.target = '_blank'; a.rel = 'noopener'; }
    a.innerHTML = '<i aria-hidden="true"></i><span><b></b><small></small></span><em aria-hidden="true">→</em>';
    a.querySelector('i').textContent = c.name.slice(0, 1);
    a.querySelector('b').textContent = c.name;
    a.querySelector('small').textContent = c.desc || '';
    a.style.animationDelay = `${0.06 + i * 0.05}s`;
    a.addEventListener('pointerenter', () => select(i));
    a.addEventListener('focus', () => select(i));
    a.addEventListener('click', (e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1) return; // real link: new tab
      e.preventDefault();
      choose(i);
    });
    opts.append(a);
  });
  select(0);
  chooser.classList.remove('out');
  chooser.hidden = false;
  say(`${id}번 ${site.name}. ${site.choices.map((c) => c.name).join(', ')} 중에 골라요. 위아래 화살표로 고르고 Enter로 들어가요.`);
}
function closeChooser(backToCard) {
  const id = chooserFor;
  if (!id) return;
  chooserFor = null;
  chooser.classList.add('out');
  setTimeout(() => { if (chooser.classList.contains('out')) chooser.hidden = true; }, 150);
  if (backToCard && here === id) showCard(id);
}
function select(i) {
  const n = opts.children.length;
  if (!n) return;
  sel = (i + n) % n;
  [...opts.children].forEach((el, k) => el.classList.toggle('sel', k === sel));
}
function choose(i) {
  const id = chooserFor;
  const c = SITES[id]?.choices?.[i];
  if (!c) return;
  enter(BRANCH[id], c.url);
}
$('chooserClose').addEventListener('click', () => closeChooser(true));

function enter(b, url = SITES[b.id]?.url) {
  if (fx.enter) return;
  if (!url && SITES[b.id]?.choices?.length) { openChooser(b.id); hideCard(); return; }
  if (!url) {
    fx.lockDoor(b.id);
    card.classList.remove('locked');
    void card.offsetWidth;
    card.classList.add('locked');
    say('아직 준비 중이에요.');
    return;
  }
  held.length = 0;
  // Browsers only allow a new tab during a click or keypress, or a few seconds after one. Arriving by
  // rocket or by arrow keys is still inside that window; when it isn't (or pop-ups are blocked, as in
  // some in-app browsers), the site opens in this tab instead.
  if (OPEN_IN_NEW_TAB && navigator.userActivation?.isActive !== false) {
    const w = window.open(url, '_blank');
    if (w) {
      w.opener = null; // the site can't reach back into this page
      say(`${SITES[b.id]?.name || ''} — 새 탭에서 열었어요.`);
      if (!fx.M) return; // reduced motion: no cutscene, the card or chooser stays
      hideCard();
      closeChooser(false);
      // here, the car drives in and waits; it pops back out when you return to this tab
      fx.startEnter(b, url, () => { shownFor = b.id; if (!direct(b.id)) showCard(b.id); }, true);
      return;
    }
  }
  hideCard();
  closeChooser(false);
  fx.startEnter(b, url, () => location.assign(url));
}
document.addEventListener('visibilitychange', () => fx.visibility(document.hidden));

// Back button: the page comes back from the cache with the iris shut — open it again.
addEventListener('pageshow', (e) => {
  if (!e.persisted) return;
  fx.enter = null;
  fx.irisK = 1;
  // a building with several sites opens its chooser again; one with a single site must not send you straight back
  if (!direct(shownFor)) shownFor = null;
});

function onCarEvent(type, e) {
  if (type === 'arrive') {
    const site = SITES[e.id] || {};
    if (!site.choices && !site.url) say(`${e.id}번 ${site.name || ''}에 도착했어요. 아직 준비 중이에요.`);
  }
}

// ── loop ──
let last = performance.now();
function frame(now) {
  const dt = Math.min(1 / 30, Math.max(0, (now - last) / 1000));
  last = now;
  if (fx.hitstop > 0) fx.hitstop -= dt;
  else {
    if (!fx.enter && !fx.hop) car.update(dt, held[held.length - 1] || null);
    fx.update(dt, R);
  }

  const parked = !car.corner && !fx.enter && !fx.hop ? plazaAt(car, 30) : null;
  here = parked && car.v < 60 ? parked.id : null;
  if (here && here !== shownFor) {
    arriveT += dt;
    if (arriveT > 0.22) { arriveT = 0; present(here); }
  } else if (!here) {
    arriveT = 0;
    if (shownFor && !fx.enter) dismiss();
  }
  const target = fx.hop ? fx.hop.b.id : car.dest && car.dest !== 'start' ? car.dest.id : here;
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
