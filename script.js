"use strict";

// All durations are in seconds. Both currents arrive at the heart's tip at JOIN.
const ARRIVE = 0.88;
const TRACE = 1.88;
const JOIN = ARRIVE + TRACE;
const FINISH = JOIN + 1.34;
const $ = (selector) => document.querySelector(selector);
const page = $(".page"),
  emblem = $(".emblem"),
  heart = $(".emblem img");
const replay = $(".replay"),
  motion = $(".motion");
const reduce = matchMedia("(prefers-reduced-motion: reduce)");
const stars = $("#stardust").getContext("2d");
const flow = $("#flow").getContext("2d");
const ink = $("#formation").getContext("2d");

const PI = Math.PI;
const tau = 2 * PI;
const clamp = (x) => Math.max(0, Math.min(1, x));
function smooth(x) {
  x = clamp(x);
  return x * x * (3 - 2 * x);
}
function mix(a, b, t) {
  return a + (b - a) * t;
}
let seed = 5264;
function random() {
  seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
  return seed / 4294967296;
}
const dust = Array.from({ length: 340 }, () => ({
  x: random(),
  y: (random() - 0.5) * random() ** 2,
  speed: 0.04 + random() * 0.11,
  phase: random() * tau,
  size: random() ** 3 * 1.4 + 0.32,
}));
const sparks = Array.from({ length: 110 }, () => ({
  angle: random() * tau,
  distance: 45 + random() * 205,
  life: 0.35 + random() * 0.78,
  jitter: random() - 0.5,
  size: 0.35 + random() ** 3 * 1.6,
}));

let w,
  h,
  unit,
  restY,
  bend,
  narrow,
  skyTime = 0;
let introTime = null,
  last = 0,
  frame = 0,
  paused = false,
  ready = false;

// The small glow and star textures are drawn once at high resolution.
function makeLight(isStar) {
  const sprite = document.createElement("canvas");
  sprite.width = sprite.height = 160;
  const c = sprite.getContext("2d");
  c.translate(80, 80);
  const halo = c.createRadialGradient(0, 0, 0, 0, 0, 80);
  for (const [at, color] of [
    [0, "#ffffff"],
    [0.045, "#fdf8ff"],
    [0.13, "#d1a2ffc0"],
    [0.34, "#a25dff50"],
    [0.7, "#8e32f712"],
    [1, "#7926ff00"],
  ])
    halo.addColorStop(at, color);
  c.fillStyle = halo;
  c.fillRect(-80, -80, 160, 160);
  if (isStar) {
    c.fillStyle = "#fff";
    for (let i = 0; i < 4; i++) {
      c.rotate(PI / 2);
      c.beginPath();
      c.moveTo(-5, 0);
      c.quadraticCurveTo(0, -4, 0, i % 2 ? -55 : -39);
      c.quadraticCurveTo(0, -4, 5, 0);
      c.fill();
    }
  }
  return sprite;
}
const halo = makeLight(false),
  star = makeLight(true);
function light(ctx, x, y, r, a, sprite = halo) {
  if (a <= 0 || r <= 0) return;
  ctx.globalAlpha = clamp(a);
  ctx.drawImage(sprite, x - r, y - r, 2 * r, 2 * r);
}

function sizeCanvas(ctx, ratio) {
  const dpr = Math.min(window.devicePixelRatio || 1, ratio, 3400 / Math.max(w, h));
  ctx.canvas.width = Math.ceil(w * dpr);
  ctx.canvas.height = Math.ceil(h * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
}

// Cache the crisp vector at the current display resolution. During the reveal
// we only move the clipping edges, never parse or re-render the SVG gradients.
const artwork = document.createElement("canvas");
const raster = artwork.getContext("2d");
function cacheArtwork() {
  if (!ready) return;
  artwork.width = Math.ceil(468 * unit * 2);
  artwork.height = Math.ceil(364 * unit * 2);
  raster.drawImage(heart, 0, 0, artwork.width, artwork.height);
}
function resize() {
  w = page.clientWidth;
  h = page.clientHeight;
  if (!w || !h) return;
  narrow = w < 720;
  unit = emblem.offsetWidth / 468;
  restY = emblem.offsetTop + emblem.offsetHeight / 2;
  bend = Math.min(h * 0.31, w * 0.23);
  sizeCanvas(stars, 1.6);
  sizeCanvas(flow, narrow ? 1.6 : 1.25);
  sizeCanvas(ink, 2);
  cacheArtwork();
  paintStars();
  draw();
}

// The distant stars stay fixed while the near, brighter ones ride the waves.
function paintStars() {
  seed = 1356;
  for (let i = 0; i < Math.min(950, (w * h) / 1320); i++) {
    const x = random() * w,
      y = random() * h;
    const quiet = y > h * 0.45 && y < h * 0.77 && Math.abs(x / w - 0.5) < 0.34;
    stars.globalAlpha =
      (0.16 + random() * 0.68) *
      (quiet ? 0.16 : 1) *
      Math.max(0.12, 1 - 1.5 * Math.abs(y / h - 0.42));
    stars.fillStyle = "#c4a9ff";
    stars.beginPath();
    stars.arc(x, y, 0.22 + random() ** 3 * 0.97, 0, tau);
    stars.fill();
  }
}
const constellations = [
  [0.081, 0.32, 1.2],
  [0.29, 0.22, 1.6],
  [0.379, 0.33, 1.2],
  [0.55, 0.18, 1.1],
  [0.677, 0.23, 2.1],
  [0.895, 0.294, 1.45],
  [0.786, 0.526, 1.25],
  [0.18, 0.68, 1.5],
  [0.883, 0.746, 1.1],
  [0.687, 0.833, 1.3],
  [0.33, 0.82, 1],
];

// Coordinates run from the edge (0) toward the centre (1). Two travelling
// waves give every strand a changing profile rather than sliding a still image.
function heightAt(t, side, band, clock) {
  const shift = side > 0 ? 0 : 1.36;
  const ripple = Math.sin(t * 8.25 - clock * 1.3 + shift) * 0.042;
  const arc = band
    ? 0.03 +
      0.32 * Math.cos(5.1 * t - clock * 0.73 + shift + 0.3) +
      0.12 * Math.sin(t * 3.5 + clock * 0.67)
    : 0.09 +
      0.3 * Math.sin(5.7 * t - clock * 0.93 + shift - 0.42) +
      0.145 * Math.sin(t * 3.8 + clock * 0.55 + shift);
  return (arc + ripple + (side > 0 ? 0.04 : -0.34) * (1 - t) ** 3) * bend;
}

function paintWaves(center, clock, visibility) {
  flow.clearRect(0, 0, w, h);
  flow.globalCompositeOperation = "lighter";
  for (let i = 0; i < constellations.length; i++) {
    const [x, y, size] = constellations[i];
    if (narrow && x > 0.12 && x < 0.88 && y > 0.26 && y < 0.72) continue;
    light(flow, w * x, h * y, size * 8, 0.58 + 0.27 * Math.sin(clock * 1.58 + i * 4.3), star);
  }
  const reach = w * 0.52,
    steps = narrow ? 48 : 92;
  for (const side of [1, -1]) {
    flow.save();
    if (side < 0) {
      flow.translate(w, 0);
      flow.scale(-1, 1);
    }
    const gradient = flow.createLinearGradient(0, 0, reach, 0);
    const bright = 0.36 + 0.09 * Math.sin(clock * 1.05 + side);
    gradient.addColorStop(0, "#5d1aec");
    gradient.addColorStop(bright * 0.62, "#8b3eff");
    gradient.addColorStop(bright, "#d598ff");
    gradient.addColorStop(0.63, "#8948ff");
    gradient.addColorStop(narrow ? 0.8 : 1, "#6924ff00");
    flow.strokeStyle = gradient;
    for (const band of [1, 0]) {
      const strength = visibility * (band ? 0.56 : 1) * (narrow ? 0.83 : 1);
      const y = new Float32Array(steps + 1),
        spread = new Float32Array(steps + 1);
      for (let k = 0; k <= steps; k++) {
        const t = k / steps;
        y[k] = center + heightAt(t, side, band, clock);
        spread[k] =
          bend *
          (1 - t * 0.72) *
          (band ? 0.34 : 0.57) *
          Math.cos(4.8 * t - clock * 0.83 + side * 0.6 + band);
      }
      function strand(s) {
        flow.beginPath();
        for (let k = 0; k <= steps; k++) flow.lineTo((reach * k) / steps, y[k] + s * spread[k]);
      }
      function stroke(width, alpha) {
        flow.lineWidth = width;
        flow.globalAlpha = strength * alpha;
        flow.stroke();
      }
      strand(0);
      for (const [width, alpha] of [
        [75, 0.014],
        [40, 0.022],
        [18, 0.039],
        [8, 0.074],
        [3, 0.14],
        [1, 0.88],
      ])
        stroke(Math.max(1, width * (narrow ? 0.58 : 1)), alpha);

      const count = narrow ? 11 : 16;
      for (let i = 1; i <= count; i++) {
        const f = i / count;
        strand(f ** 1.8);
        stroke(0.75, 0.24 * (1 - f) ** 1.55);
      }
      const amount = narrow ? 103 : 260;
      for (let i = 0; i < amount; i++) {
        const d = dust[i + band * 67];
        const t = (d.x + clock * d.speed * (band ? -0.6 : 0.8) + 1000) % 1;
        const k = Math.floor(t * steps);
        const py =
          mix(y[k], y[k + 1], t * steps - k) + d.y * bend * 0.6 + Math.sin(clock * 2 + d.phase) * 4;
        const fade =
          (1 - smooth((t - 0.48) / 0.42)) * (0.55 + 0.45 * Math.sin(clock * 2.65 + d.phase));
        flow.globalAlpha = fade * strength * 0.98;
        flow.fillStyle = i % 3 ? "#8d5dfc" : "#e2bcff";
        flow.fillRect(t * reach, py, d.size, d.size);
      }
      // Sweep a pinpoint and a tapering highlight along the crest.
      const t = (clock * (band ? 0.16 : 0.215) + (side > 0 ? 0.22 : 0.6) + band * 0.4) % 1;
      const a = strength * Math.sin(t * PI) ** 1.35;
      for (let k = 9; k >= 0; k--) {
        const s = t - k * 0.009;
        if (s < 0) continue;
        const px = s * reach,
          py = center + heightAt(s, side, band, clock);
        light(flow, px, py, k ? 6 : 17, a * (k ? 0.22 * (1 - k / 10) : 0.95), k ? halo : star);
      }
    }
    flow.restore();
  }
  flow.globalAlpha = 1;
}

// The CanWe SVG viewBox is 98 150 468 364. Each row follows a cross section:
// outer edge, inner edge, and the point of light travelling through the fold.
// The right route runs down, around the W and back to the same tip as the left.
const left = [
  [369, 234, 369, 290, 367, 276],
  [357, 171, 322, 267, 345, 217],
  [287, 140, 272, 245, 280, 191],
  [209, 149, 228, 265, 213, 207],
  [130, 188, 218, 289, 163, 252],
  [88, 269, 218, 323, 148, 312],
  [96, 358, 247, 365, 173, 369],
  [165, 444, 288, 392, 225, 411],
  [254, 490, 324, 421, 282, 444],
  [309, 513, 356, 449, 327, 473],
  [340, 517, 350, 498, 343, 505],
];
const right = [
  [369, 234, 369, 290, 367, 276],
  [420, 186, 412, 280, 415, 235],
  [495, 180, 442, 284, 476, 230],
  [566, 211, 461, 304, 516, 266],
  [582, 297, 445, 345, 511, 328],
  [543, 389, 442, 366, 482, 390],
  [491, 495, 466, 435, 464, 452],
  [446, 510, 457, 422, 449, 474],
  [419, 499, 478, 370, 425, 421],
  [401, 418, 417, 344, 400, 384],
  [380, 464, 359, 374, 366, 419],
  [355, 508, 305, 431, 343, 458],
  [343, 514, 330, 492, 343, 505],
];

function sample(route, f) {
  const last = route.length - 1,
    p = clamp(f) * last,
    k = Math.min(last - 1, Math.floor(p));
  const a = route[Math.max(0, k - 1)],
    b = route[k],
    c = route[k + 1],
    d = route[Math.min(last, k + 2)];
  const t = p - k;
  return b.map(
    (v, i) =>
      v +
      0.5 *
        t *
        (c[i] -
          a[i] +
          t * (2 * a[i] - 5 * v + 4 * c[i] - d[i] + t * (3 * (v - c[i]) + d[i] - a[i]))),
  );
}
const routes = [left, right].map((route) =>
  Array.from({ length: 321 }, (_, k) => sample(route, k / 320)),
);
function point(route, progress) {
  const p = clamp(progress) * 320,
    k = Math.min(Math.floor(p), 319);
  return [mix(route[k][4], route[k + 1][4], p - k), mix(route[k][5], route[k + 1][5], p - k)];
}

// Clip the real metallic artwork between the two edges as they unfurl.
function drawRibbon(progress) {
  if (progress <= 0) return;
  ink.save();
  if (progress < 0.991) {
    // Taper each edge into the moving spark, so there is no flat cut at the tip.
    // Adjacent sections share one winding direction, including at the W fold.
    const k = Math.ceil(progress * 320);
    ink.beginPath();
    for (const route of routes) {
      let ox = route[0][0],
        oy = route[0][1],
        ix = route[0][2],
        iy = route[0][3];
      for (let i = 1; i <= k; i += 3) {
        const [ax, ay, bx, by, x, y] = route[i];
        const open = smooth((k - i) / 36);
        const x1 = mix(x, ax, open),
          y1 = mix(y, ay, open);
        const x2 = mix(x, bx, open),
          y2 = mix(y, by, open);
        ink.moveTo(ox, oy);
        if ((x2 - ox) * (iy - y1) > (y2 - oy) * (ix - x1)) {
          ink.lineTo(x1, y1);
          ink.lineTo(x2, y2);
          ink.lineTo(ix, iy);
        } else {
          ink.lineTo(ix, iy);
          ink.lineTo(x2, y2);
          ink.lineTo(x1, y1);
        }
        ink.closePath();
        ox = x1;
        oy = y1;
        ix = x2;
        iy = y2;
      }
    }
    ink.clip();
  }
  ink.globalAlpha = 1;
  ink.drawImage(artwork, 98, 150, 468, 364);
  ink.restore();
}

// Two arc-shaped comet trails start outside the screen, cross at the notch,
// follow opposite lobes and meet at the bottom. All motion uses elapsed time.
function progressAt(time) {
  const p = clamp((time - ARRIVE) / TRACE);
  return 0.46 * p + 0.54 * smooth(p);
}
function cometAt(index, time) {
  if (time >= ARRIVE) return point(routes[index], progressAt(time));
  const side = index ? -1 : 1,
    p = clamp(time / ARRIVE);
  const x = mix(332 - (side * (w / 2 + 20)) / unit, 367, p + 0.12 * Math.sin(PI * p));
  const y =
    mix(332, 276, p) +
    (Math.sin(p * PI) * Math.cos(p * PI * 1.45 + (index ? 0.8 : -0.65)) * bend * 0.67) / unit;
  return [x, y];
}

function drawComet(index, time) {
  const power =
    (1 - smooth((time - JOIN) / 0.2)) * (1 - 0.35 * smooth((time - ARRIVE + 0.24) / 0.25));
  if (power <= 0) return;
  const [x, y] = cometAt(index, time);
  const zoom = Math.min(1.58, 0.72 / unit);
  ink.globalCompositeOperation = "lighter";
  const trace = clamp((time - ARRIVE + 0.08) / 0.35);
  const trail = Array.from({ length: 29 }, (_, i) => cometAt(index, time - i * 0.012));
  for (let i = 28; i > 0; i--) {
    const a = 1 - i / 29;
    const [tx, ty] = trail[i];
    ink.strokeStyle = index ? "#efc2ff" : "#c5acff";
    ink.lineWidth = (0.6 + 4 * a) * zoom;
    ink.globalAlpha = power * a * 0.68;
    ink.beginPath();
    ink.moveTo(tx, ty);
    ink.lineTo(...trail[i - 1]);
    ink.stroke();
    light(ink, tx, ty, 23 * zoom, a * 0.13 * power);
  }
  for (let i = 0; i < 66; i++) {
    const s = sparks[i + index * 31];
    const age = (s.life * 4 + time * 1.65) % 1;
    const then = time - age * 0.53;
    if (then <= 0 || then > JOIN) continue;
    const [px, py] = cometAt(index, then);
    const r = age * s.distance * 0.47 * zoom;
    const sx = px + Math.cos(s.angle) * r,
      sy = py + Math.sin(s.angle) * r + age * age * 30;
    ink.globalAlpha = (1 - age) * power;
    ink.fillStyle = i % 3 ? "#cfafff" : "#fff";
    ink.beginPath();
    ink.arc(sx, sy, s.size * zoom * (2 - age), 0, tau);
    ink.fill();
    if (i % 6 === 0) light(ink, sx, sy, 9 * zoom, (1 - age) * power, star);
  }
  light(ink, x, y, 114 * zoom, power * (0.52 + trace * 0.35));
  light(ink, x, y, 54 * zoom, power);
  light(ink, x, y, (36 + 8 * Math.sin(19 * time + index)) * zoom, power, star);
}

function drawJoin(time) {
  if (time < 0) return;
  const glow = 1 - smooth(time / 0.77);
  const z = Math.min(1.6, 0.68 / unit);
  ink.save();
  ink.translate(343, 505);
  ink.globalCompositeOperation = "lighter";
  // One soft bloom, then a dusting of sparks with different flight times.
  light(ink, 0, 0, 235 * z, glow * 0.86);
  ink.save();
  ink.scale(3, 0.34);
  light(ink, 0, 0, 122 * z, glow * 0.95);
  ink.restore();
  ink.save();
  ink.rotate(0.28 * time);
  light(ink, 0, 0, 90 * z, glow, star);
  ink.restore();
  for (const s of sparks) {
    const t = clamp(time / s.life);
    if (t >= 1) continue;
    const d = (1 - (1 - t) ** 3) * s.distance * z;
    const x = Math.cos(s.angle) * d,
      y = Math.sin(s.angle) * d * 0.78 + 70 * t * t * z;
    ink.globalAlpha = (1 - t) ** 1.1;
    ink.fillStyle = s.jitter > 0.2 ? "#efd1ff" : "#b08bff";
    ink.beginPath();
    ink.arc(x, y, s.size * z * (2 - t), 0, tau);
    ink.fill();
    if (s.size > 1.4) light(ink, x, y, 12 * z, 1 - t, star);
  }
  ink.restore();
}
function paintIntro(time, cy) {
  ink.clearRect(0, 0, w, h);
  ink.save();
  ink.translate(w / 2, cy);
  ink.scale(unit, unit);
  ink.translate(-332, -332);
  drawRibbon(progressAt(time));
  drawComet(0, time);
  drawComet(1, time);
  drawJoin(time - JOIN);
  ink.restore();
}

const copy = [
  [$("header"), 0.13],
  [$("h1"), 0.02],
  [$("main p"), 0.17],
  [$("footer"), 0.26],
];
function draw() {
  const t = introTime;
  const reveal = t === null ? 1 : smooth((t - JOIN - 0.13) / 0.92);
  const center = mix(h / 2, restY, reveal);
  paintWaves(center, skyTime, t === null ? 1 : 0.38 + 0.62 * reveal);
  if (t === null) return;
  emblem.style.transform = "translateY(" + (center - restY) + "px)";
  paintIntro(t, center);
  for (const [el, delay] of copy) {
    const amount = smooth((t - JOIN - 0.28 - delay) / 0.68);
    el.style.opacity = amount;
    el.style.transform = "translateY(" + (1 - amount) * (el.tagName === "HEADER" ? -9 : 18) + "px)";
  }
}
let restoreFocus = false;
function finish() {
  introTime = null;
  document.body.classList.remove("waiting", "drawing");
  ink.canvas.hidden = true;
  emblem.style.transform = "";
  for (const [el] of copy) {
    el.style.opacity = "";
    el.style.transform = "";
  }
  $("header").inert = false;
  if (restoreFocus && !replay.hidden) replay.focus({ preventScroll: true });
  restoreFocus = false;
}
function tick(now) {
  frame = 0;
  const dt = last ? Math.max(0, (now - last) / 1000) : 0;
  // Full refresh during formation, capped ambient motion on idle screens.
  if (introTime === null && dt > 0 && dt < 0.023) {
    frame = requestAnimationFrame(tick);
    return;
  }
  last = now;
  if (!paused) skyTime += dt;
  if (introTime !== null) {
    introTime += dt;
    if (introTime >= FINISH) finish();
  }
  draw();
  if (!paused || introTime !== null) frame = requestAnimationFrame(tick);
}
function sync() {
  cancelAnimationFrame(frame);
  last = 0;
  motion.hidden = reduce.matches;
  replay.hidden = reduce.matches || !ready;
  if (reduce.matches) finish();
  if (document.hidden) return;
  draw();
  if (!reduce.matches && (!paused || introTime !== null)) frame = requestAnimationFrame(tick);
}
function playIntro(event) {
  if (!ready || reduce.matches || introTime !== null) return;
  restoreFocus = event?.detail === 0;
  introTime = 0;
  document.body.classList.add("drawing");
  document.body.classList.remove("waiting");
  $("header").inert = true;
  ink.canvas.hidden = false;
  sync();
}
function toggleWaves() {
  paused = !paused;
  document.body.classList.toggle("paused", paused);
  motion.title = paused ? "Resume waves" : "Pause waves";
  motion.setAttribute("aria-label", motion.title);
  sync();
}
async function setup() {
  if (!stars || !flow || !ink) {
    document.body.classList.remove("waiting");
    return;
  }
  resize();
  window.addEventListener("resize", resize);
  if ("ResizeObserver" in window) {
    const observer = new ResizeObserver(resize);
    observer.observe(emblem);
    observer.observe(page);
  }
  document.addEventListener("visibilitychange", sync);
  reduce.addEventListener?.("change", sync);
  replay.addEventListener("click", playIntro);
  motion.addEventListener("click", toggleWaves);
  try {
    if (heart.decode)
      await Promise.race([heart.decode(), new Promise((resolve) => setTimeout(resolve, 1700))]);
    ready = heart.complete && !!heart.naturalWidth;
  } catch {
    ready = false;
  }
  cacheArtwork();
  if (ready && !reduce.matches) playIntro();
  else {
    finish();
    sync();
  }
}
setup().catch(finish);
