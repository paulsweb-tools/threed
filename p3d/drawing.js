/*
 * Pauls 3D – drawing derivation (technical drawings from the exact shapes + feature data)
 * Views per ISO 5456-2 (first-angle projection, method 1), line types ISO 128-2,
 * dimensioning ISO 129-1 (simplified), sheets ISO 5457, scales ISO 5455, title block ISO 7200.
 * Output: sheet primitives in mm (origin bottom-left, y up) → SVG, PDF, DXF.
 * SPDX-License-Identifier: MPL-2.0
 */
(function (root) {
'use strict';
const K = root.PW3D_K || (typeof require !== 'undefined' ? require('./kernel.js') : null);
const { dot, cross, norm, sub, add, mulS, len } = K.vec;
const D = {};

D.SHEETS = { A4: [297, 210], A3: [420, 297], A2: [594, 420] };
D.SCALES = [[10, 1], [5, 1], [2, 1], [1, 1], [1, 2], [1, 5], [1, 10], [1, 20], [1, 50], [1, 100]];
const LW = { wide: 0.5, narrow: 0.25, frame: 0.7 };
const TXT = { dim: 3.5, small: 2.5, title: 7, field: 3.5, label: 1.8 };

D.VIEWS = {
  front: { d: [0, 1, 0], up: [0, 0, 1], label: 'Vorderansicht' },
  top: { d: [0, 0, -1], up: [0, 1, 0], label: 'Draufsicht' },
  left: { d: [1, 0, 0], up: [0, 0, 1], label: 'Seitenansicht von links' },
  iso: { d: norm([-1, 1, -1]), up: [0, 0, 1], label: 'Isometrie' },
};
function basis(v) {
  const r = norm(cross(v.d, v.up));
  const u = cross(r, v.d);
  return { r, u, d: v.d };
}

// ───────────────────── hidden line removal (exact, OpenCascade HLR) ─────────────────────
function projectView(part, view, opts) {
  const B = basis(view);
  const h = (opts.hlr || K.hlr)(part.shape, view.d, view.up, !!opts.hidden, opts.shapeKey);
  for (const k of ['visArcs', 'hidArcs', 'visCurves', 'hidCurves', 'visEllipses', 'hidEllipses', 'visSplines', 'hidSplines']) h[k] = h[k] || [];
  let umin = Infinity, umax = -Infinity, vmin = Infinity, vmax = -Infinity;
  for (const g of h.vis.concat(...h.visArcs.map(a => arcSegs(a, 72)), ...h.visCurves.map(polySegs), ...h.visEllipses.map(e => polySegs(ellSample(e, 72))), ...h.visSplines.map(c => polySegs(splSample(c, 64))))) { umin = Math.min(umin, g[0], g[2]); umax = Math.max(umax, g[0], g[2]); vmin = Math.min(vmin, g[1], g[3]); vmax = Math.max(vmax, g[1], g[3]); }
  if (!isFinite(umin)) { umin = vmin = 0; umax = vmax = 1; }
  const ext = Math.max(umax - umin, vmax - vmin) || 1, px = ext / 1100;
  const vis = mergeCollinear(h.vis.filter(g => Math.hypot(g[2] - g[0], g[3] - g[1]) > 1e-9), px);
  const arcs = mergeArcs(h.visArcs, px);
  // all visible geometry as segments (bbox, hit tests for callouts and hidden-line suppression)
  const curves = h.visCurves, ellipses = h.visEllipses, splines = h.visSplines;
  const visAll = vis.concat(...arcs.map(a => arcSegs(a, Math.max(12, Math.ceil((a.a1 - a.a0) / 5)))), ...curves.map(polySegs),
    ...ellipses.map(e => polySegs(ellSample(e, 96))), ...splines.map(c => polySegs(splSample(c, 128))));
  let hidden = [], hiddenArcs = [], hiddenCurves = [], hiddenEllipses = [], hiddenSplines = [];
  if (opts.hidden) {
    // hidden lines that lie on a visible line are not drawn (visible wins, ISO 128)
    const onVis = segIndex(visAll, px * 1.5);
    for (const a of mergeArcs(h.hidArcs, px)) {
      const n = Math.max(8, Math.ceil((a.a1 - a.a0) * Math.PI / 180 * a.r / (px * 2)));
      let run = null;
      for (let i = 0; i <= n; i++) {
        const t = a.a0 + (a.a1 - a.a0) * i / n, rad = t * Math.PI / 180;
        if (!onVis(a.cx + a.r * Math.cos(rad), a.cy + a.r * Math.sin(rad))) { if (!run) run = { cx: a.cx, cy: a.cy, r: a.r, a0: t, a1: t }; else run.a1 = t; }
        else if (run) { hiddenArcs.push(run); run = null; }
      }
      if (run) hiddenArcs.push(run);
    }
    hiddenArcs = hiddenArcs.filter(a => (a.a1 - a.a0) * Math.PI / 180 * a.r > px * 2);
    for (const c of h.hidCurves) {
      let run = null;
      for (const q of c) { if (!onVis(q[0], q[1])) { (run = run || []).push(q); } else if (run) { if (run.length > 1) hiddenCurves.push(run); run = null; } }
      if (run && run.length > 1) hiddenCurves.push(run);
    }
    for (const e of h.hidEllipses) {
      const n = Math.max(16, Math.ceil((e.u1 - e.u0) * Math.hypot(e.mx, e.my) / (px * 2)));
      let run = null;
      for (let i = 0; i <= n; i++) {
        const u = e.u0 + (e.u1 - e.u0) * i / n, q = ellPt(e, u);
        if (!onVis(q[0], q[1])) { if (!run) run = Object.assign({}, e, { u0: u, u1: u, full: false }); else run.u1 = u; }
        else if (run) { hiddenEllipses.push(run); run = null; }
      }
      if (run) { if (run.u0 === e.u0 && run.u1 === e.u1) run.full = e.full; hiddenEllipses.push(run); }
    }
    hiddenEllipses = hiddenEllipses.filter(e => (e.u1 - e.u0) * Math.hypot(e.mx, e.my) * Math.max(e.ratio, 0.05) > px * 2 || e.full);
    for (const c of h.hidSplines) {
      // keep the exact spline when no part of it is covered; otherwise split into polyline runs
      const pts = splSample(c, 256), cov = pts.map(q => onVis(q[0], q[1]));
      if (!cov.some(Boolean)) { hiddenSplines.push(c); continue; }
      let run = null;
      pts.forEach((q, i) => { if (!cov[i]) (run = run || []).push(q); else if (run) { if (run.length > 1) hiddenCurves.push(run); run = null; } });
      if (run && run.length > 1) hiddenCurves.push(run);
    }
    const parts = [];
    for (const g of h.hid) {
      const L = Math.hypot(g[2] - g[0], g[3] - g[1]); if (L < 1e-9) continue;
      const n = Math.max(2, Math.ceil(L / (px * 2)));
      let run = null;
      for (let i = 0; i <= n; i++) { const t = i / n, x = g[0] + (g[2] - g[0]) * t, y = g[1] + (g[3] - g[1]) * t; if (!onVis(x, y)) { if (!run) run = [x, y, x, y]; else { run[2] = x; run[3] = y; } } else if (run) { parts.push(run); run = null; } }
      if (run) parts.push(run);
    }
    hidden = mergeCollinear(parts.filter(r => Math.hypot(r[2] - r[0], r[3] - r[1]) > px * 2), px);
  }
  return { vis, hidden, arcs, hiddenArcs, curves, hiddenCurves, ellipses, hiddenEllipses, splines, hiddenSplines, visAll, bbox: { umin, umax, vmin, vmax }, B, px };
}
// ellipse in DXF convention: centre, major axis vector (mx, my), minor = ratio·|major| along Z × major, parameter u
function ellPt(e, u) { const c = Math.cos(u), s = Math.sin(u); return [e.cx + e.mx * c - e.my * e.ratio * s, e.cy + e.my * c + e.mx * e.ratio * s]; }
function ellSample(e, n) { const out = []; for (let i = 0; i <= n; i++) out.push(ellPt(e, e.u0 + (e.u1 - e.u0) * i / n)); return out; }
// (rational) B-spline evaluation, de Boor; knots fully expanded (clamped)
function splPt(c, t) {
  const p = c.deg, U = c.knots, P = c.poles, W = c.weights;
  let k = p; while (k < U.length - p - 2 && t >= U[k + 1]) k++;
  const d = [];
  for (let j = 0; j <= p; j++) { const q = P[k - p + j], w = W ? W[k - p + j] : 1; d.push([q[0] * w, q[1] * w, w]); }
  for (let r = 1; r <= p; r++) for (let j = p; j >= r; j--) {
    const i = k - p + j, den = U[i + p - r + 1] - U[i], a = den ? (t - U[i]) / den : 0;
    for (let m = 0; m < 3; m++) d[j][m] = (1 - a) * d[j - 1][m] + a * d[j][m];
  }
  return [d[p][0] / d[p][2], d[p][1] / d[p][2]];
}
function splSample(c, n) {
  const t0 = c.knots[c.deg], t1 = c.knots[c.knots.length - c.deg - 1], out = [];
  for (let i = 0; i <= n; i++) out.push(splPt(c, t0 + (t1 - t0) * i / n));
  return out;
}
function polyLen(pts) { let L = 0; for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return L; }
// sheet-space sampling for writers without native ellipse/spline support (~0.1 mm chords)
function flatten(p) {
  if (p.t === 'ell') { const n = Math.max(24, Math.min(720, Math.ceil((p.u1 - p.u0) * Math.hypot(p.mx, p.my) / 0.3))); return { t: 'pl', pts: ellSample(p, n), w: p.w, ls: p.ls, closed: false, layer: p.layer }; }
  if (p.t === 'spl') { const n = Math.max(24, Math.min(2000, Math.ceil(polyLen(p.poles) / 0.2))); return { t: 'pl', pts: splSample(p, n), w: p.w, ls: p.ls, closed: false, layer: p.layer }; }
  return p;
}
D.flatten = flatten;
// uniform grid over segments: near(x, y) is true if a segment lies within tol (used for hidden-line suppression)
function segIndex(segs, tol) {
  const cell = Math.max(tol * 8, 1e-6), grid = new Map(), key = (i, j) => i * 1000003 + j;
  segs.forEach((g, n) => {
    const i0 = Math.floor((Math.min(g[0], g[2]) - tol) / cell), i1 = Math.floor((Math.max(g[0], g[2]) + tol) / cell);
    const j0 = Math.floor((Math.min(g[1], g[3]) - tol) / cell), j1 = Math.floor((Math.max(g[1], g[3]) + tol) / cell);
    if ((i1 - i0 + 1) * (j1 - j0 + 1) > 4000) { (grid.big = grid.big || []).push(n); return; }
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const k = key(i, j); let a = grid.get(k); if (!a) grid.set(k, a = []); a.push(n); }
  });
  return (x, y) => {
    const a = grid.get(key(Math.floor(x / cell), Math.floor(y / cell)));
    if (a) for (const n of a) if (segDist([x, y], segs[n]) < tol) return true;
    if (grid.big) for (const n of grid.big) if (segDist([x, y], segs[n]) < tol) return true;
    return false;
  };
}
function polySegs(pts) { const out = []; for (let i = 1; i < pts.length; i++) out.push([pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]]); return out; }
function arcSegs(a, n) {
  const out = []; let prev = null;
  for (let i = 0; i <= n; i++) { const t = (a.a0 + (a.a1 - a.a0) * i / n) * Math.PI / 180, q = [a.cx + a.r * Math.cos(t), a.cy + a.r * Math.sin(t)]; if (prev) out.push([prev[0], prev[1], q[0], q[1]]); prev = q; }
  return out;
}
// HLR splits circles at silhouette/visibility points: join pieces of the same circle again
function mergeArcs(arcs, px) {
  const tol = Math.max(px * 0.5, 1e-6), groups = new Map();
  for (const a of arcs) {
    const key = Math.round(a.cx / tol) + ':' + Math.round(a.cy / tol) + ':' + Math.round(a.r / tol);
    if (!groups.has(key)) groups.set(key, { cx: a.cx, cy: a.cy, r: a.r, iv: [] });
    let a0 = ((a.a0 % 360) + 360) % 360, a1 = a0 + (a.a1 - a.a0);
    groups.get(key).iv.push([a0, Math.min(a1, a0 + 360)]);
  }
  const out = [], gapDeg = g => Math.max(0.05, (px * 1.2) / g.r * 180 / Math.PI);
  for (const g of groups.values()) {
    const iv = g.iv.flatMap(([a, b]) => b > 360 ? [[a, 360], [0, b - 360]] : [[a, b]]).sort((x, y) => x[0] - y[0]);
    const m = []; const gap = gapDeg(g);
    for (const x of iv) { const c = m[m.length - 1]; if (c && x[0] <= c[1] + gap) c[1] = Math.max(c[1], x[1]); else m.push(x.slice()); }
    if (m.length > 1 && m[0][0] <= gap && m[m.length - 1][1] >= 360 - gap) { const last = m.pop(); m[0] = [last[0], m[0][1] + 360]; }
    for (const [a0, a1] of m) out.push(a1 - a0 >= 360 - gap ? { cx: g.cx, cy: g.cy, r: g.r, a0: 0, a1: 360 } : { cx: g.cx, cy: g.cy, r: g.r, a0, a1 });
  }
  return out;
}
function mergeCollinear(segs, px) {
  const groups = new Map();
  const tolA = 2e-3, tolO = Math.max(px * 0.35, 1e-6);
  for (const s of segs) {
    let dx = s[2] - s[0], dy = s[3] - s[1];
    let L = Math.hypot(dx, dy);
    if (L < 1e-12) continue;
    dx /= L; dy /= L;
    if (dx < -1e-9 || (Math.abs(dx) <= 1e-9 && dy < 0)) { dx = -dx; dy = -dy; }
    const ang = Math.atan2(dy, dx);
    const off = -dy * s[0] + dx * s[1];
    const key = Math.round(ang / tolA) + ':' + Math.round(off / tolO);
    let g = groups.get(key);
    if (!g) { g = { dx, dy, off, iv: [] }; groups.set(key, g); }
    const t0 = dx * s[0] + dy * s[1], t1 = dx * s[2] + dy * s[3];
    g.iv.push([Math.min(t0, t1), Math.max(t0, t1)]);
  }
  const gap = px * 1.2;
  for (const g of groups.values()) {
    g.iv.sort((a, b) => a[0] - b[0]);
    const merged = [];
    let c = null;
    for (const x of g.iv) { if (c && x[0] <= c[1] + gap) c[1] = Math.max(c[1], x[1]); else { if (c) merged.push(c); c = x.slice(); } }
    if (c) merged.push(c);
    const nx = -g.dy, ny = g.dx;
    g.res = merged.map(iv => [g.dx * iv[0] + nx * g.off, g.dy * iv[0] + ny * g.off, g.dx * iv[1] + nx * g.off, g.dy * iv[1] + ny * g.off]);
  }
  const all = [];
  for (const g of groups.values()) all.push(...g.res);
  return all;
}

// ───────────────────── sheet primitive helpers ─────────────────────
function Sheet() { this.p = []; }
Sheet.prototype.line = function (x1, y1, x2, y2, w, ls, layer) { this.p.push({ t: 'l', x1, y1, x2, y2, w: w || LW.narrow, ls: ls || 'solid', layer: layer || 'MASS' }); };
Sheet.prototype.text = function (x, y, s, h, opts) { opts = opts || {}; this.p.push({ t: 'txt', x, y, s: String(s), h: h || TXT.dim, rot: opts.rot || 0, a: opts.a || 'l', bold: !!opts.bold, layer: opts.layer || 'TEXT' }); };
Sheet.prototype.ellipse = function (e, w, ls, layer) { this.p.push({ t: 'ell', cx: e.cx, cy: e.cy, mx: e.mx, my: e.my, ratio: e.ratio, u0: e.u0, u1: e.u1, full: !!e.full, w: w || LW.narrow, ls: ls || 'solid', layer: layer || 'MASS' }); };
Sheet.prototype.spline = function (c, w, ls, layer) { this.p.push({ t: 'spl', deg: c.deg, knots: c.knots, poles: c.poles, weights: c.weights || null, w: w || LW.narrow, ls: ls || 'solid', layer: layer || 'MASS' }); };
Sheet.prototype.poly = function (pts, w, ls, closed, layer) { this.p.push({ t: 'pl', pts, w: w || LW.narrow, ls: ls || 'solid', closed: !!closed, layer: layer || 'MASS' }); };
Sheet.prototype.tri = function (pts, layer) { this.p.push({ t: 'tri', pts, layer: layer || 'MASS' }); };
Sheet.prototype.circle = function (cx, cy, r, w, ls, a0, a1, layer) { this.p.push({ t: 'arc', cx, cy, r, w: w || LW.narrow, ls: ls || 'solid', a0: a0 == null ? 0 : a0, a1: a1 == null ? 360 : a1, layer: layer || 'MASS' }); };
Sheet.prototype.rect = function (x, y, w, h, lw, layer) { this.line(x, y, x + w, y, lw, 'solid', layer); this.line(x + w, y, x + w, y + h, lw, 'solid', layer); this.line(x + w, y + h, x, y + h, lw, 'solid', layer); this.line(x, y + h, x, y, lw, 'solid', layer); };
Sheet.prototype.arrow = function (x, y, dx, dy) { // tip at (x,y), pointing along (dx,dy)
  const L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L, l = 3, w = l * Math.tan(15 * Math.PI / 180) * 0.5 * 2;
  this.tri([[x, y], [x - ux * l - uy * w / 2, y - uy * l + ux * w / 2], [x - ux * l + uy * w / 2, y - uy * l - ux * w / 2]]);
};

// approximate Helvetica advance widths (em) for alignment
function textWidth(s, h) {
  let w = 0;
  for (const c of s) {
    if (' '.includes(c)) w += 0.278; else if ('il.,:;!|\'I'.includes(c)) w += 0.25; else if ('fjrt()[]-'.includes(c)) w += 0.33;
    else if (/[0-9]/.test(c)) w += 0.556; else if ('mwMW'.includes(c)) w += 0.85; else if (/[A-ZÄÖÜØ]/.test(c)) w += 0.68; else w += 0.53;
  }
  return w * h;
}
D.textWidth = textWidth;

// ───────────────────── dimensions ─────────────────────
// linear dimension between p1 and p2 (sheet coords), dim line offset perpendicular
function dimLinear(S, p1, p2, side, dist, text) {
  const dx = p2[0] - p1[0], dy = p2[1] - p1[1], L = Math.hypot(dx, dy);
  if (L < 1e-6) return;
  const ux = dx / L, uy = dy / L;
  let nx = -uy, ny = ux;
  if (side < 0) { nx = -nx; ny = -ny; }
  const a = [p1[0] + nx * dist, p1[1] + ny * dist], b = [p2[0] + nx * dist, p2[1] + ny * dist];
  // extension lines: small gap at the feature, 2 mm beyond the dimension line
  S.line(p1[0] + nx * 1, p1[1] + ny * 1, a[0] + nx * 2, a[1] + ny * 2);
  S.line(p2[0] + nx * 1, p2[1] + ny * 1, b[0] + nx * 2, b[1] + ny * 2);
  const inside = L > 10;
  if (inside) { S.line(a[0], a[1], b[0], b[1]); S.arrow(a[0], a[1], -ux, -uy); S.arrow(b[0], b[1], ux, uy); }
  else {
    S.line(a[0] - ux * 7, a[1] - uy * 7, b[0] + ux * 7, b[1] + uy * 7);
    S.arrow(a[0], a[1], ux, uy); S.arrow(b[0], b[1], -ux, -uy);
  }
  // text above the dimension line, readable from bottom or right
  let ang = Math.atan2(uy, ux) * 180 / Math.PI;
  if (ang > 90.01 || ang <= -90.01) ang += 180;
  if (ang > 180) ang -= 360;
  const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
  const r = ang * Math.PI / 180;
  const ox = -Math.sin(r) * 1.2, oy = Math.cos(r) * 1.2;
  S.text(mx + ox, my + oy, text, TXT.dim, { rot: ang, a: 'c' });
}
// running dimension (ISO 129-1 superimposed running dimensions) along a line
function dimRunning(S, origin, dir, normal, values, dist, label) {
  // origin: sheet point of datum on the part edge; dir: unit along; normal: unit towards dimension line
  if (!values.length) return;
  const base = [origin[0] + normal[0] * dist, origin[1] + normal[1] * dist];
  const maxV = Math.max(...values.map(v => v.s));
  S.line(base[0], base[1], base[0] + dir[0] * maxV, base[1] + dir[1] * maxV);
  S.circle(base[0], base[1], 1, LW.narrow);
  S.line(origin[0] + normal[0] * 1, origin[1] + normal[1] * 1, base[0] + normal[0] * 2, base[1] + normal[1] * 2);
  let lastTxt = -Infinity;
  const vals = values.slice().sort((a, b) => a.s - b.s);
  for (const v of vals) {
    const p = [origin[0] + dir[0] * v.s, origin[1] + dir[1] * v.s];
    const q = [base[0] + dir[0] * v.s, base[1] + dir[1] * v.s];
    S.line(v.from[0] + normal[0] * 1, v.from[1] + normal[1] * 1, q[0] + normal[0] * 2, q[1] + normal[1] * 2);
    S.arrow(q[0], q[1], dir[0], dir[1]);
    // value text along the extension line, near its end
    const vertical = Math.abs(dir[0]) > 0.5; // dimension along x → text rotated 90°
    let along = v.s;
    if (along - lastTxt < 4.2) along = lastTxt + 4.2;
    lastTxt = along;
    const tx = base[0] + dir[0] * along + normal[0] * 3.2, ty = base[1] + dir[1] * along + normal[1] * 3.2;
    if (vertical) S.text(tx - 1.2, ty, label(v.val), TXT.dim, { rot: 90, a: normal[1] < 0 ? 'r' : 'l' });
    else S.text(tx, ty + 1.2, label(v.val), TXT.dim, { rot: 0, a: normal[0] < 0 ? 'r' : 'l' });
  }
}
function leader(S, from, dirx, diry, text) {
  const L = 9;
  const k = [from[0] + dirx * L, from[1] + diry * L];
  const sx = dirx >= 0 ? 1 : -1;
  const w = textWidth(text, TXT.dim) + 2;
  S.line(from[0], from[1], k[0], k[1]);
  S.line(k[0], k[1], k[0] + sx * w, k[1]);
  S.arrow(from[0], from[1], -dirx, -diry);
  S.text(k[0] + sx * 1, k[1] + 1, text, TXT.dim, { a: sx > 0 ? 'l' : 'r' });
}

// ───────────────────── title block (ISO 7200) & frame (ISO 5457) ─────────────────────
function frame(S, W, H) {
  S.rect(0, 0, W, H, 0.18, 'RAHMEN'); // trimmed sheet edge (thin)
  S.rect(20, 10, W - 30, H - 20, LW.frame, 'RAHMEN');
  // centring marks
  for (const [x, y, x2, y2] of [[W / 2 + 5, 10, W / 2 + 5, 5], [W / 2 + 5, H - 10, W / 2 + 5, H - 5], [20, H / 2, 15, H / 2], [W - 10, H / 2, W - 5, H / 2]]) S.line(x, y, x2, y2, LW.frame, 'solid', 'RAHMEN');
}
function projectionSymbol(S, x, y) { // first angle (method 1), ISO 5456-2; h = 3.5 mm → symbol ~ 2h
  const h = 3.5, d1 = h, d2 = 2 * h, L = 2 * h;
  // truncated cone, small end left (front view), circles right (view from the left)
  S.line(x, y + (d2 - d1) / 2, x, y + (d2 + d1) / 2, LW.narrow, 'solid', 'RAHMEN');
  S.line(x, y + (d2 + d1) / 2, x + L, y + d2, LW.narrow, 'solid', 'RAHMEN');
  S.line(x + L, y + d2, x + L, y, LW.narrow, 'solid', 'RAHMEN');
  S.line(x + L, y, x, y + (d2 - d1) / 2, LW.narrow, 'solid', 'RAHMEN');
  const cx = x + L + 3 + d2 / 2, cy = y + d2 / 2;
  S.circle(cx, cy, d2 / 2, LW.narrow, 'solid', 0, 360, 'RAHMEN');
  S.circle(cx, cy, d1 / 2, LW.narrow, 'solid', 0, 360, 'RAHMEN');
  S.line(x - 1.5, cy, cx + d2 / 2 + 1.5, cy, 0.18, 'chain', 'MITTEL');
}
function titleBlock(S, W, meta, info) {
  const x0 = W - 10 - 180, y0 = 10, w = 180;
  const rows = [9, 9, 9]; const h = rows.reduce((a, b) => a + b, 0);
  S.rect(x0, y0, w, h, LW.frame, 'RAHMEN');
  // columns: 50 | 80 | 50
  const c1 = x0 + 50, c2 = x0 + 130;
  S.line(c1, y0, c1, y0 + h, LW.narrow, 'solid', 'RAHMEN'); S.line(c2, y0, c2, y0 + h, LW.narrow, 'solid', 'RAHMEN');
  S.line(x0, y0 + 9, c1, y0 + 9, LW.narrow, 'solid', 'RAHMEN'); S.line(x0, y0 + 18, c1, y0 + 18, LW.narrow, 'solid', 'RAHMEN');
  S.line(c2, y0 + 9, x0 + w, y0 + 9, LW.narrow, 'solid', 'RAHMEN'); S.line(c2, y0 + 18, x0 + w, y0 + 18, LW.narrow, 'solid', 'RAHMEN');
  S.line(c1, y0 + 14, c2, y0 + 14, LW.narrow, 'solid', 'RAHMEN');
  S.line(c2 + 25, y0, c2 + 25, y0 + 18, LW.narrow, 'solid', 'RAHMEN');
  const F = (x, y, label, val, vh) => { S.text(x + 1, y + 6.6, label, TXT.label, { layer: 'RAHMEN' }); S.text(x + 1, y + 1.5, val || '', vh || 2.5, { layer: 'TEXT' }); };
  F(x0, y0 + 18, 'Verantwortliche Abteilung / Firma', meta.firma);
  F(x0, y0 + 9, 'Erstellt durch', meta.ersteller);
  F(x0, y0, 'Genehmigt von', meta.genehmigt);
  S.text(c1 + 1, y0 + h - 2.4, 'Titel, zusätzlicher Titel', TXT.label, { layer: 'RAHMEN' });
  { const t = meta.titel || 'Ohne Titel'; const hT = Math.max(2.5, Math.min(5, 5 * 76 / textWidth(t, 5 * 1.4))); S.text(c1 + 2, y0 + 17.2, t, hT, { bold: true }); }
  if (meta.untertitel) S.text(c1 + 2, y0 + 15.2, '', 1);
  F(c1, y0 + 5, 'Dokumentenart', (meta.dokumentart || 'Einzelteilzeichnung') + (meta.status ? ' · ' + meta.status : ''), 2.5);
  S.text(c1 + 1, y0 + 1.2, 'Werkstoff: ' + (info.material || meta.werkstoff || '–') + (info.mass ? '   Masse: ' + info.mass : ''), 2.5);
  F(c2, y0 + 18, 'Sachnummer', meta.sachnummer || '–', 3.5);
  F(c2, y0 + 9, 'Ausgabedatum', meta.datum || new Date().toISOString().slice(0, 10));
  F(c2 + 25, y0 + 9, 'Änd.  Spr.', (meta.aenderung || 'A') + '      ' + (meta.sprache || 'de'));
  F(c2 + 25, y0 + 18, 'Blatt', meta.blatt || '1/1');
  F(c2, y0, 'Maßstab', info.scaleText);
  // information strip above the title block (outside ISO 7200 fields)
  const yi = y0 + h + 1.5;
  projectionSymbol(S, x0 + 2, yi);
  S.text(x0 + 36, yi + 4, 'Allgemeintoleranzen ' + (meta.toleranz || 'ISO 2768-m'), 2.5);
  S.text(x0 + 36, yi + 0.6, 'Maße in mm · Werkstückkanten ISO 13715', 2.5);
  S.text(x0 + w - 1, yi + 0.6, 'Pauls 3D · Prototyp', 1.8, { a: 'r' });
  return { x0, y0, w, h: h + 9 };
}

// ───────────────────── sections (ISO 128-3) and details ─────────────────────
// parallel lines at 45° inside closed boundaries (even-odd); segs and result in the same 2D coordinates
function hatchLines(segs, step) {
  const q = Math.SQRT1_2, R = segs.map(g => [(g[0] + g[1]) * q, (g[1] - g[0]) * q, (g[2] + g[3]) * q, (g[3] - g[2]) * q]); // rotated by −45°
  let lo = Infinity, hi = -Infinity;
  for (const g of R) { lo = Math.min(lo, g[1], g[3]); hi = Math.max(hi, g[1], g[3]); }
  const out = [];
  for (let k = Math.ceil(lo / step); k * step < hi; k++) {
    const y = k * step + step * 1e-6, xs = [];
    for (const g of R) if ((g[1] > y) !== (g[3] > y)) xs.push(g[0] + (g[2] - g[0]) * (y - g[1]) / (g[3] - g[1]));
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) if (xs[i + 1] - xs[i] > step * 1e-3) out.push([(xs[i] - y) * q, (xs[i] + y) * q, (xs[i + 1] - y) * q, (xs[i + 1] + y) * q]);
  }
  return out;
}
const viewAgainst = n => ({ d: K.vec.mulS(n, -1).map(v => v + 0), up: Math.abs(n[2]) > 1 - 1e-9 ? [0, 1, 0] : [0, 0, 1] });
function sectionView(part, sec, opts) {
  const cut = (opts.cut || K.sectionPart)(part, sec.value);
  if (!cut) return null;
  const V = projectView(cut, viewAgainst(sec.value.n), { hidden: false, hlr: opts.hlr, shapeKey: cut.key });
  const uv = p => [dot(p, V.B.r), dot(p, V.B.u)];
  V.caps = cut.caps.map(c => c.segs.map(g => [...uv(g[0]), ...uv(g[1])]));
  V.section = sec;
  return V;
}
// intervals of t in [t0, t1] where inside(t) holds; borders refined by bisection
function insideRuns(inside, t0, t1, n) {
  const edge = (a, b) => { const ia = inside(a); for (let i = 0; i < 40; i++) { const m = (a + b) / 2; if (inside(m) === ia) a = m; else b = m; } return (a + b) / 2; };
  const out = []; let start = inside(t0) ? t0 : null, prev = t0;
  for (let i = 1; i <= n; i++) {
    const t = t0 + (t1 - t0) * i / n, on = inside(t);
    if (on && start == null) start = edge(prev, t); else if (!on && start != null) { out.push([start, edge(prev, t)]); start = null; }
    prev = t;
  }
  if (start != null) out.push([start, t1]);
  return out;
}
// part of a view inside a circle, in the form drawGeometry expects
function clipView(V, c, r) {
  const inC = (x, y) => Math.hypot(x - c[0], y - c[1]) <= r;
  const line = g => {
    const dx = g[2] - g[0], dy = g[3] - g[1], fx = g[0] - c[0], fy = g[1] - c[1], A = dx * dx + dy * dy, Bq = fx * dx + fy * dy, D2 = Bq * Bq - A * (fx * fx + fy * fy - r * r);
    if (!A || D2 <= 0) return [];
    const t0 = Math.max(0, (-Bq - Math.sqrt(D2)) / A), t1 = Math.min(1, (-Bq + Math.sqrt(D2)) / A);
    return t1 - t0 > 1e-9 ? [[g[0] + dx * t0, g[1] + dy * t0, g[0] + dx * t1, g[1] + dy * t1]] : [];
  };
  const poly = pts => { const out = []; for (const g of polySegs(pts)) for (const h of line(g)) { const l = out[out.length - 1]; if (l && Math.hypot(l[l.length - 1][0] - h[0], l[l.length - 1][1] - h[1]) < 1e-9) l.push([h[2], h[3]]); else out.push([[h[0], h[1]], [h[2], h[3]]]); } return out; };
  const D2R = Math.PI / 180;
  return Object.assign({}, V, {
    vis: V.vis.flatMap(line), hidden: [], hiddenArcs: [], hiddenCurves: [], hiddenEllipses: [], hiddenSplines: [],
    arcs: V.arcs.flatMap(a => insideRuns(t => inC(a.cx + a.r * Math.cos(t * D2R), a.cy + a.r * Math.sin(t * D2R)), a.a0, a.a1, 720).map(([a0, a1]) => Object.assign({}, a, { a0, a1 }))),
    ellipses: V.ellipses.flatMap(e => insideRuns(t => inC(...ellPt(e, t)), e.u0, e.u1, 720).map(([u0, u1]) => Object.assign({}, e, { u0, u1, full: e.full && u1 - u0 >= 2 * Math.PI - 1e-6 }))),
    curves: V.curves.flatMap(poly).concat(V.splines.flatMap(q => poly(splSample(q, 512)))), splines: [], clipLine: line,
  });
}
// geometry of a view; T maps view to sheet coordinates with scale s
function drawGeometry(S, V, T, s, w) {
  const xE = e => { const c = T(e.cx, e.cy); return Object.assign({}, e, { cx: c[0], cy: c[1], mx: e.mx * s, my: e.my * s }); };
  const xS = c => Object.assign({}, c, { poles: c.poles.map(q => T(q[0], q[1])) });
  for (const [k, lw, ls, layer] of [['', w, 'solid', 'SICHTBAR'], ['hidden', LW.narrow, 'dash', 'VERDECKT']]) {
    const get = n => V[k ? k + n : n.toLowerCase()];
    for (const g of k ? V.hidden : V.vis) { const a = T(g[0], g[1]), b = T(g[2], g[3]); S.line(a[0], a[1], b[0], b[1], lw, ls, layer); }
    for (const a of get('Arcs')) { const c = T(a.cx, a.cy); S.circle(c[0], c[1], a.r * s, lw, ls, a.a0, a.a1, layer); }
    for (const c of get('Curves')) S.poly(c.map(q => T(q[0], q[1])), lw, ls, false, layer);
    for (const e of get('Ellipses')) S.ellipse(xE(e), lw, ls, layer);
    for (const c of get('Splines')) S.spline(xS(c), lw, ls, layer);
  }
}
function drawHatch(S, V, T, s) {
  if (!V.caps) return;
  const step = Math.max(1.2, Math.min(3, Math.sqrt((V.bbox.umax - V.bbox.umin) * (V.bbox.vmax - V.bbox.vmin)) * s / 25)) / s;
  for (const segs of V.caps) for (const h of hatchLines(segs, step)) for (const g of V.clipLine ? V.clipLine(h) : [h]) { const a = T(g[0], g[1]), b = T(g[2], g[3]); S.line(a[0], a[1], b[0], b[1], LW.narrow * 0.72, 'solid', 'SCHRAFFUR'); }
}
// wall thicknesses of a hollow section, measured on lines across the middle region (the first line without a hole
// in the wall counts). Only straight walls square to the measuring direction are dimensioned.
function wallThickness(V) {
  const b = V.bbox, segs = V.caps.flat();
  const measure = (axis, lo, hi, lo2, hi2) => {
    const o = 1 - axis;
    for (const f of [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8]) {
      const at = lo2 + (hi2 - lo2) * (f + 1e-4), hits = [];
      for (const g of segs) {
        const p = [g[0], g[1]], q = [g[2], g[3]];
        if ((p[o] > at) === (q[o] > at)) continue;
        hits.push({ t: p[axis] + (q[axis] - p[axis]) * (at - p[o]) / (q[o] - p[o]), square: Math.abs(q[axis] - p[axis]) < 1e-6 });
      }
      hits.sort((x, y) => x.t - y.t);
      const [h0, h1] = hits;
      if (h1 && h0.square && h1.square && h0.t - lo < 1e-6 && h1.t - h0.t < (hi - lo) * 0.45) return h1.t - h0.t;
    }
    return null;
  };
  return { side: measure(0, b.umin, b.umax, b.vmin, b.vmax), bottom: measure(1, b.vmin, b.vmax, b.umin, b.umax) };
}
// line of the cutting plane in a view that looks along the plane: thick ends, arrows in viewing direction, letters
function sectionMark(S, V, T, sec) {
  const { p, n } = sec.value, B = V.B, nu = dot(n, B.r), nv = dot(n, B.u);
  const b = V.bbox, dir = [-nv, nu], c = [dot(p, B.r), dot(p, B.u)];
  // extent of the view along the plane line
  const corners = [[b.umin, b.vmin], [b.umax, b.vmin], [b.umin, b.vmax], [b.umax, b.vmax]].map(q => (q[0] - c[0]) * dir[0] + (q[1] - c[1]) * dir[1]);
  const end = (t, k) => { const q = T(c[0] + dir[0] * t, c[1] + dir[1] * t); return [q[0] + dir[0] * k, q[1] + dir[1] * k]; };
  // everything stays within 7 mm of the view, because the first dimension line lies at 8 mm
  const a = end(Math.min(...corners), -6), e = end(Math.max(...corners), 6);
  S.line(a[0], a[1], e[0], e[1], LW.narrow, 'chain', 'SCHNITT');
  for (const [q, k] of [[a, 1], [e, -1]]) {
    S.line(q[0], q[1], q[0] + dir[0] * k * 5, q[1] + dir[1] * k * 5, LW.wide, 'solid', 'SCHNITT');
    const tail = [q[0] + nu * 7, q[1] + nv * 7]; // the arrow comes from the viewer's side and touches the line
    S.line(tail[0], tail[1], q[0], q[1], LW.narrow, 'solid', 'SCHNITT'); S.arrow(q[0], q[1], -nu, -nv);
    S.text(tail[0] + dir[0] * k * 2 + nu * 3, tail[1] + dir[1] * k * 2 + nv * 3.5 - 2.5, sec.name, 5, { a: 'c' });
  }
}
// boxes stacked in columns of the given height; returns null if one box is too high
function packColumns(items, height, gap) {
  let x = 0, y = 0, colW = 0;
  const pos = [];
  for (const it of items) {
    if (it.h > height) return null;
    if (y > 0 && y + it.h > height) { x += colW + gap; y = 0; colW = 0; }
    pos.push([x, y]); y += it.h + gap; colW = Math.max(colW, it.w);
  }
  return { w: items.length ? x + colW : 0, pos };
}

// ───────────────────── main ─────────────────────
// Hidden-line removal is the expensive step. makeAsync lets the caller compute it elsewhere (a worker)
// and caches results per body and view: compute(shape, [{d, up, hidden}]) → Promise<[hlr result]>.
const EMPTY_HLR = { vis: [], hid: [] };
const hlrKey = (sk, d, up, hidden) => sk + '|' + d.map(x => x.toFixed(6)).join(',') + '|' + up.map(x => x.toFixed(6)).join(',') + '|' + (hidden ? 1 : 0);
// section(part, plane) → Promise of the cut part, if the shapes are not available here either.
D.makeAsync = async function (res, partIdx, opts, compute, cache, section) {
  cache = cache || new Map();
  const part = partIdx === D.ASSEMBLY ? D.assembly(res) : res.parts[partIdx];
  if (!part) return null;
  if (section && partIdx !== D.ASSEMBLY) {
    const cuts = new Map(await Promise.all((res.sections || []).map(async s => [s.value, await section(part, s.value)])));
    opts = Object.assign({}, opts, { cut: (p, plane) => cuts.get(plane) });
  }
  const sk = part.solid ? part.solid.key : 'p' + partIdx;
  for (let round = 0; round < 4; round++) {
    const missing = new Map();
    const hlr = (shape, d, up, hidden, shapeKey) => {
      const k = hlrKey(shapeKey || sk, d, up, hidden);
      if (cache.has(k)) return cache.get(k);
      if (!missing.has(shape)) missing.set(shape, new Map());
      missing.get(shape).set(k, { d, up, hidden: !!hidden });
      return EMPTY_HLR;
    };
    const dw = D.make(res, partIdx, Object.assign({}, opts, { hlr }));
    if (!missing.size) return dw;
    const jobs = [...missing].map(([shape, views]) => compute(shape, [...views.values()]).then(out => [...views.keys()].forEach((k, i) => cache.set(k, out[i]))));
    await Promise.all(jobs);
  }
  return D.make(res, partIdx, opts);
};

// ───────────────────── assembly drawing: parts list (ISO 7573) and item references (ISO 6433) ─────────────────────
D.ASSEMBLY = -1; // instead of a part index
const BOM_ROW = 6;
D.assembly = function (res) {
  if (!res.parts.length) return null;
  const P = res.parts, min = [0, 1, 2].map(i => Math.min(...P.map(p => p.props.bbox.min[i]))), max = [0, 1, 2].map(i => Math.max(...P.map(p => p.props.bbox.max[i])));
  const keys = P.map(p => p.solid.key), mass = P.every(p => p.props.mass != null) ? P.reduce((a, p) => a + p.props.mass, 0) : null;
  return { name: 'Baugruppe', shape: P[0].shape.part ? { all: keys } : P.map(p => p.shape), solid: { key: 'all:' + keys.join() }, leaves: [], material: null, props: { bbox: { min, max }, mass } };
};
function partsList(S, W, bom) {
  const x0 = W - 10 - 180, y0 = 10 + 36 + 2, cols = [['Pos.', 12], ['Menge', 14], ['Benennung', 54], ['Sachnummer / Norm', 56], ['Werkstoff', 22], ['Bemerkung', 22]];
  const top = y0 + (bom.length + 1) * BOM_ROW;
  S.rect(x0, y0, 180, top - y0, LW.wide, 'RAHMEN');
  let x = x0;
  // text that is too long gets smaller, then shorter
  const cell = (cx, w, y, text, h) => { let t = String(text), s = h; while (s > 1.8 && textWidth(t, s) * 1.15 > w - 2) s -= 0.1; while (t.length > 1 && textWidth(t, s) * 1.15 > w - 2) t = t.slice(0, -2) + '…'; S.text(cx + 1, y + 1.7, t, s); };
  cols.forEach(([label, w], c) => {
    if (c) S.line(x, y0, x, top, LW.narrow, 'solid', 'RAHMEN');
    cell(x, w, y0, label, 2.5); // read upwards, the heading is at the bottom
    bom.forEach((r, i) => cell(x, w, y0 + (i + 1) * BOM_ROW, [r.pos, r.qty, r.name, r.nr, r.material, r.note][c], 2.8));
    x += w;
  });
  for (let i = 1; i <= bom.length; i++) S.line(x0, y0 + i * BOM_ROW, x0 + 180, y0 + i * BOM_ROW, i === 1 ? LW.wide : LW.narrow, 'solid', 'RAHMEN');
}
// one numbered circle per line of the parts list, in the first view that shows one of its parts
function balloons(S, res, bom, views, toSheet, vbox, warnings) {
  const R = 4, KS = ['front', 'top', 'left'], sets = {}, where = { front: [], top: [], left: [] };
  const project = k => sets[k] || (sets[k] = res.parts.map(p => {
    const B = views[k].B, m = p.mesh, n = m.pos.length / 3, q = new Float64Array(n * 3);
    for (let i = 0; i < n; i++) { const v = [m.pos[i * 3], m.pos[i * 3 + 1], m.pos[i * 3 + 2]]; q[i * 3] = dot(v, B.r); q[i * 3 + 1] = dot(v, B.u); q[i * 3 + 2] = dot(v, B.d); }
    return { q, tri: m.tri };
  }));
  // depth of a part at (u, v), nearest triangle
  const depthAt = ({ q, tri }, u, v) => {
    let best = Infinity;
    for (let t = 0; t < tri.length; t += 3) {
      const a = tri[t] * 3, b = tri[t + 1] * 3, c = tri[t + 2] * 3, x1 = q[a] - u, x2 = q[b] - u, x3 = q[c] - u, y1 = q[a + 1] - v, y2 = q[b + 1] - v, y3 = q[c + 1] - v;
      if ((x1 > 0 && x2 > 0 && x3 > 0) || (x1 < 0 && x2 < 0 && x3 < 0) || (y1 > 0 && y2 > 0 && y3 > 0) || (y1 < 0 && y2 < 0 && y3 < 0)) continue;
      const w1 = x2 * y3 - x3 * y2, w2 = x3 * y1 - x1 * y3, w3 = x1 * y2 - x2 * y1, A = w1 + w2 + w3;
      if (Math.abs(A) < 1e-12 || !((w1 >= 0 && w2 >= 0 && w3 >= 0) || (w1 <= 0 && w2 <= 0 && w3 <= 0))) continue;
      best = Math.min(best, (w1 * q[a + 2] + w2 * q[b + 2] + w3 * q[c + 2]) / A);
    }
    return best;
  };
  const spot = (k, i) => { // point on the largest visible triangle of part i
    const all = project(k), { q, tri } = all[i], list = [];
    for (let t = 0; t < tri.length; t += 3) {
      const a = tri[t] * 3, b = tri[t + 1] * 3, c = tri[t + 2] * 3, A = Math.abs((q[b] - q[a]) * (q[c + 1] - q[a + 1]) - (q[c] - q[a]) * (q[b + 1] - q[a + 1]));
      if (A > 1e-9) list.push([A, (q[a] + q[b] + q[c]) / 3, (q[a + 1] + q[b + 1] + q[c + 1]) / 3, (q[a + 2] + q[b + 2] + q[c + 2]) / 3]);
    }
    list.sort((x, y) => y[0] - x[0]);
    for (const [, u, v, d] of list.slice(0, 80)) if (all.every(o => depthAt(o, u, v) > d - 1e-3)) return [u, v];
    return null;
  };
  for (const row of bom) {
    // the view with the shortest line to its number, crowded views count as farther away
    let hit = null;
    for (const k of KS) for (const i of row.parts) {
      const q = spot(k, i); if (!q) continue;
      const p = toSheet(k, q[0], q[1]), b = vbox(k), d = (k === 'top' ? p[1] - b.y0 : b.y1 - p[1]) + 9 * where[k].length;
      if (!hit || d < hit.d) hit = { k, p, d };
    }
    if (hit) where[hit.k].push({ row, p: hit.p });
    else warnings.push(`Pos. ${row.pos} „${row.name}“ ist in keiner Ansicht sichtbar.`);
  }
  for (const k of KS) {
    const list = where[k].sort((a, b) => a.p[0] - b.p[0]), box = vbox(k);
    if (!list.length) continue;
    // in a row above (front, left) or below (top) the view, in the order of the parts
    const y = k === 'top' ? box.y0 - 10 : box.y1 + 9, step = 2 * R + 3, xs = list.map(e => e.p[0] + 4);
    for (let i = 1; i < xs.length; i++) xs[i] = Math.max(xs[i], xs[i - 1] + step);
    const shift = Math.max(0, xs[xs.length - 1] - Math.max(box.x1 + 14, box.x0 + step * (xs.length - 1)));
    list.forEach(({ row, p }, i) => {
      const x = xs[i] - shift, dx = p[0] - x, dy = p[1] - y, L = Math.hypot(dx, dy) || 1;
      S.line(x + dx / L * R, y + dy / L * R, p[0], p[1]);
      S.circle(p[0], p[1], 0.5, 0.5);
      S.circle(x, y, R, LW.narrow);
      S.text(x, y - 1.7, String(row.pos), 3.5, { a: 'c' });
    });
  }
}

D.make = function (res, partIdx, opts) {
  opts = Object.assign({ sheet: 'auto', scale: 'auto', hidden: true, iso: true, dims: true }, opts || {});
  const asm = partIdx === D.ASSEMBLY, part = asm ? D.assembly(res) : res.parts[partIdx];
  if (!part) return null;
  const bom = asm ? K.bom(res) : null;
  if (asm) res = Object.assign({}, res, { sections: [], details: [] });
  const bb = part.props.bbox;
  const size = [bb.max[0] - bb.min[0], bb.max[1] - bb.min[1], bb.max[2] - bb.min[2]];
  const views = {};
  for (const k of ['front', 'top', 'left']) views[k] = projectView(part, D.VIEWS[k], { hidden: opts.hidden, hlr: opts.hlr });
  if (opts.iso) views.iso = projectView(part, D.VIEWS.iso, { hidden: false, hlr: opts.hlr });
  const ext = k => views[k] ? [views[k].bbox.umax - views[k].bbox.umin, views[k].bbox.vmax - views[k].bbox.vmin] : [0, 0];
  // turned part (Drehteil): a revolve body whose axis lies in the front view plane → front + end view only
  const rev = part.leaves.find(l => (l.orig || l.kind) === 'revolve' && l.sign > 0);
  let turned = null;
  if (rev) { const ax = norm(K.M4.applyDir(rev.M, [0, 0, 1])); if (Math.abs(ax[1]) < 1e-6) turned = { leaf: rev, ax }; }
  const VIEWS3 = turned ? ['front', 'left'] : ['front', 'top', 'left'];
  const [Wf, Hf] = ext('front'), [Wl] = ext('left');
  const [Wt, Ht] = turned ? [0, 0] : ext('top');
  // features (cylinders) clipped to the part bbox
  const feats = [];
  for (const l of part.leaves) {
    const f = K.leafFeature(l);
    if (!f || !f.p0) continue;
    const c = clipSeg(f.p0, f.p1, bb);
    if (!c) continue;
    f.c0 = c[0]; f.c1 = c[1];
    feats.push(f);
  }
  // sections and details of this part
  const warnings = [], secs = [], details = [];
  for (const sec of res.sections || []) {
    const V = sectionView(part, sec, opts);
    if (V) secs.push(V); else if (res.parts.length === 1) warnings.push(`Schnitt „${sec.name}“ trifft das Teil nicht.`);
  }
  for (const det of res.details || []) {
    const a = det.value, uv = V => [dot(a.p, V.B.r), dot(a.p, V.B.u)], r = a.d / 2;
    if (a.p.some((x, i) => x < bb.min[i] - r || x > bb.max[i] + r)) { if (res.parts.length === 1) warnings.push(`Einzelheit „${det.name}“ liegt neben dem Teil.`); continue; }
    // named view, else a section through the point, else the front view
    const named = a.view && (secs.find(v => v.section.name === a.view) || (VIEWS3.includes(a.view) ? views[a.view] : null));
    if (a.view && !named) { warnings.push(`Einzelheit „${det.name}“: Ansicht „${a.view}“ gibt es nicht.`); continue; }
    const V = named || secs.find(v => Math.abs(dot(sub(a.p, v.section.value.p), v.section.value.n)) < 1e-6) || views.front;
    details.push({ det, V, c: uv(V), r });
  }
  const extras = s => secs.map(V => ({ V, w: (V.bbox.umax - V.bbox.umin) * s + 24, h: (V.bbox.vmax - V.bbox.vmin) * s + 26 }))
    .concat(details.map(d => ({ d, w: 2 * d.r * d.det.value.scale + 4, h: 2 * d.r * d.det.value.scale + 10 })));
  // margins needed around the view block (sheet mm)
  const mL = 30, mT = asm ? 28 : 24, gap = 24, mB = 22;
  const tryLayout = (sheetName, s) => {
    const [W, H] = D.SHEETS[sheetName];
    const areaX0 = 20 + 4, areaX1 = W - 10 - 4, areaY0 = 10 + 36 + 6 + (bom ? bom.length * BOM_ROW + BOM_ROW + 2 : 0), areaY1 = H - 10 - 4;
    const ex = extras(s), pack = packColumns(ex, areaY1 - areaY0, 6), bw0 = mL + Wf * s + gap + Wl * s + 6;
    const bw = bw0 + (ex.length ? gap - 6 + (pack ? pack.w : 1e9) : 0);
    const bh = mT + Hf * s + (turned ? 12 : gap + Ht * s) + mB;
    if (bom && bh > areaY1 - areaY0) {
      // front and left view above the parts list, top view beside it
      const low = 10 + 4, x1 = areaX0 + mL + Wf * s + 14, y1 = areaY1 - mT - Hf * s;
      if (bw <= areaX1 - areaX0 && bh <= areaY1 - low && x1 <= W - 10 - 180 - 4 && y1 >= areaY0 + 4) return { ok: true, W, H, bw: areaX1 - areaX0, bh: areaY1 - low, areaX0, areaX1, areaY0: low, floor: areaY0, areaY1, s, ex, pack, bw0: areaX1 - areaX0 };
    }
    return { ok: bw <= areaX1 - areaX0 && bh <= areaY1 - areaY0, W, H, bw, bh, areaX0, areaX1, areaY0, areaY1, s, ex, pack, bw0 };
  };
  let lay = null, scaleSel = null;
  const sheets = opts.sheet === 'auto' ? ['A4', 'A3', 'A2'] : [opts.sheet];
  const scales = opts.scale === 'auto' ? D.SCALES : D.SCALES.filter(x => x[0] + ':' + x[1] === opts.scale);
  outer: for (const sh of sheets) for (const sc of scales) {
    const l = tryLayout(sh, sc[0] / sc[1]);
    if (l.ok) {
      if (opts.sheet === 'auto' && sh === 'A4' && sc[0] / sc[1] < 0.5) { // prefer bigger sheet over tiny scale
        const a3 = scales.find(x => tryLayout('A3', x[0] / x[1]).ok);
        if (a3 && a3[0] / a3[1] > sc[0] / sc[1]) { lay = tryLayout('A3', a3[0] / a3[1]); scaleSel = a3; break outer; }
      }
      lay = l; scaleSel = sc; break outer;
    }
  }
  if (!lay) { scaleSel = scales[scales.length - 1] || [1, 1]; lay = tryLayout(sheets[sheets.length - 1], scaleSel[0] / scaleSel[1]); warnings.push('Teil passt nicht aufs Blatt; Maßstab/Format manuell wählen.'); }
  const s = lay.s;
  const sheetName = Object.keys(D.SHEETS).find(k => D.SHEETS[k][0] === lay.W);
  const S = new Sheet();
  frame(S, lay.W, lay.H);
  const meta = Object.assign({}, res.meta);
  if (asm) meta.dokumentart = 'Baugruppenzeichnung';
  if (!asm && res.parts.length > 1 && !meta.titelFest) meta.titel = (meta.titel ? meta.titel + ' – ' : '') + part.name;
  const mat = part.material ? K.NORM.MATERIALS[part.material] : null;
  const info = {
    scaleText: `${scaleSel[0]}:${scaleSel[1]}`,
    material: part.material ? part.material : null,
    mass: part.props.mass != null ? K.fmtDE(part.props.mass >= 1000 ? part.props.mass / 1000 : part.props.mass, part.props.mass >= 1000 ? 3 : 1) + (part.props.mass >= 1000 ? ' kg' : ' g') : null,
  };
  const tb = titleBlock(S, lay.W, meta, info);
  // place block centred in area
  const bx = lay.areaX0 + (lay.areaX1 - lay.areaX0 - lay.bw) / 2, by = lay.areaY0 + (lay.areaY1 - lay.areaY0 - lay.bh) / 2 + (lay.floor ? lay.areaY1 - lay.areaY0 - mT - Hf * s - gap - Ht * s - mB : 0);
  const frontO = [bx + mL, by + mB + (turned ? 12 : Ht * s + gap)];                 // bottom-left of front view
  const topO = [frontO[0], by + mB];                                  // bottom-left of top view
  const leftO = [frontO[0] + Wf * s + gap, frontO[1]];
  const place = { front: frontO, top: topO, left: leftO };
  const toSheet = (k, u, v) => { const V = views[k]; const o = place[k]; return [o[0] + (u - V.bbox.umin) * s, o[1] + (v - V.bbox.vmin) * s]; };
  for (const k of VIEWS3) drawGeometry(S, views[k], (u, v) => toSheet(k, u, v), s, LW.wide);
  // centre lines and hole callouts
  const holeGroups = { front: new Map(), top: new Map(), left: new Map() };
  const centersDone = new Set();
  for (const f of feats) {
    for (const k of VIEWS3) {
      const B = views[k].B;
      const ad = dot(f.axis, B.d);
      const c0 = [dot(f.c0, B.r), dot(f.c0, B.u)], c1 = [dot(f.c1, B.r), dot(f.c1, B.u)];
      if (Math.abs(Math.abs(ad) - 1) < 1e-3 && f.d) {
        const key = k + ':' + c0.map(x => x.toFixed(3)).join(',');
        const p = toSheet(k, c0[0], c0[1]);
        const r = f.d / 2 * s;
        if (!centersDone.has(key)) {
          centersDone.add(key);
          const e = r + 2.5;
          S.line(p[0] - e, p[1], p[0] + e, p[1], LW.narrow * 0.72, 'chain', 'MITTEL');
          S.line(p[0], p[1] - e, p[0], p[1] + e, LW.narrow * 0.72, 'chain', 'MITTEL');
        }
        if (f.hole) {
          const towardViewer = ad < 0; // axis (bottom→opening) points against view direction
          if (f.thread && towardViewer) S.circle(p[0], p[1], f.thread.d / 2 * s, LW.narrow, 'solid', 100, 370, 'GEWINDE');
          const label = holeLabel(f);
          const g = holeGroups[k];
          if (!g.has(label)) g.set(label, []);
          g.get(label).push({ p, r: (f.thread ? f.thread.d / 2 : f.cbore ? f.cbore.d / 2 : f.d / 2) * s, f, u: c0[0], v: c0[1], vis: towardViewer });
        }
      } else if (Math.abs(ad) < 1e-3) {
        const a = toSheet(k, c0[0], c0[1]), b = toSheet(k, c1[0], c1[1]);
        const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy);
        if (L > 1) {
          const ux = dx / L, uy = dy / L;
          const key = k + ':' + [a, b].map(q => q.map(x => x.toFixed(2)).join(',')).join(';');
          if (!centersDone.has(key)) { centersDone.add(key); S.line(a[0] - ux * 2.5, a[1] - uy * 2.5, b[0] + ux * 2.5, b[1] + uy * 2.5, LW.narrow * 0.72, 'chain', 'MITTEL'); }
        }
      }
    }
  }
  // centre lines of swept paths (pipes, bent profiles, spring axes)
  const bendGroups = new Map();
  for (const l of part.leaves) {
    if (!l.feature || l.feature.type !== 'path' || l.sign < 0) continue;
    const f = K.leafFeature(l);
    for (const k of VIEWS3) {
      const B = views[k].B;
      const pts = f.pts.map(p => toSheet(k, dot(p, B.r), dot(p, B.u)));
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const q of pts) { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]); }
      if (Math.max(x1 - x0, y1 - y0) < 2) continue;
      if (pts.length === 2) { const d = norm([pts[1][0] - pts[0][0], pts[1][1] - pts[0][1], 0]); pts[0] = [pts[0][0] - d[0] * 2.5, pts[0][1] - d[1] * 2.5]; pts[1] = [pts[1][0] + d[0] * 2.5, pts[1][1] + d[1] * 2.5]; }
      S.poly(pts, LW.narrow * 0.72, 'chain', f.closed, 'MITTEL');
      // bend radii (centre line) in the view where the bend plane lies flat
      for (const b of f.bends || []) {
        const nrm = norm(cross(sub(b.mid, b.c), sub(f.pts[Math.min(1, f.pts.length - 1)], b.c)));
        const bp = [toSheet(k, dot(b.c, B.r), dot(b.c, B.u)), toSheet(k, dot(b.mid, B.r), dot(b.mid, B.u))];
        const L2 = Math.hypot(bp[1][0] - bp[0][0], bp[1][1] - bp[0][1]);
        if (Math.abs(L2 - b.r * s) > 0.02 * b.r * s + 0.05) continue; // bend not in the view plane
        const key = 'R' + b.r.toFixed(3) + k;
        bendGroups.set(key, Object.assign(bendGroups.get(key) || { n: 0, k, P: bp[1], r: b.r }, {}));
        bendGroups.get(key).n++;
      }
    }
  }
  let isoMinX = -Infinity, isoMaxY = Infinity;
  const vbox = k => { const V = views[k]; const a = toSheet(k, V.bbox.umin, V.bbox.vmin), b = toSheet(k, V.bbox.umax, V.bbox.vmax); return { x0: a[0], y0: a[1], x1: b[0], y1: b[1] }; };
  if (opts.dims) {
    const fb = views.front.bbox, tbb = views.top.bbox;
    const F = (k, u, v) => toSheet(k, u, v);
    // overall width above front view, height left of front view
    dimLinear(S, F('front', fb.umin, fb.vmax), F('front', fb.umax, fb.vmax), 1, asm ? 17 : 8, K.fmtDE(size[0]));
    if (!turned) dimLinear(S, F('front', fb.umin, fb.vmin), F('front', fb.umin, fb.vmax), 1, 8, K.fmtDE(size[2]));
    // main hole view: the one where most holes are seen along their axis → running dimensions
    let hv = 'top', best = -1;
    for (const k of (turned ? ['front', 'left'] : ['top', 'front', 'left'])) { let n = 0; for (const arr of holeGroups[k].values()) n += arr.length; if (n > best) { best = n; hv = k; } }
    let depthOffset = 8;
    for (const k of (turned ? ['front', 'left'] : ['top', 'front', 'left'])) {
      const holes = [];
      for (const arr of holeGroups[k].values()) holes.push(...arr);
      if (!holes.length) continue;
      const hb = views[k].bbox, vb = vbox(k);
      const o = toSheet(k, hb.umin, hb.vmin);
      const onAxis = h => turned && Math.abs(K.vec.len(K.vec.cross(K.vec.sub(h.f.c0, K.M4.apply(turned.leaf.M, [0, 0, 0])), turned.ax))) < 1e-3;
      const posHoles = holes.filter(h => !onAxis(h));
      const us = uniq(posHoles.map(h => h.u - hb.umin)).filter(x => x > 1e-6);
      const vs = uniq(posHoles.map(h => h.v - hb.vmin)).filter(x => x > 1e-6);
      if (k === hv && k === 'top') {
        if (us.length) dimRunning(S, o, [1, 0], [0, -1], us.map(x => ({ s: x * s, val: x, from: [o[0] + x * s, holes.find(h => Math.abs(h.u - hb.umin - x) < 1e-6).p[1]] })), 9, v => K.fmtDE(v));
        if (vs.length) { dimRunning(S, o, [0, 1], [-1, 0], vs.map(x => ({ s: x * s, val: x, from: [holes.find(h => Math.abs(h.v - hb.vmin - x) < 1e-6).p[0], o[1] + x * s] })), 9, v => K.fmtDE(v)); depthOffset = 22; }
      } else {
        // secondary views: plain position dimensions from the lower-left edges
        let lvl = 0;
        for (const x of us) { const h = holes.find(q => Math.abs(q.u - hb.umin - x) < 1e-6); if (k === 'front') dimLinear(S, [o[0], vb.y1], [o[0] + x * s, vb.y1], 1, 8 + 9 * (++lvl), K.fmtDE(x)); else dimLinear(S, o, [o[0] + x * s, o[1]], -1, 9 + 9 * (lvl++), K.fmtDE(x)); }
        lvl = 0;
        for (const y of vs) { if (k === 'front') dimLinear(S, [o[0], o[1]], [o[0], o[1] + y * s], 1, 8 + 9 * (++lvl), K.fmtDE(y)); else dimLinear(S, [vb.x1, o[1]], [vb.x1, o[1] + y * s], -1, 9 + 9 * (lvl++), K.fmtDE(y)); }
      }
      // callouts: knees outside the view's upper-right corner, stacked
      let i = 0;
      const groups = [...holeGroups[k]].sort((a, b) => b[1][0].p[1] - a[1][0].p[1]);
      for (const [label, arr] of groups) {
        const h = arr.reduce((a, b) => (b.p[0] + b.p[1] > a.p[0] + a.p[1] ? b : a), arr[0]);
        const text = (arr.length > 1 ? arr.length + '× ' : '') + label + (arr.every(q => !q.vis) ? ' (Gegenseite)' : '');
        const w = textWidth(text, TXT.dim) + 2;
        const knee = callout(S, h.p, h.r, vb, i, text, lay.W);
        if (k === 'top') { isoMinX = Math.max(isoMinX, knee[0] + w + 4); isoMaxY = Math.min(isoMaxY, vb.y1 - 2); }
        i++;
      }
    }
    // depth (y) left of top view
    if (!turned) dimLinear(S, F('top', tbb.umin, tbb.vmin), F('top', tbb.umin, tbb.vmax), 1, depthOffset, K.fmtDE(size[1]));
    if (turned) turnedDims(S, turned, views.front, (u, v) => F('front', u, v), s);
    // cylindrical bodies (shafts, bosses, eyes): Ø if the full circle is visible in the axis view, otherwise R
    const doneD = new Set(), bodyGroups = new Map();
    for (const f of feats) {
      if (f.hole || f.type !== 'cyl' || !f.d) continue;
      for (const k of VIEWS3) {
        const B = views[k].B;
        if (Math.abs(Math.abs(dot(f.axis, B.d)) - 1) > 1e-3) continue;
        const c = [dot(f.c0, B.r), dot(f.c0, B.u)], r = f.d / 2;
        const V = views[k];
        let hit = 0, firstHit = null;
        const N = 24;
        for (let j = 0; j < N; j++) {
          const a = (j + 0.5) / N * Math.PI * 2, q = [c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)];
          if (V.visAll.some(g => segDist(q, g) < Math.max(V.px * 2, r * 0.03))) { hit++; if (!firstHit || Math.cos(a) + Math.sin(a) > firstHit.score) firstHit = { a, score: Math.cos(a) + Math.sin(a) }; }
        }
        const key = k + c.map(x => x.toFixed(2)).join(',') + f.d.toFixed(3);
        if (hit < N * 0.2 || doneD.has(key)) continue;
        doneD.add(key);
        const full = hit >= N * 0.9;
        const gk = k + '|' + (full ? 'D' : 'R') + f.d.toFixed(3) + tolText(f.tol);
        const P0 = toSheet(k, c[0] + r * Math.cos(firstHit.a), c[1] + r * Math.sin(firstHit.a));
        if (bodyGroups.has(gk)) { bodyGroups.get(gk).n++; continue; }
        bodyGroups.set(gk, { n: 1, k, P: P0, text: (full ? 'Ø' + K.fmtDE(f.d) : 'R' + K.fmtDE(r)) + tolText(f.tol) });
      }
    }
    for (const g of bodyGroups.values()) {
      const k = g.k;
      {
        const P = g.P;
        const vb = vbox(k);
        const text = (g.n > 1 ? g.n + '× ' : '') + g.text;
        const knee = callout(S, P, 0, vb, holeGroups[k].size, text, lay.W);
        holeGroups[k].set('§' + text + k, []);
        if (k === 'top') { isoMinX = Math.max(isoMinX, knee[0] + textWidth(text, TXT.dim) + 6); isoMaxY = Math.min(isoMaxY, vb.y1 - 2); }
      }
    }
    for (const g of bendGroups.values()) {
      const vb = vbox(g.k), text = (g.n > 1 ? g.n + '× ' : '') + 'R' + K.fmtDE(g.r) + ' (Mittellinie)';
      callout(S, g.P, 0, vb, holeGroups[g.k].size, text, lay.W);
      holeGroups[g.k].set('§b' + text, []);
    }
    if (false) for (const f of feats) { for (const k of []) { let firstHit, full, r, c, key;
        const P = toSheet(k, c[0] + r * Math.cos(firstHit.a), c[1] + r * Math.sin(firstHit.a));
        const vb = vbox(k);
        const knee = [vb.x1 + 5, vb.y1 + 4 + 6.5 * (holeGroups[k].size)];
        const text = (full ? 'Ø' + K.fmtDE(f.d) : 'R' + K.fmtDE(r)) + tolText(f.tol);
        const dx = knee[0] - P[0], dy = knee[1] - P[1], L = Math.hypot(dx, dy);
        S.line(P[0], P[1], knee[0], knee[1]); S.line(knee[0], knee[1], knee[0] + textWidth(text, TXT.dim) + 2, knee[1]);
        S.arrow(P[0], P[1], -dx / L, -dy / L);
        S.text(knee[0] + 1, knee[1] + 1, text, TXT.dim);
        holeGroups[k].set('§' + key, []);
      }
    }
  }
  // iso view in the remaining cell (bottom right), scaled to fit
  if (opts.iso && views.iso) {
    const [Wi, Hi] = ext('iso');
    const cands = [[leftO[0], Math.min(frontO[1] - gap / 2, isoMaxY)], [Math.max(leftO[0], isoMinX), frontO[1] - gap / 2]];
    let cx0 = 0, cy1 = 0, bestF = -1;
    for (const [x0c, y1c] of cands) { const f = Math.min(((lay.ex.length ? bx + lay.bw0 : lay.areaX1) - x0c - 4) / Math.max(Wi, 1e-9), (y1c - (lay.floor || lay.areaY0) - 6) / Math.max(Hi, 1e-9)); if (f > bestF) { bestF = f; cx0 = x0c; cy1 = y1c; } }
    const cx1 = lay.ex.length ? bx + lay.bw0 : lay.areaX1, cy0 = lay.floor || lay.areaY0;
    const availW = cx1 - cx0 - 4, availH = cy1 - cy0 - 6;
    if (availW > 20 && availH > 20) {
      let si = s;
      if (Wi * si > availW || Hi * si > availH) { const fit = Math.min(availW / Wi, availH / Hi); si = (D.SCALES.map(x => x[0] / x[1]).find(x => x <= fit)) || fit; }
      const V = views.iso;
      const ox = cx0 + (availW - Wi * si) / 2, oy = cy0 + 6 + (availH - Hi * si) / 2;
      for (const g of V.vis) S.line(ox + (g[0] - V.bbox.umin) * si, oy + (g[1] - V.bbox.vmin) * si, ox + (g[2] - V.bbox.umin) * si, oy + (g[3] - V.bbox.vmin) * si, LW.wide * 0.7, 'solid', 'SICHTBAR');
      const tI = q => [ox + (q[0] - V.bbox.umin) * si, oy + (q[1] - V.bbox.vmin) * si];
      for (const c of V.curves) S.poly(c.map(tI), LW.wide * 0.7, 'solid', false, 'SICHTBAR');
      for (const e of V.ellipses) { const c = tI([e.cx, e.cy]); S.ellipse(Object.assign({}, e, { cx: c[0], cy: c[1], mx: e.mx * si, my: e.my * si }), LW.wide * 0.7, 'solid', 'SICHTBAR'); }
      for (const c of V.splines) S.spline(Object.assign({}, c, { poles: c.poles.map(tI) }), LW.wide * 0.7, 'solid', 'SICHTBAR');
      for (const a of V.arcs) S.circle(ox + (a.cx - V.bbox.umin) * si, oy + (a.cy - V.bbox.vmin) * si, a.r * si, LW.wide * 0.7, 'solid', a.a0, a.a1, 'SICHTBAR');
      if (Math.abs(si - s) > 1e-9) { const sc = D.SCALES.find(x => Math.abs(x[0] / x[1] - si) < 1e-9); S.text(ox + Wi * si / 2, oy - 5, '(' + (sc ? sc[0] + ':' + sc[1] : K.fmtDE(si, 3)) + ')', TXT.small, { a: 'c' }); }
    }
  }
  // sections and details, stacked to the right of the standard views
  if (lay.ex.length) {
    const X0 = bx + lay.bw0 + gap - 6, origin = new Map(), pos = lay.pack ? lay.pack.pos : lay.ex.map((_, i) => [i * 40, 0]);
    const viewT = V => { const k = VIEWS3.find(n => views[n] === V); return k ? (u, v) => toSheet(k, u, v) : origin.get(V); };
    lay.ex.forEach((it, i) => {
      const x = X0 + pos[i][0], top = lay.areaY1 - pos[i][1];
      if (it.V) {
        const V = it.V, b = V.bbox, x0 = x + 18, y0 = top - it.h + 4;
        const T = (u, v) => [x0 + (u - b.umin) * s, y0 + (v - b.vmin) * s];
        origin.set(V, T);
        drawHatch(S, V, T, s); drawGeometry(S, V, T, s, LW.wide);
        S.text((x0 + T(b.umax, 0)[0]) / 2, top - 6, `${V.section.name}–${V.section.name}`, 5, { a: 'c' });
        // axes of holes and shafts that lie in the plane or point at the viewer
        const { p, n } = V.section.value, seen = new Set();
        for (const f of feats) {
          const c0 = T(dot(f.c0, V.B.r), dot(f.c0, V.B.u)), c1 = T(dot(f.c1, V.B.r), dot(f.c1, V.B.u)), ad = Math.abs(dot(f.axis, n)), h0 = dot(sub(f.c0, p), n), h1 = dot(sub(f.c1, p), n);
          const key = [...c0, ...c1].map(q => q.toFixed(2)).join();
          if (seen.has(key)) continue;
          if (ad < 1e-6 && Math.abs(h0) < 1e-3) { const L = Math.hypot(c1[0] - c0[0], c1[1] - c0[1]) || 1, ux = (c1[0] - c0[0]) / L * 2.5, uy = (c1[1] - c0[1]) / L * 2.5; S.line(c0[0] - ux, c0[1] - uy, c1[0] + ux, c1[1] + uy, LW.narrow * 0.72, 'chain', 'MITTEL'); }
          else if (ad > 1 - 1e-6 && f.d && Math.min(h0, h1) < -1e-6) { const e = f.d / 2 * s + 2.5; S.line(c0[0] - e, c0[1], c0[0] + e, c0[1], LW.narrow * 0.72, 'chain', 'MITTEL'); S.line(c0[0], c0[1] - e, c0[0], c0[1] + e, LW.narrow * 0.72, 'chain', 'MITTEL'); }
          else continue;
          seen.add(key);
        }
        if (opts.dims) {
          const w = wallThickness(V);
          if (w.side) dimLinear(S, T(b.umin, b.vmax), T(b.umin + w.side, b.vmax), 1, 7, K.fmtDE(w.side));
          if (w.bottom) dimLinear(S, T(b.umin, b.vmin), T(b.umin, b.vmin + w.bottom), 1, 8, K.fmtDE(w.bottom));
        }
        // cutting plane in a standard view that looks along it
        const k = ['top', 'front', 'left'].find(q => VIEWS3.includes(q) && Math.abs(dot(n, views[q].B.d)) < 1e-6);
        if (k) sectionMark(S, views[k], (u, v) => toSheet(k, u, v), V.section);
      } else {
        const { det, V, c, r } = it.d, k = det.value.scale, R = r * k, cx = x + R + 2, cy = top - 8 - R;
        const T = (u, v) => [cx + (u - c[0]) * k, cy + (v - c[1]) * k], C = clipView(V, c, r);
        drawHatch(S, C, T, k); drawGeometry(S, C, T, k, LW.wide);
        S.circle(cx, cy, R, LW.narrow, 'solid', 0, 360, 'SCHNITT');
        S.text(cx, top - 5, `${det.name} (${k >= 1 ? K.fmtDE(k) + ':1' : '1:' + K.fmtDE(1 / k)})`, 5, { a: 'c' });
        const T0 = viewT(V);
        if (T0) { const q = T0(c[0], c[1]), e = r * s * Math.SQRT1_2; S.circle(q[0], q[1], r * s, LW.narrow, 'solid', 0, 360, 'SCHNITT'); S.text(q[0] + e + 1.5, q[1] + e + 1, det.name, 5); }
      }
    });
  }
  if (bom) { partsList(S, lay.W, bom); balloons(S, res, bom, views, toSheet, vbox, warnings); }
  // view labels only for the iso view (standard views in method 1 need no labels)
  return { prims: S.p, sheet: { name: sheetName, w: lay.W, h: lay.H }, scale: scaleSel, warnings, part: part.name };
};
// leader with knee outside the view's upper-right corner (or upper-left if it would leave the frame)
function callout(S, P, r, vb, i, text, W) {
  const w = textWidth(text, TXT.dim) + 2;
  let left = vb.x1 + 5 + w > W - 12;
  const knee = left ? [vb.x0 - 5, vb.y1 + 4 + 6.5 * i] : [vb.x1 + 5, vb.y1 + 4 + 6.5 * i];
  const dx = knee[0] - P[0], dy = knee[1] - P[1], L = Math.hypot(dx, dy) || 1;
  const from = [P[0] + dx / L * r, P[1] + dy / L * r];
  S.line(from[0], from[1], knee[0], knee[1]);
  S.line(knee[0], knee[1], knee[0] + (left ? -w : w), knee[1]);
  S.arrow(from[0], from[1], -dx / L, -dy / L);
  S.text(knee[0] + (left ? -1 : 1), knee[1] + 1, text, TXT.dim, { a: left ? 'r' : 'l' });
  return knee;
}
function turnedDims(S, turned, V, F, s) {
  let pts;
  try { pts = JSON.parse(turned.leaf.args.points); } catch (e) { return; }
  const M = turned.leaf.M, B = V.B;
  const P = z => { const p = K.M4.apply(M, [0, 0, z]); return F(dot(p, B.r), dot(p, B.u)); };
  const zs = pts.map(p => +p[1]), zmin = Math.min(...zs), zmax = Math.max(...zs);
  const a = P(zmin), b = P(zmax), L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const ax = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
  let n = [-ax[1], ax[0]]; if (n[1] < 0 || (Math.abs(n[1]) < 1e-9 && n[0] < 0)) n = [-n[0], -n[1]];
  const rmax = Math.max(...pts.map(p => +p[0]));
  // diameters: longest cylindrical segment per radius
  const segs = new Map();
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length];
    if (Math.abs(p[0] - q[0]) < 1e-9 && p[0] > 1e-9 && Math.abs(p[1] - q[1]) > 1e-9) {
      const key = (+p[0]).toFixed(4), l = Math.abs(p[1] - q[1]);
      if (!segs.has(key) || segs.get(key).l < l) segs.set(key, { r: +p[0], l, zm: (p[1] + q[1]) / 2 });
    }
  }
  for (const g of segs.values()) {
    const c = P(g.zm);
    dimLinear(S, [c[0] - n[0] * g.r * s, c[1] - n[1] * g.r * s], [c[0] + n[0] * g.r * s, c[1] + n[1] * g.r * s], 1, 0, 'Ø' + K.fmtDE(2 * g.r));
  }
  // shoulders → running dimensions along the axis, below the view
  const sh = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length];
    if (Math.abs(p[1] - q[1]) < 1e-9 && Math.abs(p[0] - q[0]) > 1e-9 && p[1] > zmin + 1e-6 && p[1] < zmax - 1e-6) sh.push(+p[1] - zmin);
  }
  const u = uniq(sh);
  if (u.length) {
    const o = [a[0] - n[0] * rmax * s, a[1] - n[1] * rmax * s];
    dimRunning(S, o, ax, [-n[0], -n[1]], u.map(z => ({ s: z * s, val: z, from: [o[0] + ax[0] * z * s, o[1] + ax[1] * z * s] })), 9, v => K.fmtDE(v));
  }
}
function segDist(q, g) { const dx = g[2] - g[0], dy = g[3] - g[1], L2 = dx * dx + dy * dy; let t = L2 ? ((q[0] - g[0]) * dx + (q[1] - g[1]) * dy) / L2 : 0; t = Math.max(0, Math.min(1, t)); return Math.hypot(q[0] - g[0] - t * dx, q[1] - g[1] - t * dy); }
function uniq(arr) { const out = []; for (const x of arr.sort((a, b) => a - b)) if (!out.length || Math.abs(out[out.length - 1] - x) > 1e-3) out.push(x); return out; }
function tolText(t) { if (!t) return ''; return ' ' + t.code; }
function holeLabel(f) {
  const depth = f.through ? '' : ', ' + K.fmtDE(f.z1 - f.z0) + ' tief';
  if (f.thread) return f.thread.name + (f.thread.depth ? ', ' + K.fmtDE(f.thread.depth) + ' tief' : ' durchg.');
  if (f.cbore) return 'Ø' + K.fmtDE(f.d) + depth + ', Senkung Ø' + K.fmtDE(f.cbore.d) + '×' + K.fmtDE(f.cbore.t);
  return 'Ø' + K.fmtDE(f.d) + tolText(f.tol) + depth;
}
function clipSeg(p0, p1, bb) {
  let t0 = 0, t1 = 1;
  const d = sub(p1, p0);
  for (let i = 0; i < 3; i++) {
    const mn = bb.min[i] - 1e-6, mx = bb.max[i] + 1e-6;
    if (Math.abs(d[i]) < 1e-12) { if (p0[i] < mn || p0[i] > mx) return null; continue; }
    let a = (mn - p0[i]) / d[i], b = (mx - p0[i]) / d[i];
    if (a > b) { const t = a; a = b; b = t; }
    t0 = Math.max(t0, a); t1 = Math.min(t1, b);
    if (t0 > t1) return null;
  }
  return [add(p0, mulS(d, t0)), add(p0, mulS(d, t1))];
}

// ───────────────────── serializers ─────────────────────
const DASH = { dash: [3, 0.75], chain: [6, 0.75, 0.125, 0.75] }; // ISO 128-2 for d = 0.25 (02.1 / 04.1)
function esc(s) { return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
D.toSVG = function (dw, opts) {
  opts = opts || {};
  const { w, h } = dw.sheet;
  const ink = opts.ink || '#000';
  const Y = y => (h - y).toFixed(3);
  const out = [`<svg xmlns="http://www.w3.org/2000/svg" width="${w}mm" height="${h}mm" viewBox="0 0 ${w} ${h}" font-family="osifont, ISOCPEUR, 'DejaVu Sans', Arial, Helvetica, sans-serif">`];
  if (!opts.transparent) out.push(`<rect width="${w}" height="${h}" fill="${opts.paper || '#fff'}"/>`);
  out.push(`<g stroke="${ink}" fill="none" stroke-linecap="round">`);
  for (const p0 of dw.prims) {
    const p = p0.t === 'spl' ? flatten(p0) : p0;
    if (p.t === 'ell') {
      const da = DASH[p.ls] ? ` stroke-dasharray="${DASH[p.ls].join(' ')}"` : '';
      const A = Math.hypot(p.mx, p.my), Bm = A * p.ratio, rot = -Math.atan2(p.my, p.mx) * 180 / Math.PI;
      if (p.full || p.u1 - p.u0 >= 2 * Math.PI - 1e-6) out.push(`<ellipse cx="${p.cx.toFixed(3)}" cy="${Y(p.cy)}" rx="${A.toFixed(3)}" ry="${Bm.toFixed(3)}" transform="rotate(${rot.toFixed(4)} ${p.cx.toFixed(3)} ${Y(p.cy)})" stroke-width="${p.w}"${da}/>`);
      else {
        const a = ellPt(p, p.u0), b = ellPt(p, p.u1), large = (p.u1 - p.u0) > Math.PI ? 1 : 0;
        out.push(`<path d="M${a[0].toFixed(3)} ${Y(a[1])} A${A.toFixed(3)} ${Bm.toFixed(3)} ${rot.toFixed(4)} ${large} 0 ${b[0].toFixed(3)} ${Y(b[1])}" stroke-width="${p.w}"${da}/>`);
      }
      continue;
    }
    if (p.t === 'l') {
      const da = DASH[p.ls] ? ` stroke-dasharray="${DASH[p.ls].map(x => x * p.w / 0.25).join(' ')}"` : '';
      out.push(`<line x1="${p.x1.toFixed(3)}" y1="${Y(p.y1)}" x2="${p.x2.toFixed(3)}" y2="${Y(p.y2)}" stroke-width="${p.w}"${da}/>`);
    } else if (p.t === 'arc') {
      const da = DASH[p.ls] ? ` stroke-dasharray="${DASH[p.ls].join(' ')}"` : '';
      if (p.a1 - p.a0 >= 359.99) out.push(`<circle cx="${p.cx.toFixed(3)}" cy="${Y(p.cy)}" r="${p.r.toFixed(3)}" stroke-width="${p.w}"${da}/>`);
      else {
        const a0 = p.a0 * Math.PI / 180, a1 = p.a1 * Math.PI / 180;
        const x0 = p.cx + p.r * Math.cos(a0), y0 = p.cy + p.r * Math.sin(a0), x1 = p.cx + p.r * Math.cos(a1), y1 = p.cy + p.r * Math.sin(a1);
        const large = (p.a1 - p.a0) > 180 ? 1 : 0;
        out.push(`<path d="M${x0.toFixed(3)} ${Y(y0)} A${p.r.toFixed(3)} ${p.r.toFixed(3)} 0 ${large} 0 ${x1.toFixed(3)} ${Y(y1)}" stroke-width="${p.w}"${da}/>`);
      }
    } else if (p.t === 'pl') {
      const da = DASH[p.ls] ? ` stroke-dasharray="${DASH[p.ls].map(x => x * p.w / 0.25).join(' ')}"` : '';
      out.push(`<${p.closed ? 'polygon' : 'polyline'} points="${p.pts.map(q => q[0].toFixed(3) + ',' + Y(q[1])).join(' ')}" stroke-width="${p.w}"${da}/>`);
    } else if (p.t === 'tri') {
      out.push(`<path d="M${p.pts.map(q => q[0].toFixed(3) + ' ' + Y(q[1])).join('L')}Z" fill="${ink}" stroke="none"/>`);
    }
  }
  out.push('</g>');
  out.push(`<g fill="${ink}">`);
  for (const p of dw.prims) if (p.t === 'txt') {
    const anchor = p.a === 'c' ? 'middle' : p.a === 'r' ? 'end' : 'start';
    out.push(`<text x="${p.x.toFixed(3)}" y="${Y(p.y)}" font-size="${(p.h * 1.4).toFixed(3)}" text-anchor="${anchor}"${p.bold ? ' font-weight="bold"' : ''}${p.rot ? ` transform="rotate(${(-p.rot).toFixed(3)} ${p.x.toFixed(3)} ${Y(p.y)})"` : ''}>${esc(p.s)}</text>`);
  }
  out.push('</g></svg>');
  return out.join('\n');
};
// cap height h → font size ≈ h / 0.718 (Helvetica cap height)
D.toPDF = function (dw, meta) {
  const { w, h } = dw.sheet;
  const k = 72 / 25.4;
  const f = x => (x * k).toFixed(3);
  const ops = [];
  ops.push('1 J 1 j 0 0 0 RG 0 0 0 rg');
  let curW = -1, curDash = '';
  // circular and elliptical arcs as cubic Béziers (≤ 90° per piece): c + m·cos u + n·sin u
  const bez = (cx, cy, m, n, u0, u1) => {
    const pt = u => [cx + m[0] * Math.cos(u) + n[0] * Math.sin(u), cy + m[1] * Math.cos(u) + n[1] * Math.sin(u)];
    const dv = u => [-m[0] * Math.sin(u) + n[0] * Math.cos(u), -m[1] * Math.sin(u) + n[1] * Math.cos(u)];
    const N = Math.max(1, Math.ceil((u1 - u0) / (Math.PI / 2) - 1e-9)), du = (u1 - u0) / N, kk = 4 / 3 * Math.tan(du / 4);
    let a = pt(u0), o = `${f(a[0])} ${f(a[1])} m`;
    for (let i = 0; i < N; i++) {
      const ua = u0 + du * i, ub = ua + du, b = pt(ub), da = dv(ua), db = dv(ub);
      o += ` ${f(a[0] + kk * da[0])} ${f(a[1] + kk * da[1])} ${f(b[0] - kk * db[0])} ${f(b[1] - kk * db[1])} ${f(b[0])} ${f(b[1])} c`;
      a = b;
    }
    return o + ' S';
  };
  for (const p0 of dw.prims) {
    const p = p0.t === 'spl' ? flatten(p0) : p0;
    if (p.t === 'l' || p.t === 'arc' || p.t === 'pl' || p.t === 'ell') {
      if (p.w !== curW) { ops.push(`${f(p.w)} w`); curW = p.w; }
      const dash = DASH[p.ls] ? `[${DASH[p.ls].map(x => f(x * (p.t !== 'arc' && p.t !== 'ell' ? p.w / 0.25 : 1))).join(' ')}] 0 d` : '[] 0 d';
      if (dash !== curDash) { ops.push(dash); curDash = dash; }
      if (p.t === 'l') ops.push(`${f(p.x1)} ${f(p.y1)} m ${f(p.x2)} ${f(p.y2)} l S`);
      else if (p.t === 'pl') ops.push(`${f(p.pts[0][0])} ${f(p.pts[0][1])} m ` + p.pts.slice(1).map(q => `${f(q[0])} ${f(q[1])} l`).join(' ') + (p.closed ? ' s' : ' S'));
      else if (p.t === 'ell') ops.push(bez(p.cx, p.cy, [p.mx, p.my], [-p.my * p.ratio, p.mx * p.ratio], p.u0, p.u1));
      else ops.push(bez(p.cx, p.cy, [p.r, 0], [0, p.r], p.a0 * Math.PI / 180, p.a1 * Math.PI / 180));
    } else if (p.t === 'tri') ops.push(`${f(p.pts[0][0])} ${f(p.pts[0][1])} m ${f(p.pts[1][0])} ${f(p.pts[1][1])} l ${f(p.pts[2][0])} ${f(p.pts[2][1])} l f`);
  }
  for (const p of dw.prims) if (p.t === 'txt') {
    const size = p.h * 1.4;
    const tw = textWidth(p.s, size) ;
    const shift = p.a === 'c' ? -tw / 2 : p.a === 'r' ? -tw : 0;
    const r = (p.rot || 0) * Math.PI / 180, c = Math.cos(r), s = Math.sin(r);
    const x = p.x + c * shift, y = p.y + s * shift;
    ops.push(`BT /${p.bold ? 'F2' : 'F1'} ${f(size)} Tf ${c.toFixed(5)} ${s.toFixed(5)} ${(-s).toFixed(5)} ${c.toFixed(5)} ${f(x)} ${f(y)} Tm (${pdfStr(p.s)}) Tj ET`);
  }
  const content = latin1(ops.join('\n'));
  const objs = [];
  objs.push('<< /Type /Catalog /Pages 2 0 R >>');
  objs.push('<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${f(w)} ${f(h)}] /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> /Contents 4 0 R >>`);
  objs.push(null); // content stream
  objs.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  objs.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  const title = (meta && meta.titel) || dw.part || 'Zeichnung';
  objs.push(`<< /Title (${pdfStr(title)}) /Producer (Pauls 3D ${K.VERSION}) /Creator (Pauls 3D) >>`);
  const chunks = [];
  let offset = 0;
  const push = b => { chunks.push(b); offset += b.length; };
  push(latin1('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n'));
  const xref = [];
  objs.forEach((o, i) => {
    xref.push(offset);
    if (o === null) {
      push(latin1(`${i + 1} 0 obj\n<< /Length ${content.length} >>\nstream\n`)); push(content); push(latin1('\nendstream\nendobj\n'));
    } else push(latin1(`${i + 1} 0 obj\n${o}\nendobj\n`));
  });
  const xo = offset;
  let x = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (const o of xref) x += String(o).padStart(10, '0') + ' 00000 n \n';
  x += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R /Info ${objs.length} 0 R >>\nstartxref\n${xo}\n%%EOF\n`;
  push(latin1(x));
  return concat(chunks);
};
function pdfStr(s) { return s.replace(/[\\()]/g, m => '\\' + m).replace(/[^\x20-\x7e\xa0-\xff]/g, c => c === '–' ? '\x96' : c === '…' ? '\x85' : c === '·' ? '\xb7' : '?'); }
function latin1(s) { const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); b[i] = c < 256 ? c : 63; } return b; }
function concat(arr) { let n = 0; for (const a of arr) n += a.length; const out = new Uint8Array(n); let o = 0; for (const a of arr) { out.set(a, o); o += a.length; } return out; }
D.latin1 = latin1; D.concat = concat;

// DXF writer. Default R2000 (AC1015): exact ARC/CIRCLE/ELLIPSE/SPLINE, lineweights, $INSUNITS = mm.
// opts.version = 'R12' writes AC1009 for old/simple readers (ellipses and splines become polylines).
const DXF_LAYERS = { RAHMEN: ['CONTINUOUS', 7], SICHTBAR: ['CONTINUOUS', 7], VERDECKT: ['DASHED', 3], MITTEL: ['CENTER', 1], MASS: ['CONTINUOUS', 4], TEXT: ['CONTINUOUS', 7], GEWINDE: ['CONTINUOUS', 2], SCHRAFFUR: ['CONTINUOUS', 8], SCHNITT: ['CONTINUOUS', 1] };
const DXF_LTYPES = [['CONTINUOUS', 'Solid line', []], ['DASHED', '__ __ __', [3, -0.75]], ['CENTER', '____ _ ____', [6, -0.75, 0.125, -0.75]]];
const DXF_LW = [0, 5, 9, 13, 15, 18, 20, 25, 30, 35, 40, 50, 53, 60, 70, 80, 90, 100, 106, 120, 140, 158, 200, 211];
const dxfText = t => t.replace(/Ø/g, '%%c').replace(/±/g, '%%p').replace(/°/g, '%%d');
// Windows-1252 bytes for DXF ($DWGCODEPAGE ANSI_1252); characters outside it become \U+XXXX (R2000+) or '?'
const CP1252 = { '€': 0x80, '‚': 0x82, '„': 0x84, '…': 0x85, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97, '™': 0x99 };
function cp1252(str, unicodeEscapes) {
  const out = [];
  for (const ch of str) {
    const c = ch.codePointAt(0);
    if (c < 0x80 || (c >= 0xa0 && c < 0x100)) out.push(c);
    else if (CP1252[ch]) out.push(CP1252[ch]);
    else if (unicodeEscapes) for (const b of '\\U+' + c.toString(16).toUpperCase().padStart(4, '0')) out.push(b.charCodeAt(0));
    else out.push(63);
  }
  return new Uint8Array(out);
}
D.toDXF = function (dw, opts) {
  return (opts && opts.version === 'R12') ? dxfR12(dw) : dxfR2000(dw);
};
function dxfR12(dw) {
  const L = [];
  const g = (c, v) => { L.push(String(c)); L.push(String(v)); };
  g(0, 'SECTION'); g(2, 'HEADER'); g(9, '$ACADVER'); g(1, 'AC1009'); g(9, '$DWGCODEPAGE'); g(3, 'ANSI_1252'); g(9, '$MEASUREMENT'); g(70, 1);
  g(9, '$EXTMIN'); g(10, 0); g(20, 0); g(30, 0); g(9, '$EXTMAX'); g(10, dw.sheet.w); g(20, dw.sheet.h); g(30, 0); g(9, '$LTSCALE'); g(40, 1); g(0, 'ENDSEC');
  g(0, 'SECTION'); g(2, 'TABLES');
  g(0, 'TABLE'); g(2, 'LTYPE'); g(70, DXF_LTYPES.length);
  for (const [name, desc, pat] of DXF_LTYPES) { g(0, 'LTYPE'); g(2, name); g(70, 0); g(3, desc); g(72, 65); g(73, pat.length); g(40, pat.reduce((a, b) => a + Math.abs(b), 0)); for (const q of pat) g(49, q); }
  g(0, 'ENDTAB');
  g(0, 'TABLE'); g(2, 'LAYER'); g(70, Object.keys(DXF_LAYERS).length);
  for (const [n, [ltn, col]] of Object.entries(DXF_LAYERS)) { g(0, 'LAYER'); g(2, n); g(70, 0); g(62, col); g(6, ltn); }
  g(0, 'ENDTAB');
  g(0, 'TABLE'); g(2, 'STYLE'); g(70, 1); g(0, 'STYLE'); g(2, 'ISO'); g(70, 0); g(40, 0); g(41, 1); g(50, 0); g(71, 0); g(42, 3.5); g(3, 'isocp.shx'); g(4, ''); g(0, 'ENDTAB');
  g(0, 'ENDSEC');
  g(0, 'SECTION'); g(2, 'ENTITIES');
  const n = x => +x.toFixed(4);
  for (const p0 of dw.prims) {
    const p = flatten(p0);
    if (p.t === 'l') { g(0, 'LINE'); g(8, p.layer); if (p.ls === 'dash') g(6, 'DASHED'); if (p.ls === 'chain') g(6, 'CENTER'); g(10, n(p.x1)); g(20, n(p.y1)); g(30, 0); g(11, n(p.x2)); g(21, n(p.y2)); g(31, 0); }
    else if (p.t === 'arc') {
      if (p.a1 - p.a0 >= 359.99) { g(0, 'CIRCLE'); g(8, p.layer); if (p.ls === 'dash') g(6, 'DASHED'); g(10, n(p.cx)); g(20, n(p.cy)); g(30, 0); g(40, n(p.r)); }
      else { g(0, 'ARC'); g(8, p.layer); if (p.ls === 'dash') g(6, 'DASHED'); g(10, n(p.cx)); g(20, n(p.cy)); g(30, 0); g(40, n(p.r)); g(50, n(p.a0 % 360)); g(51, n(p.a1 % 360)); }
    } else if (p.t === 'pl') {
      g(0, 'POLYLINE'); g(8, p.layer); if (p.ls === 'chain') g(6, 'CENTER'); if (p.ls === 'dash') g(6, 'DASHED'); g(66, 1); g(10, 0); g(20, 0); g(30, 0); g(70, p.closed ? 1 : 0);
      for (const q of p.pts) { g(0, 'VERTEX'); g(8, p.layer); g(10, n(q[0])); g(20, n(q[1])); g(30, 0); }
      g(0, 'SEQEND'); g(8, p.layer);
    } else if (p.t === 'tri') { g(0, 'SOLID'); g(8, p.layer); g(10, n(p.pts[0][0])); g(20, n(p.pts[0][1])); g(30, 0); g(11, n(p.pts[1][0])); g(21, n(p.pts[1][1])); g(31, 0); g(12, n(p.pts[2][0])); g(22, n(p.pts[2][1])); g(32, 0); g(13, n(p.pts[2][0])); g(23, n(p.pts[2][1])); g(33, 0); }
    else if (p.t === 'txt') {
      g(0, 'TEXT'); g(8, p.layer); g(7, 'ISO'); g(10, n(p.x)); g(20, n(p.y)); g(30, 0); g(40, p.h); g(1, dxfText(p.s)); if (p.rot) g(50, n(p.rot));
      const ha = p.a === 'c' ? 1 : p.a === 'r' ? 2 : 0;
      if (ha) { g(72, ha); g(11, n(p.x)); g(21, n(p.y)); g(31, 0); }
    }
  }
  g(0, 'ENDSEC'); g(0, 'EOF');
  return cp1252(L.join('\r\n') + '\r\n', false);
}
function dxfR2000(dw) {
  // Structure follows the DXF R2000 reference: every object has a handle (5) and an owner (330),
  // all nine symbol tables exist, model/paper space have block records, blocks and layouts.
  const L = [];
  const g = (c, v) => { L.push(String(c).padStart(3, ' ')); L.push(String(v)); };
  const n = x => +(+x).toFixed(6);
  let next = 0x10;
  const H = () => (next++).toString(16).toUpperCase();
  const W = dw.sheet.w, Hh = dw.sheet.h;
  // fixed handles
  const hRoot = H(), hGroup = H(), hLayoutDict = H(), hPSN = H(), hPSNormal = H();
  const T = {}; for (const t of ['VPORT', 'LTYPE', 'LAYER', 'STYLE', 'VIEW', 'UCS', 'APPID', 'DIMSTYLE', 'BLOCK_RECORD']) T[t] = H();
  const hMS = H(), hPS = H(), hLayModel = H(), hLayPaper = H();
  const lw = w => { const v = Math.round(w * 100); return DXF_LW.reduce((a, b) => Math.abs(b - v) < Math.abs(a - v) ? b : a, 0); };
  const ent = (type, p) => { g(0, type); g(5, H()); g(330, hMS); g(100, 'AcDbEntity'); g(8, p.layer || '0'); if (p.ls === 'dash') g(6, 'DASHED'); else if (p.ls === 'chain') g(6, 'CENTER'); if (p.w) g(370, lw(p.w)); };
  // ── entities first (handles must be known for $HANDSEED)
  const swap = () => L.splice(0, L.length);
  for (const p of dw.prims) {
    if (p.t === 'l') { ent('LINE', p); g(100, 'AcDbLine'); g(10, n(p.x1)); g(20, n(p.y1)); g(30, 0); g(11, n(p.x2)); g(21, n(p.y2)); g(31, 0); }
    else if (p.t === 'arc') {
      const full = p.a1 - p.a0 >= 359.99;
      ent(full ? 'CIRCLE' : 'ARC', p); g(100, 'AcDbCircle'); g(10, n(p.cx)); g(20, n(p.cy)); g(30, 0); g(40, n(p.r));
      if (!full) { g(100, 'AcDbArc'); g(50, n(((p.a0 % 360) + 360) % 360)); g(51, n(((p.a1 % 360) + 360) % 360)); }
    } else if (p.t === 'ell') {
      const full = p.full || p.u1 - p.u0 >= 2 * Math.PI - 1e-9;
      ent('ELLIPSE', p); g(100, 'AcDbEllipse'); g(10, n(p.cx)); g(20, n(p.cy)); g(30, 0); g(11, n(p.mx)); g(21, n(p.my)); g(31, 0);
      g(210, 0); g(220, 0); g(230, 1); g(40, n(Math.min(1, p.ratio))); g(41, full ? 0 : n(p.u0)); g(42, full ? n(2 * Math.PI) : n(p.u1));
    } else if (p.t === 'spl') {
      ent('SPLINE', p); g(100, 'AcDbSpline'); g(210, 0); g(220, 0); g(230, 1);
      g(70, 8 | (p.weights ? 4 : 0)); g(71, p.deg); g(72, p.knots.length); g(73, p.poles.length); g(74, 0);
      g(42, 1e-10); g(43, 1e-10);
      for (const k of p.knots) g(40, n(k));
      if (p.weights) for (const w of p.weights) g(41, n(w));
      for (const q of p.poles) { g(10, n(q[0])); g(20, n(q[1])); g(30, 0); }
    } else if (p.t === 'pl') {
      ent('LWPOLYLINE', p); g(100, 'AcDbPolyline'); g(90, p.pts.length); g(70, p.closed ? 1 : 0); g(43, 0);
      for (const q of p.pts) { g(10, n(q[0])); g(20, n(q[1])); }
    } else if (p.t === 'tri') {
      ent('SOLID', p); g(100, 'AcDbTrace');
      const P = [p.pts[0], p.pts[1], p.pts[2], p.pts[2]];
      P.forEach((q, i) => { g(10 + i, n(q[0])); g(20 + i, n(q[1])); g(30 + i, 0); });
    } else if (p.t === 'txt') {
      ent('TEXT', { layer: p.layer }); g(100, 'AcDbText'); g(10, n(p.x)); g(20, n(p.y)); g(30, 0); g(40, n(p.h)); g(1, dxfText(p.s));
      if (p.rot) g(50, n(p.rot));
      g(7, 'ISO');
      const ha = p.a === 'c' ? 1 : p.a === 'r' ? 2 : 0;
      if (ha) { g(72, ha); g(11, n(p.x)); g(21, n(p.y)); g(31, 0); }
      g(100, 'AcDbText');
    }
  }
  const body = swap();
  // ── header
  g(0, 'SECTION'); g(2, 'HEADER');
  g(9, '$ACADVER'); g(1, 'AC1015'); g(9, '$DWGCODEPAGE'); g(3, 'ANSI_1252');
  g(9, '$INSBASE'); g(10, 0); g(20, 0); g(30, 0);
  g(9, '$EXTMIN'); g(10, 0); g(20, 0); g(30, 0); g(9, '$EXTMAX'); g(10, n(W)); g(20, n(Hh)); g(30, 0);
  g(9, '$LIMMIN'); g(10, 0); g(20, 0); g(9, '$LIMMAX'); g(10, n(W)); g(20, n(Hh));
  g(9, '$LTSCALE'); g(40, 1); g(9, '$MEASUREMENT'); g(70, 1); g(9, '$INSUNITS'); g(70, 4); g(9, '$LWDISPLAY'); g(290, 1);
  const seedAt = L.length; g(9, '$HANDSEED'); g(5, 'FFFF');
  g(0, 'ENDSEC');
  g(0, 'SECTION'); g(2, 'CLASSES'); g(0, 'ENDSEC');
  // ── tables
  g(0, 'SECTION'); g(2, 'TABLES');
  const table = (name, count, extra) => { g(0, 'TABLE'); g(2, name); g(5, T[name]); g(330, 0); g(100, 'AcDbSymbolTable'); g(70, count); if (extra) extra(); };
  const rec = (type, sub, name, flags) => { g(0, type); g(5, H()); g(330, T[type]); g(100, 'AcDbSymbolTableRecord'); g(100, sub); g(2, name); g(70, flags || 0); };
  table('VPORT', 1);
  rec('VPORT', 'AcDbViewportTableRecord', '*Active');
  g(10, 0); g(20, 0); g(11, 1); g(21, 1); g(12, n(W / 2)); g(22, n(Hh / 2)); g(13, 0); g(23, 0); g(14, 10); g(24, 10); g(15, 10); g(25, 10);
  g(16, 0); g(26, 0); g(36, 1); g(17, 0); g(27, 0); g(37, 0); g(40, n(Hh * 1.05)); g(41, n(W / Hh)); g(42, 50); g(43, 0); g(44, 0); g(50, 0); g(51, 0);
  g(71, 0); g(72, 1000); g(73, 1); g(74, 3); g(75, 0); g(76, 0); g(77, 0); g(78, 0); g(281, 0); g(65, 1); g(146, 0);
  g(0, 'ENDTAB');
  table('LTYPE', DXF_LTYPES.length + 2);
  for (const [name, desc, pat] of [['ByBlock', '', []], ['ByLayer', '', []], ...DXF_LTYPES]) {
    rec('LTYPE', 'AcDbLinetypeTableRecord', name); g(3, desc); g(72, 65); g(73, pat.length); g(40, pat.reduce((a, b) => a + Math.abs(b), 0));
    for (const q of pat) { g(49, q); g(74, 0); }
  }
  g(0, 'ENDTAB');
  table('LAYER', Object.keys(DXF_LAYERS).length + 1);
  for (const [name, [ltn, col]] of [['0', ['CONTINUOUS', 7]], ...Object.entries(DXF_LAYERS)]) {
    rec('LAYER', 'AcDbLayerTableRecord', name); g(62, col); g(6, ltn); g(370, -3); g(390, hPSNormal);
  }
  g(0, 'ENDTAB');
  table('STYLE', 2);
  rec('STYLE', 'AcDbTextStyleTableRecord', 'Standard'); g(40, 0); g(41, 1); g(50, 0); g(71, 0); g(42, 2.5); g(3, 'txt'); g(4, '');
  rec('STYLE', 'AcDbTextStyleTableRecord', 'ISO'); g(40, 0); g(41, 1); g(50, 0); g(71, 0); g(42, 3.5); g(3, 'isocp.shx'); g(4, '');
  g(0, 'ENDTAB');
  table('VIEW', 0); g(0, 'ENDTAB');
  table('UCS', 0); g(0, 'ENDTAB');
  table('APPID', 1); rec('APPID', 'AcDbRegAppTableRecord', 'ACAD'); g(0, 'ENDTAB');
  table('DIMSTYLE', 1, () => g(100, 'AcDbDimStyleTable'));
  g(0, 'DIMSTYLE'); g(105, H()); g(330, T.DIMSTYLE); g(100, 'AcDbSymbolTableRecord'); g(100, 'AcDbDimStyleTableRecord'); g(2, 'Standard'); g(70, 0);
  g(0, 'ENDTAB');
  table('BLOCK_RECORD', 2);
  g(0, 'BLOCK_RECORD'); g(5, hMS); g(330, T.BLOCK_RECORD); g(100, 'AcDbSymbolTableRecord'); g(100, 'AcDbBlockTableRecord'); g(2, '*Model_Space'); g(340, hLayModel);
  g(0, 'BLOCK_RECORD'); g(5, hPS); g(330, T.BLOCK_RECORD); g(100, 'AcDbSymbolTableRecord'); g(100, 'AcDbBlockTableRecord'); g(2, '*Paper_Space'); g(340, hLayPaper);
  g(0, 'ENDTAB');
  g(0, 'ENDSEC');
  // ── blocks
  g(0, 'SECTION'); g(2, 'BLOCKS');
  for (const [nm, owner] of [['*Model_Space', hMS], ['*Paper_Space', hPS]]) {
    g(0, 'BLOCK'); g(5, H()); g(330, owner); g(100, 'AcDbEntity'); g(8, '0'); g(100, 'AcDbBlockBegin'); g(2, nm); g(70, 0); g(10, 0); g(20, 0); g(30, 0); g(3, nm); g(1, '');
    g(0, 'ENDBLK'); g(5, H()); g(330, owner); g(100, 'AcDbEntity'); g(8, '0'); g(100, 'AcDbBlockEnd');
  }
  g(0, 'ENDSEC');
  // ── entities
  g(0, 'SECTION'); g(2, 'ENTITIES');
  const head = swap();
  g(0, 'ENDSEC');
  // ── objects
  g(0, 'SECTION'); g(2, 'OBJECTS');
  const dict = (h, owner, entries) => { g(0, 'DICTIONARY'); g(5, h); g(330, owner); g(100, 'AcDbDictionary'); g(281, 1); for (const [k, v] of entries) { g(3, k); g(350, v); } };
  dict(hRoot, 0, [['ACAD_GROUP', hGroup], ['ACAD_LAYOUT', hLayoutDict], ['ACAD_PLOTSTYLENAME', hPSN]]);
  dict(hGroup, hRoot, []);
  dict(hLayoutDict, hRoot, [['Model', hLayModel], ['Layout1', hLayPaper]]);
  g(0, 'ACDBDICTIONARYWDFLT'); g(5, hPSN); g(330, hRoot); g(100, 'AcDbDictionary'); g(281, 1); g(3, 'Normal'); g(350, hPSNormal); g(100, 'AcDbDictionaryWithDefault'); g(340, hPSNormal);
  g(0, 'ACDBPLACEHOLDER'); g(5, hPSNormal); g(330, hPSN);
  const layout = (h, name, tab, block) => {
    g(0, 'LAYOUT'); g(5, h); g(330, hLayoutDict); g(100, 'AcDbPlotSettings'); g(1, ''); g(4, ''); g(6, '');
    g(40, 0); g(41, 0); g(42, 0); g(43, 0); g(44, n(W)); g(45, n(Hh)); g(46, 0); g(47, 0); g(48, 0); g(49, 0); g(140, 0); g(141, 0); g(142, 1); g(143, 1);
    g(70, 1024); g(72, 1); g(73, 0); g(74, 5); g(7, ''); g(75, 16); g(76, 0); g(77, 2); g(78, 300); g(147, 1); g(148, 0); g(149, 0);
    g(100, 'AcDbLayout'); g(1, name); g(70, 1); g(71, tab); g(10, 0); g(20, 0); g(11, n(W)); g(21, n(Hh)); g(12, 0); g(22, 0); g(32, 0);
    g(14, 0); g(24, 0); g(34, 0); g(15, n(W)); g(25, n(Hh)); g(35, 0); g(146, 0); g(13, 0); g(23, 0); g(33, 0);
    g(16, 1); g(26, 0); g(36, 0); g(17, 0); g(27, 1); g(37, 0); g(76, 1); g(330, block);
  };
  layout(hLayModel, 'Model', 0, hMS); layout(hLayPaper, 'Layout1', 1, hPS);
  g(0, 'ENDSEC'); g(0, 'EOF');
  head[seedAt + 3] = next.toString(16).toUpperCase();
  return cp1252(head.join('\r\n') + '\r\n' + (body.length ? body.join('\r\n') + '\r\n' : '') + L.join('\r\n') + '\r\n', true);
}

root.PW3D_D = D;
if (typeof module !== 'undefined' && module.exports) module.exports = D;
})(typeof globalThis !== 'undefined' ? globalThis : this);
