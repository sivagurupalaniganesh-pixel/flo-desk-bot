// shared/face.js: Flo's face on its round screen (docs/FLO.md).
//
// Draws Flo's 466 × 466 round screen: two glowing eyes, a mouth and
// cheeks on black; small effects (sleep Zs, thinking dots, listening rings,
// sparkles, confetti); the goal ring round the edge; and the card that slides
// in when an order lands or a number is asked for.
//
// Every face is data: EXPRESSIONS below are numbers on a 466 px screen. The
// firmware (ESP32-S3 + LVGL, firmware/README.md) reads the same table, so the
// app on a phone and the bot on the desk look and move alike. A
// change of face is never a jump: approach() eases every number toward the
// new face (about a tenth of a second for the shape, a third for the colour).
//
// Smooth on a cheap phone: the glow is the face drawn small and stretched back
// (three half-size steps), not a canvas blur, which costs 20–40 ms a frame on
// a phone. If frames still run slow for two seconds the canvas drops to 1×
// pixels. Nothing is drawn while the tab is hidden (requestAnimationFrame).
// The whole face drifts a few pixels over minutes, so an AMOLED never burns
// the same eyes into its pixels.
//
// No imports and no DOM outside the canvas it is given; the pure parts
// (faceFor, mixFace, approach, gestureAt, zoneAt) are tested in Node by
// test/face.test.mjs.
//
// Exports:
//   SIZE                         466: the device's screen, in px
//   COLOURS                      the eye colours, [r, g, b]
//   EXPRESSIONS                  name → full face (BASE with that face's changes)
//   EXPRESSION_NAMES, GESTURES   the names set() and gesture() accept
//   faceFor(name)                a copy of one face (unknown names → neutral)
//   mixFace(a, b, t)             a face t of the way from a to b (pure)
//   approach(cur, target, dt, rate)  one eased step toward a face (pure)
//   gestureAt(name, t)           a gesture's offsets t seconds in, null when over (pure)
//   zoneAt(x, y)                 which part of the face a touch at (x, y) is on (pure)
//   createFace(canvas, opts)     → { set, base, gesture, talk, hear, look, card, ring,
//                                    current, stats, destroy }

export const SIZE = 466;

export const COLOURS = {
  white:  [233, 244, 255],
  lime:   [200, 242, 109],   // wins and progress (a sale, the goal ring)
  cyan:   [140, 226, 255],   // listening
  violet: [185, 166, 255],   // thinking
  blue:   [130, 170, 255],   // sad
  amber:  [255, 196, 107],   // worried
  rose:   [255, 150, 190],   // love
  pink:   [255, 128, 160],   // cheeks
};

// The resting face. Lengths are px on the 466 px screen; lids and mouth
// shapes are fractions; gx/gy is where the eyes look (-1..1).
const BASE = {
  eyeW: 96, eyeH: 124, eyeR: 44, gap: 164, eyeY: -26,
  lidTop: 0,      // 0..1 of the eye covered from the top
  lidTilt: 0,     // + outer corners lower (sad) · − inner corners lower (focused)
  lidBot: 0,      // 0..1 pushed up from below: the happy crescent
  heart: 0,       // 1: heart eyes (love)
  spiral: 0,      // 1: spiral eyes (dizzy)
  mouthW: 62, mouthCurve: 0.28, mouthOpen: 0, mouthY: 92, mouthX: 0,
  cheek: 0, glow: 0.55, dim: 1, roll: 0,
  gx: 0, gy: 0,
  color: COLOURS.white,
  fx: null,       // 'zzz' | 'dots' | 'listen' | 'sparkle' | 'confetti'
};

const CHANGES = {
  neutral:   {},
  happy:     { eyeH: 116, lidBot: 0.36, mouthW: 92, mouthCurve: 0.8, mouthOpen: 0.1, cheek: 0.65 },
  excited:   { eyeW: 104, eyeH: 132, eyeR: 48, lidBot: 0.44, mouthW: 112, mouthCurve: 0.95, mouthOpen: 0.6, cheek: 0.9,
               color: COLOURS.lime, glow: 0.9, fx: 'confetti' },
  proud:     { eyeH: 118, lidTop: 0.12, lidBot: 0.5, mouthW: 100, mouthCurve: 0.85, mouthOpen: 0.15, cheek: 0.85,
               color: COLOURS.lime, glow: 0.8, roll: -4, fx: 'sparkle' },
  love:      { heart: 1, eyeW: 104, mouthW: 84, mouthCurve: 0.85, mouthOpen: 0.14, cheek: 1, color: COLOURS.rose, glow: 0.85, roll: 4 },
  listening: { eyeW: 100, eyeH: 134, eyeR: 48, mouthW: 30, mouthCurve: 0.1, mouthOpen: 0.22, color: COLOURS.cyan, roll: 6, fx: 'listen' },
  thinking:  { eyeH: 108, lidTop: 0.26, lidTilt: -0.2, gx: 0.55, gy: -0.55, mouthW: 38, mouthCurve: -0.12, mouthX: 16,
               color: COLOURS.violet, fx: 'dots' },
  surprised: { eyeW: 110, eyeH: 140, eyeR: 55, mouthW: 34, mouthCurve: 0, mouthOpen: 0.95, glow: 0.75 },
  sad:       { eyeH: 104, eyeY: -16, lidTop: 0.34, lidTilt: 0.6, gy: 0.3, mouthW: 58, mouthCurve: -0.65,
               color: COLOURS.blue, glow: 0.4, roll: -3 },
  worried:   { eyeH: 120, lidTop: 0.2, lidTilt: 0.45, mouthW: 48, mouthCurve: -0.3, mouthOpen: 0.08, color: COLOURS.amber },
  caring:    { eyeH: 112, lidBot: 0.28, lidTilt: 0.2, lidTop: 0.08, mouthW: 70, mouthCurve: 0.5, cheek: 0.95, roll: 5 },
  focused:   { lidTop: 0.3, lidTilt: -0.45, mouthW: 44, mouthCurve: 0 },
  dizzy:     { spiral: 1, eyeW: 100, eyeH: 100, mouthW: 46, mouthCurve: -0.25, mouthOpen: 0.3 },
  sleepy:    { eyeH: 120, lidTop: 0.66, lidBot: 0.08, gy: 0.35, mouthW: 26, mouthCurve: 0.15, mouthOpen: 0.1,
               dim: 0.45, glow: 0.3, fx: 'zzz' },
};

export const EXPRESSIONS = Object.freeze(Object.fromEntries(
  Object.entries(CHANGES).map(([k, v]) => [k, Object.freeze({ ...BASE, ...v })])));
export const EXPRESSION_NAMES = Object.keys(EXPRESSIONS);

const GESTURE_LEN = { nod: 0.9, shake: 0.8, bounce: 0.7, wink: 0.45, blink: 0.5, giggle: 0.7, wobble: 1.4, 'look-around': 1.8 };
export const GESTURES = Object.keys(GESTURE_LEN);

const NUM_KEYS = Object.keys(BASE).filter(k => typeof BASE[k] === 'number');

export function faceFor(name) {
  const f = EXPRESSIONS[name] || EXPRESSIONS.neutral;
  return { ...f, color: [...f.color] };
}

const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export function mixFace(a, b, t) {
  const out = { ...a };
  for (const k of NUM_KEYS) out[k] = lerp(a[k], b[k], t);
  out.color = a.color.map((c, i) => lerp(c, b.color[i], t));
  out.fx = t < 0.5 ? a.fx : b.fx;
  return out;
}

// One step of easing toward `target`: shape at `rate` per second, colour at a
// third of that. Never overshoots; a dt of 0 changes nothing.
export function approach(cur, target, dt, rate = 12) {
  const k = 1 - Math.exp(-rate * Math.max(0, dt));
  const kc = 1 - Math.exp(-rate / 3 * Math.max(0, dt));
  const out = { ...cur };
  for (const key of NUM_KEYS) out[key] = lerp(cur[key], target[key], k);
  out.color = cur.color.map((c, i) => lerp(c, target.color[i], kc));
  out.fx = target.fx;
  return out;
}

// A gesture's offsets t seconds after it started: dx/dy (px), sy (vertical
// squash), rot (degrees), winkR/blink (0..1 closed), gx (look). null when over.
export function gestureAt(name, t) {
  const len = GESTURE_LEN[name];
  if (!len || !(t >= 0) || t > len) return null;
  const p = t / len;
  const fade = Math.sin(Math.PI * p);
  switch (name) {
    case 'nod': return { dy: 16 * Math.abs(Math.sin(p * Math.PI * 2)) };
    case 'shake': return { dx: 18 * Math.sin(p * Math.PI * 4) * fade };
    case 'bounce': return { dy: -26 * Math.sin(p * Math.PI), sy: 1 + 0.1 * Math.sin(p * Math.PI * 2) };
    case 'wink': return { winkR: Math.sin(p * Math.PI) };
    case 'blink': return { blink: Math.abs(Math.sin(p * Math.PI * 2)) };
    case 'giggle': return { dy: 7 * Math.sin(p * Math.PI * 9) * fade, sy: 1 + 0.04 * Math.sin(p * Math.PI * 9) };
    case 'wobble': return { rot: 9 * Math.sin(p * Math.PI * 5) * fade, dx: 8 * Math.sin(p * Math.PI * 5 + 1) * fade };
    case 'look-around': return { gx: p < 0.5 ? -0.7 * Math.sin(p * 2 * Math.PI) : 0.7 * Math.sin((p - 0.5) * 2 * Math.PI) };
    default: return null;
  }
}

// Which part of the face a touch is on, on the 466 px screen, the face at
// rest: 'eye-left' | 'eye-right' (as you look at it) | 'mouth' | 'forehead' |
// 'chin' | 'face'; null outside the round screen.
export function zoneAt(x, y) {
  const c = SIZE / 2;
  if (!Number.isFinite(x) || !Number.isFinite(y) || Math.hypot(x - c, y - c) > c) return null;
  const f = EXPRESSIONS.neutral;
  const ey = c + f.eyeY;
  for (const side of [-1, 1]) {
    const ex = c + side * f.gap / 2;
    if (Math.abs(x - ex) <= f.eyeW / 2 + 14 && Math.abs(y - ey) <= f.eyeH / 2 + 10) return side < 0 ? 'eye-left' : 'eye-right';
  }
  const my = c + f.mouthY;
  if (Math.abs(x - c) <= f.mouthW / 2 + 34 && y >= my - 28 && y <= my + 40) return 'mouth';
  if (y < ey - f.eyeH / 2 - 6) return 'forehead';
  if (y > my + 40) return 'chin';
  return 'face';
}

// ---- drawing ---------------------------------------------------------------------
const rgba = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
const FONT = '"Plus Jakarta Sans", system-ui, -apple-system, "Segoe UI", sans-serif';
const easeOut = t => 1 - Math.pow(1 - clamp(t, 0, 1), 3);

function roundRect(ctx, x, y, w, h, r) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function heartPath(ctx, x, y, s) {
  const top = y - s * 0.45;
  ctx.beginPath();
  ctx.moveTo(x, top + s * 0.25);
  ctx.bezierCurveTo(x, top, x - s / 2, top, x - s / 2, top + s * 0.27);
  ctx.bezierCurveTo(x - s / 2, top + s * 0.58, x - s * 0.1, top + s * 0.74, x, top + s * 0.92);
  ctx.bezierCurveTo(x + s * 0.1, top + s * 0.74, x + s / 2, top + s * 0.58, x + s / 2, top + s * 0.27);
  ctx.bezierCurveTo(x + s / 2, top, x, top, x, top + s * 0.25);
  ctx.closePath();
}

function drawEye(ctx, f, side, close, look, t) {
  const c = SIZE / 2;
  const scale = 1 + side * look.gx * 0.06;
  const w = f.eyeW * scale;
  const fullH = f.eyeH * scale;
  const h = Math.max(6, fullH * (1 - 0.94 * close));
  const cx = c + side * f.gap / 2 + look.gx * 30;
  const cy = c + f.eyeY + look.gy * 22;
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = '#fff';
  ctx.strokeStyle = '#fff';

  if (f.spiral > 0.5) {                      // dizzy: a turning spiral
    const R = Math.min(w, fullH) / 2 * (1 - 0.9 * close);
    const turns = 2.6, rot = t * 7 * side;
    ctx.lineWidth = 8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let a = 0; a <= turns * Math.PI * 2; a += 0.18) {
      const r = (R * a) / (turns * Math.PI * 2);
      const px = cx + Math.cos(a + rot) * r, py = cy + Math.sin(a + rot) * r;
      if (a === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.stroke();
    return;
  }
  if (f.heart > 0.5) {                       // love: beating hearts
    const s = w * 1.12 * (1 + 0.07 * Math.sin(t * 7)) * (1 - 0.8 * close);
    heartPath(ctx, cx, cy, s);
    ctx.fill();
    return;
  }

  const top = cy - h / 2, bottom = cy + h / 2;
  roundRect(ctx, cx - w / 2, top, w, h, f.eyeR * scale * Math.min(1, h / fullH + 0.3));
  ctx.fill();
  ctx.globalCompositeOperation = 'destination-out';
  if (f.lidTop > 0.01 || Math.abs(f.lidTilt) > 0.01) {
    const base = top + f.lidTop * h;
    const outerX = cx + side * (w / 2 + 8), innerX = cx - side * (w / 2 + 8);
    ctx.beginPath();
    ctx.moveTo(innerX, top - 20);
    ctx.lineTo(outerX, top - 20);
    ctx.lineTo(outerX, base + f.lidTilt * h * 0.32);
    ctx.lineTo(innerX, base - f.lidTilt * h * 0.32);
    ctx.closePath();
    ctx.fill();
  }
  if (f.lidBot > 0.01) {
    ctx.beginPath();
    ctx.ellipse(cx, bottom + w * 0.55, w * 0.9, w * 0.55 + f.lidBot * h, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalCompositeOperation = 'source-over';
}

function drawMouth(ctx, f, look, talk) {
  const c = SIZE / 2;
  const open = Math.max(f.mouthOpen, talk * 0.75);
  const halfW = (f.mouthW * (1 - talk * 0.18)) / 2;
  const mx = c + f.mouthX + look.gx * 18;
  const my = c + f.mouthY + look.gy * 12;
  const k = f.mouthCurve * 28;
  const o = open * 46;
  ctx.lineWidth = 9;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#fff';
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.moveTo(mx - halfW, my);
  ctx.quadraticCurveTo(mx, my + 2 * k, mx + halfW, my);
  if (o > 1.5) {
    ctx.quadraticCurveTo(mx, my + 2 * k + 2 * o, mx - halfW, my);
    ctx.closePath();
    ctx.fill();
  }
  ctx.stroke();
}

function star(ctx, x, y, r) {
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4, rr = i % 2 ? r * 0.28 : r;
    ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  ctx.closePath();
  ctx.fill();
}

// ---- the face ------------------------------------------------------------------------
// opts.reducedMotion: no bob, no confetti, gestures at a third.
// opts.formatAmount(n): the card's big number (default ₹ with Indian grouping).
export function createFace(canvas, { reducedMotion = false, formatAmount = null } = {}) {
  const S = SIZE, C = S / 2;
  const ctx = canvas.getContext('2d', { alpha: false });
  const mk = () => document.createElement('canvas');
  const layer = mk(), half = mk(), quarter = mk(), eighth = mk();
  const lctx = layer.getContext('2d');
  const money = formatAmount || (n => '₹' + Math.round(n).toLocaleString('en-IN'));

  let dpr = 1, lowPower = false;
  function fit() {
    dpr = lowPower ? 1 : Math.min(2, window.devicePixelRatio || 1);
    const px = Math.round(S * dpr);
    if (canvas.width === px && layer.width === px) return;
    for (const [cv, d] of [[canvas, 1], [layer, 1], [half, 2], [quarter, 4], [eighth, 8]]) {
      cv.width = Math.max(1, Math.round(px / d));
      cv.height = cv.width;
    }
  }
  fit();

  let baseName = 'neutral', name = 'neutral', holdUntil = 0;
  let cur = faceFor('neutral'), target = faceFor('neutral');
  let talkLevel = 0, talkShown = 0, hearLevel = 0;
  let gestures = [];              // { name, at }
  let lookAt = null;              // { gx, gy, until }
  let idleGaze = { gx: 0, gy: 0 }, idleGoal = { gx: 0, gy: 0 }, nextGlance = 0;
  let blinkAt = -1, nextBlink = 0;
  let particles = [];
  let cardState = null;           // { spec, at, until, shown (0..1) }
  let ringGoal = null, ringShown = 0, ringColour = COLOURS.lime;
  let raf = 0, last = 0;
  const t0 = performance.now() / 1000;
  let slowFrames = 0, frameMs = 16.7, frames = 0;

  function set(next, { hold = 0 } = {}) {
    if (!EXPRESSIONS[next]) next = 'neutral';
    const now = performance.now();
    if (next !== name && EXPRESSIONS[next].fx === 'confetti' && !reducedMotion) burst();
    name = next;
    target = faceFor(next);
    holdUntil = hold > 0 ? now + hold : 0;
  }
  function base(next) {
    baseName = EXPRESSIONS[next] ? next : 'neutral';
    if (!holdUntil) set(baseName);
  }
  function gesture(g) { if (GESTURE_LEN[g]) gestures.push({ name: g, at: performance.now() / 1000 }); }
  function talk(level) { talkLevel = clamp(level || 0, 0, 1); }
  function hear(level) { hearLevel = clamp(level || 0, 0, 1); }
  function look(gx, gy, ms = 1500) { lookAt = { gx: clamp(gx, -1, 1), gy: clamp(gy, -1, 1), until: performance.now() + ms }; }
  function card(spec) {
    const now = performance.now();
    if (!spec) { if (cardState) cardState.until = Math.min(cardState.until, now); return; }
    cardState = { spec, at: now, until: now + (spec.ms || 6500), shown: cardState?.shown || 0 };
  }
  function ring(p, colour) {
    ringGoal = Number.isFinite(p) ? Math.max(0, p) : null;
    if (colour) ringColour = colour;
  }

  function burst() {
    const cols = [COLOURS.lime, COLOURS.white, COLOURS.cyan, COLOURS.pink, COLOURS.amber];
    for (let i = 0; i < 46; i++) {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.3;
      const v = 260 + Math.random() * 260;
      particles.push({ x: C, y: C + 40, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1.6 + Math.random() * 0.6,
        age: 0, c: cols[i % cols.length], r: 4 + Math.random() * 5, spin: Math.random() * 6 });
    }
  }

  function frame(ms) {
    raf = requestAnimationFrame(frame);
    const now = ms / 1000;
    const real = last ? now - last : 0.016;
    const dt = Math.min(0.05, real);
    last = now;
    const t = now - t0;

    // Slow device: two seconds of frames over 24 ms → draw at 1× pixels.
    frames++;
    frameMs = frameMs * 0.95 + real * 1000 * 0.05;
    if (!lowPower && frames > 60) {
      slowFrames = frameMs > 24 ? slowFrames + 1 : 0;
      if (slowFrames > 120) { lowPower = true; fit(); }
    }

    if (holdUntil && ms > holdUntil) { holdUntil = 0; set(baseName); }

    talkShown += (talkLevel - talkShown) * Math.min(1, dt * 22);
    cur = approach(cur, target, dt, 12);

    // Blinks every 2–6 s, sometimes twice; slower when sleepy.
    if (!nextBlink) nextBlink = now + 1.5;
    if (now > nextBlink) {
      blinkAt = now;
      const sleepy = name === 'sleepy';
      nextBlink = now + (sleepy ? 4 : 2.2) + Math.random() * (sleepy ? 4 : 3.8);
      if (Math.random() < 0.15) gestures.push({ name: 'blink', at: now });
    }
    let close = 0;
    const bt = now - blinkAt;
    if (bt >= 0 && bt < 0.2) close = Math.sin((bt / 0.2) * Math.PI);

    // Idle glances.
    if (now > nextGlance) {
      nextGlance = now + 1.2 + Math.random() * 2.6;
      idleGoal = Math.random() < 0.35 ? { gx: 0, gy: 0 } : { gx: (Math.random() - 0.5) * 0.7, gy: (Math.random() - 0.5) * 0.4 };
    }
    const g = Math.min(1, dt * 7);
    idleGaze = { gx: lerp(idleGaze.gx, idleGoal.gx, g), gy: lerp(idleGaze.gy, idleGoal.gy, g) };

    // Gestures add up.
    const off = { dx: 0, dy: 0, sy: 1, rot: 0, winkR: 0, blink: 0, gx: 0 };
    const k = reducedMotion ? 0.33 : 1;
    gestures = gestures.filter(ge => {
      const o = gestureAt(ge.name, now - ge.at);
      if (!o) return false;
      off.dx += (o.dx || 0) * k; off.dy += (o.dy || 0) * k; off.rot += (o.rot || 0) * k;
      off.sy *= 1 + ((o.sy || 1) - 1) * k;
      off.winkR = Math.max(off.winkR, o.winkR || 0);
      off.blink = Math.max(off.blink, o.blink || 0);
      off.gx += o.gx || 0;
      return true;
    });
    close = Math.max(close, off.blink);

    const steady = Math.abs(cur.gx) + Math.abs(cur.gy) > 0.3;   // a face that looks somewhere on purpose
    let lk = { gx: cur.gx + (steady ? 0 : idleGaze.gx) + off.gx, gy: cur.gy + (steady ? 0 : idleGaze.gy) };
    if (lookAt) {
      if (ms > lookAt.until) lookAt = null;
      else lk = { gx: lookAt.gx, gy: lookAt.gy };
    }

    // The card: the face moves up and shrinks while it shows.
    let cardK = 0;
    if (cardState) {
      const want = ms < cardState.until ? 1 : 0;
      cardState.shown += (want - cardState.shown) * Math.min(1, dt * 7);
      cardK = cardState.shown;
      if (!want && cardState.shown < 0.01) cardState = null;
    }
    const fs = lerp(1, 0.56, easeOut(cardK));
    const fdy = lerp(0, -118, easeOut(cardK));

    const bob = reducedMotion ? 0 : Math.sin(t * 1.7) * 3 * (name === 'sleepy' ? 0.5 : 1);
    // Burn-in guard: the face wanders a few pixels over minutes.
    const shiftX = Math.sin(t / 97) * 4, shiftY = Math.cos(t / 131) * 3;
    const ox = C + off.dx + shiftX, oy = C + fdy + off.dy + bob + shiftY;

    // ---- paint: the face in white on its own layer ----
    fit();
    lctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    lctx.clearRect(0, 0, S, S);
    lctx.save();
    lctx.translate(ox, oy);
    lctx.rotate(((cur.roll + off.rot) * Math.PI) / 180);
    lctx.scale(fs, fs * off.sy);
    lctx.translate(-C, -C);
    drawEye(lctx, cur, -1, close, lk, t);
    drawEye(lctx, cur, 1, Math.max(close, off.winkR), lk, t);
    drawMouth(lctx, cur, lk, talkShown);
    lctx.restore();
    // …tinted to the eye colour.
    lctx.setTransform(1, 0, 0, 1, 0, 0);
    lctx.globalCompositeOperation = 'source-in';
    lctx.fillStyle = rgba(cur.color, cur.dim);
    lctx.fillRect(0, 0, layer.width, layer.height);
    lctx.globalCompositeOperation = 'source-over';

    // The glow: the layer halved three times, stretched back, added on black.
    for (const [src, dst] of [[layer, half], [half, quarter], [quarter, eighth]]) {
      const d = dst.getContext('2d');
      d.clearRect(0, 0, dst.width, dst.height);
      d.drawImage(src, 0, 0, dst.width, dst.height);
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = clamp(0.35 + 0.65 * cur.glow, 0, 1);
    ctx.drawImage(eighth, 0, 0, canvas.width, canvas.height);
    ctx.globalAlpha = clamp(0.25 + 0.5 * cur.glow, 0, 1);
    ctx.drawImage(quarter, 0, 0, canvas.width, canvas.height);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(layer, 0, 0);

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (cur.cheek > 0.02) {
      for (const side of [-1, 1]) {
        const x = ox + side * (cur.gap / 2 + 36) * fs;
        const y = oy + (cur.eyeY + cur.eyeH / 2 + 20) * fs;
        const r = 34 * fs;
        const gr = ctx.createRadialGradient(x, y, 0, x, y, r);
        gr.addColorStop(0, rgba(COLOURS.pink, 0.55 * cur.cheek * cur.dim));
        gr.addColorStop(1, rgba(COLOURS.pink, 0));
        ctx.fillStyle = gr;
        ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
      }
    }
    drawRing(dt, t);
    drawFx(t, dt, ox, oy, fs);
    if (cardState) drawCard(cardState, ms, cardK);
  }

  function drawRing(dt, t) {
    const want = ringGoal == null ? 0 : Math.min(1, ringGoal);
    ringShown += (want - ringShown) * Math.min(1, dt * 3);
    if (ringGoal == null && ringShown < 0.002) return;
    const r = C - 7, a0 = -Math.PI / 2;
    ctx.lineCap = 'round';
    ctx.lineWidth = 5;
    ctx.strokeStyle = 'rgba(255,255,255,0.07)';
    ctx.beginPath(); ctx.arc(C, C, r, 0, Math.PI * 2); ctx.stroke();
    if (ringShown > 0.004) {
      const done = ringGoal != null && ringGoal >= 1;
      const pulse = done && !reducedMotion ? 0.75 + 0.25 * Math.sin(t * 3) : 1;
      ctx.strokeStyle = rgba(ringColour, 0.22 * pulse * cur.dim);
      ctx.lineWidth = 12;
      ctx.beginPath(); ctx.arc(C, C, r, a0, a0 + ringShown * Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = rgba(ringColour, 0.95 * pulse * Math.max(0.5, cur.dim));
      ctx.lineWidth = 5;
      ctx.beginPath(); ctx.arc(C, C, r, a0, a0 + ringShown * Math.PI * 2); ctx.stroke();
    }
  }

  function drawFx(t, dt, ox, oy, fs) {
    const c = cur.color;
    const fx = cur.fx;
    if (fx === 'zzz') {
      for (let i = 0; i < 3; i++) {
        const p = ((t * 0.35 + i / 3) % 1);
        ctx.fillStyle = rgba(c, 0.6 * Math.sin(p * Math.PI) * cur.dim + 0.05);
        ctx.font = `800 ${18 + p * 16}px ${FONT}`;
        ctx.fillText('z', ox + (95 + p * 60) * fs, oy + (-80 - p * 90) * fs);
      }
    } else if (fx === 'dots') {
      for (let i = 0; i < 3; i++) {
        const a = Math.max(0, Math.sin(t * 5 - i * 0.7));
        ctx.fillStyle = rgba(c, 0.35 + 0.6 * a);
        ctx.beginPath();
        ctx.arc(ox + (118 + i * 26) * fs, oy + (-120 - i * 16 - a * 6) * fs, (6 + i * 2) * fs, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (fx === 'listen') {
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      for (let i = 0; i < 3; i++) {
        const p = ((t * 0.8 + i / 3) % 1);
        const r = Math.min(214, 150 + p * 60 + hearLevel * 40);
        ctx.strokeStyle = rgba(c, (1 - p) * (0.18 + hearLevel * 0.55));
        ctx.beginPath();
        ctx.arc(C, C, r, Math.PI * 0.2, Math.PI * 0.8);
        ctx.stroke();
      }
    } else if (fx === 'sparkle') {
      ctx.fillStyle = rgba(c, 0.9);
      const spots = [[-150, -120], [160, -100], [-170, 40], [150, 70], [0, -170]];
      spots.forEach(([x, y], i) => {
        const a = Math.max(0, Math.sin(t * 3 + i * 1.7));
        if (a > 0.05) star(ctx, ox + x * fs, oy + y * fs, (6 + 10 * a) * fs);
      });
    }
    if (particles.length) {
      particles = particles.filter(p => (p.age += dt) < p.life);
      for (const p of particles) {
        p.vy += 520 * dt; p.vx *= 0.99;
        p.x += p.vx * dt; p.y += p.vy * dt;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.spin * p.age);
        ctx.fillStyle = rgba(p.c, 1 - p.age / p.life);
        ctx.fillRect(-p.r / 2, -p.r, p.r, p.r * 2);
        ctx.restore();
      }
    }
  }

  // The card under the face. spec: { kicker, kickerColor, amount, amountText,
  // title, titleSize, rows: [{ label, value, colour }], line, line2, ms }.
  function drawCard(cs, ms, k) {
    const { spec } = cs;
    const p = (ms - cs.at) / 1000;
    const rise = (1 - easeOut(k)) * 40;
    ctx.save();
    ctx.globalAlpha = Math.min(1, k * 1.4);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    const kicker = String(spec.kicker || '').toUpperCase();
    if (kicker) {
      ctx.font = `750 17px ${FONT}`;
      const tw = ctx.measureText(kicker).width + kicker.length * 1.6;
      const kc = spec.kickerColor || COLOURS.lime;
      const y = C + 14 + rise;
      ctx.fillStyle = rgba(kc, 0.18);
      roundRect(ctx, C - tw / 2 - 16, y - 20, tw + 32, 32, 16);
      ctx.fill();
      ctx.fillStyle = rgba(kc, 1);
      if ('letterSpacing' in ctx) ctx.letterSpacing = '1.6px';
      ctx.fillText(kicker, C, y + 2);
      if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
    }
    let y = C + 92;
    if (spec.amount != null) {
      const counted = reducedMotion || p > 1.1;   // counts up for a second; reduced motion shows it at once
      const shown = counted ? spec.amount : spec.amount * easeOut(p / 1.1);
      ctx.font = `800 ${spec.amountSize || 70}px ${FONT}`;
      ctx.fillStyle = '#fff';
      ctx.shadowColor = rgba(COLOURS.lime, 0.45);
      ctx.shadowBlur = 18;
      ctx.fillText(spec.amountText && counted ? spec.amountText : money(shown), C, y + rise);
      ctx.shadowBlur = 0;
    } else if (spec.title) {
      ctx.font = `800 ${spec.titleSize || 44}px ${FONT}`;
      ctx.fillStyle = '#fff';
      ctx.fillText(spec.title, C, y - 6 + rise);
    } else if (Array.isArray(spec.rows) && spec.rows.length) {
      y = C + 56;
      ctx.font = `700 22px ${FONT}`;
      spec.rows.slice(0, 3).forEach((row, i) => {
        const ry = y + i * 34 + rise;
        ctx.textAlign = 'left';
        ctx.fillStyle = rgba(row.colour || COLOURS.white, 1);
        ctx.beginPath(); ctx.arc(C - 128, ry - 7, 6, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.86)';
        ctx.fillText(String(row.label), C - 112, ry);
        ctx.textAlign = 'right';
        ctx.fillStyle = '#fff';
        ctx.fillText(String(row.value), C + 134, ry);
      });
      ctx.textAlign = 'center';
      y = C + 56 + Math.min(3, spec.rows.length) * 34 - 4;
    }
    if (spec.line) {
      ctx.font = `650 21px ${FONT}`;
      ctx.fillStyle = 'rgba(255,255,255,0.72)';
      ctx.fillText(spec.line, C, Math.max(C + 138, y + 30) + rise);
    }
    if (spec.line2) {
      ctx.font = `600 17px ${FONT}`;
      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      ctx.fillText(spec.line2, C, Math.max(C + 168, y + 60) + rise);
    }
    ctx.restore();
  }

  raf = requestAnimationFrame(frame);

  return {
    set, base, gesture, talk, hear, look, card, ring,
    current: () => name,
    stats: () => ({ fps: Math.round(1000 / Math.max(1, frameMs)), lowPower, dpr }),
    destroy() { cancelAnimationFrame(raf); },
  };
}
