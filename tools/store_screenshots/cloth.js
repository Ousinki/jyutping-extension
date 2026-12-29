// Bookcloth and paper painters, shared by slide.html and promo.html.
// The same port as app/tools/store_screenshots/slide.html: keep the two in step.
// ── Deterministic generator: the same LCG as _BookclothPainter, so grain never changes ──
function lcg(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) & 0x7FFFFFFF;
    return s / 0x7FFFFFFF;
  };
}
const rgba = (c) => `rgba(${c[0]},${c[1]},${c[2]},${c[3] ?? 1})`;

// ── Bookcloth: a port of app/lib/ui/shared/bookcloth_surface.dart ────────────────────────
// `u` is one logical pixel in canvas pixels; sizes below are logical, like the Dart code.
function petalPath(ctx, r) {
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(r * 0.42, -r * 0.30, r * 0.94, -r * 0.24, r, r * 0.10);
  ctx.bezierCurveTo(r * 0.90, r * 0.54, r * 0.36, r * 0.52, 0, 0);
  ctx.closePath();
}

function bauhinia(ctx, w, h, e) {
  const ox = w / 2 + e.hub[0] * w / 2, oy = h / 2 + e.hub[1] * h / 2;
  const r = Math.max(h * 0.95, w * 0.46);
  const petal = (t, reach) => {
    ctx.save();
    ctx.translate(ox, oy);
    if (e.mirrored) ctx.scale(-1, 1);
    ctx.rotate((t + e.turn) * 2 * Math.PI);
    ctx.beginPath(); petalPath(ctx, r * reach); ctx.fill();
    ctx.restore();
  };
  const turns = [-0.04, 0.17, 0.39, 0.60, 0.80], reach = [1.00, 0.86, 0.96, 0.82, 0.92];
  ctx.fillStyle = rgba(e.petal);
  turns.forEach((t, i) => petal(t, reach[i]));
  ctx.fillStyle = rgba(e.glow);
  petal(0.50, 0.74); petal(0.71, 0.58);
}

function acousticArcs(ctx, w, h, e) {
  const sx = w / 2 + e.hub[0] * w / 2, sy = h / 2 + e.hub[1] * h / 2;
  const r = Math.max(h * 1.05, w * 0.52) * 0.62;
  const shifted = (t, d) => {
    const a = (t + e.turn) * 2 * Math.PI;
    return [sx + Math.cos(a) * d * r * (e.mirrored ? -1 : 1), sy + Math.sin(a) * d * r];
  };
  const ring = (c, inner, outer) => {
    ctx.beginPath();
    ctx.arc(c[0], c[1], outer, 0, 2 * Math.PI);
    ctx.arc(c[0], c[1], inner, 0, 2 * Math.PI, true);
    ctx.fill('evenodd');
  };
  ctx.fillStyle = rgba(e.petal);
  const c0 = shifted(0.10, 0.05);
  ctx.beginPath(); ctx.arc(c0[0], c0[1], r * 0.36, 0, 2 * Math.PI); ctx.fill();
  ring(shifted(0.55, 0.06), r * 0.27, r * 0.66);
  ring(shifted(0.85, 0.04), r * 0.55, r * 1.00);
  ctx.fillStyle = rgba(e.glow);
  const c1 = shifted(0.30, 0.03);
  const a0 = (0.34 + (e.mirrored ? 0.5 : 0) + e.turn * 0.25) * 2 * Math.PI, a1 = 0.36 * 2 * Math.PI;
  ctx.beginPath();
  ctx.arc(c1[0], c1[1], r * 0.83, a0, a0 + a1);
  ctx.arc(c1[0], c1[1], r * 0.76, a0 + a1, a0, true);
  ctx.closePath(); ctx.fill();
}

function bookSpines(ctx, w, h, e) {
  const x = w * (0.70 + 0.06 * Math.max(-1, Math.min(1, e.hub[0])));
  const lean = (e.turn - 0.5) * 6;
  const bookW = Math.max(w * 0.15, 44);
  const foot = [x, h * 1.1];
  const tilted = (rx, ry, rw, rh, radius, deg) => {
    ctx.save();
    ctx.translate(foot[0], foot[1]); ctx.rotate(deg * Math.PI / 180); ctx.translate(-foot[0], -foot[1]);
    ctx.beginPath(); ctx.roundRect(rx, ry, rw, rh, radius); ctx.fill();
    ctx.restore();
  };
  ctx.fillStyle = rgba(e.petal);
  tilted(x - bookW * 1.25, h * 0.10, bookW, h * 1.3, 4, -9 + lean);
  tilted(x - bookW * 0.45, -h * 0.08, bookW * 1.15, h * 1.5, 4, 7 + lean);
  ctx.fillStyle = rgba(e.glow);
  tilted(x + bookW * 1.05, h * 0.22, bookW * 0.8, h * 1.2, 3, 15 + lean);
}

const MOTIFS = { bauhinia, acousticArcs, bookSpines };

function paintCloth(canvas, pxW, pxH, u, e, motif) {
  canvas.width = pxW; canvas.height = pxH;
  const ctx = canvas.getContext('2d');
  const w = pxW / u, h = pxH / u;
  ctx.scale(u, u);
  // 1. cloth: lit top-left corner, sinking to the bottom right
  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, rgba(e.edge)); g.addColorStop(0.52, rgba(e.mid)); g.addColorStop(1, rgba(e.deep));
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  // 2–3. overprint plates
  (MOTIFS[motif] || bauhinia)(ctx, w, h, e);
  // 4. weave grain: one-logical-pixel points, a light and a dark batch
  const n = Math.round(w * h / 7);
  const next = lcg(0x51A79E13);
  const light = [], dark = [];
  for (let i = 0; i < n; i++) { light.push(next() * w, next() * h); dark.push(next() * w, next() * h); }
  const dots = (pts, color) => {
    ctx.fillStyle = color;
    for (let i = 0; i < pts.length; i += 2) ctx.fillRect(Math.floor(pts[i]), Math.floor(pts[i + 1]), 1, 1);
  };
  dots(light, rgba([...e.speck, 0.07]));
  dots(dark, rgba([...e.grainDark, e.grainDarkAlpha]));
}

// ── Ground: flat rose-stone, or archival paper with mottle and fibre flecks ───────────
function paintGround(canvas, W, H, u, kind) {
  canvas.width = W; canvas.height = H;
  if (kind !== 'paper') return;
  const ctx = canvas.getContext('2d');
  const next = lcg(0x2B5F11C7);
  // soft low-frequency cotton mottling, drawn on one layer and capped as a whole
  const layer = document.createElement('canvas'); layer.width = W; layer.height = H;
  const lc = layer.getContext('2d');
  lc.filter = `blur(${22 * u}px)`; lc.fillStyle = '#7A6060';
  for (let i = 0; i < 90; i++) {
    lc.beginPath();
    lc.ellipse(next() * W, next() * H, (30 + next() * 70) * u, (18 + next() * 40) * u, next() * Math.PI, 0, 2 * Math.PI);
    lc.fill();
  }
  ctx.globalAlpha = 0.035; ctx.drawImage(layer, 0, 0); ctx.globalAlpha = 1;
  // crisp fibre flecks, dark and light
  const n = Math.round((W / u) * (H / u) / 48);
  ctx.fillStyle = 'rgba(74,50,54,0.055)';
  for (let i = 0; i < n; i++) ctx.fillRect(Math.floor(next() * W / u) * u, Math.floor(next() * H / u) * u, u, u);
  ctx.fillStyle = 'rgba(255,255,255,0.7)';
  for (let i = 0; i < n; i++) ctx.fillRect(Math.floor(next() * W / u) * u, Math.floor(next() * H / u) * u, u, u);
}

