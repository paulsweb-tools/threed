/*
 * Pauls 3D – geometry kernel
 * Language (P3S), evaluator, exact B-rep modelling via OpenCascade, standard parts, source edits.
 * DOM-free: runs in browsers, workers and Node.
 * SPDX-License-Identifier: MPL-2.0
 */
(function (root) {
'use strict';

const K = {};
K.VERSION = '0.9.0';
K.LANG_VERSION = '0.5';

// ───────────────────────────── vector & matrix ─────────────────────────────
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mulS = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = a => Math.hypot(a[0], a[1], a[2]);
const norm = a => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
K.vec = { add, sub, mulS, dot, cross, len, norm, lerp };

// Row-major 4x4 affine matrices, p' = M·p
const M4 = {
  ident: () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
  mul(a, b) {
    const r = new Array(16);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      r[i * 4 + j] = a[i * 4] * b[j] + a[i * 4 + 1] * b[4 + j] + a[i * 4 + 2] * b[8 + j] + a[i * 4 + 3] * b[12 + j];
    }
    return r;
  },
  translate: (x, y, z) => [1, 0, 0, x, 0, 1, 0, y, 0, 0, 1, z, 0, 0, 0, 1],
  scale: (x, y, z) => [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1],
  rotX(d) { const r = d * Math.PI / 180, c = cosE(r), s = sinE(r); return [1, 0, 0, 0, 0, c, -s, 0, 0, s, c, 0, 0, 0, 0, 1]; },
  rotY(d) { const r = d * Math.PI / 180, c = cosE(r), s = sinE(r); return [c, 0, s, 0, 0, 1, 0, 0, -s, 0, c, 0, 0, 0, 0, 1]; },
  rotZ(d) { const r = d * Math.PI / 180, c = cosE(r), s = sinE(r); return [c, -s, 0, 0, s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; },
  apply: (m, p) => [m[0] * p[0] + m[1] * p[1] + m[2] * p[2] + m[3], m[4] * p[0] + m[5] * p[1] + m[6] * p[2] + m[7], m[8] * p[0] + m[9] * p[1] + m[10] * p[2] + m[11]],
  applyDir: (m, p) => [m[0] * p[0] + m[1] * p[1] + m[2] * p[2], m[4] * p[0] + m[5] * p[1] + m[6] * p[2], m[8] * p[0] + m[9] * p[1] + m[10] * p[2]],
  det3: m => m[0] * (m[5] * m[10] - m[6] * m[9]) - m[1] * (m[4] * m[10] - m[6] * m[8]) + m[2] * (m[4] * m[9] - m[5] * m[8]),
  invert(m) {
    const d = M4.det3(m);
    if (Math.abs(d) < 1e-12) return M4.ident();
    const i = 1 / d;
    const a = [
      (m[5] * m[10] - m[6] * m[9]) * i, (m[2] * m[9] - m[1] * m[10]) * i, (m[1] * m[6] - m[2] * m[5]) * i,
      (m[6] * m[8] - m[4] * m[10]) * i, (m[0] * m[10] - m[2] * m[8]) * i, (m[2] * m[4] - m[0] * m[6]) * i,
      (m[4] * m[9] - m[5] * m[8]) * i, (m[1] * m[8] - m[0] * m[9]) * i, (m[0] * m[5] - m[1] * m[4]) * i];
    const t = [m[3], m[7], m[11]];
    return [a[0], a[1], a[2], -(a[0] * t[0] + a[1] * t[1] + a[2] * t[2]),
      a[3], a[4], a[5], -(a[3] * t[0] + a[4] * t[1] + a[5] * t[2]),
      a[6], a[7], a[8], -(a[6] * t[0] + a[7] * t[1] + a[8] * t[2]), 0, 0, 0, 1];
  },
  linear: m => [m[0], m[1], m[2], 0, m[4], m[5], m[6], 0, m[8], m[9], m[10], 0, 0, 0, 0, 1],
  isIdentLinear: m => Math.abs(m[0] - 1) + Math.abs(m[5] - 1) + Math.abs(m[10] - 1) + Math.abs(m[1]) + Math.abs(m[2]) + Math.abs(m[4]) + Math.abs(m[6]) + Math.abs(m[8]) + Math.abs(m[9]) < 1e-9,
};
// exact values at multiples of 90° keep axis-aligned geometry exact
function cosE(r) { const c = Math.cos(r); return Math.abs(c) < 1e-15 ? 0 : Math.abs(Math.abs(c) - 1) < 1e-15 ? Math.sign(c) : c; }
function sinE(r) { const s = Math.sin(r); return Math.abs(s) < 1e-15 ? 0 : Math.abs(Math.abs(s) - 1) < 1e-15 ? Math.sign(s) : s; }
K.M4 = M4;

function hashStr(s) { // FNV-1a, 52 bit-ish via two 32-bit lanes
  let h1 = 0x811c9dc5, h2 = 0x1b873593;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619);
    h2 = Math.imul(h2 ^ c, 2246822507);
  }
  return (h1 >>> 0).toString(36) + (h2 >>> 0).toString(36);
}

K.formatNum = function (v, digits) {
  const d = digits == null ? 3 : digits;
  let s = (Math.round(v * 10 ** d) / 10 ** d).toFixed(d);
  if (s.indexOf('.') >= 0) s = s.replace(/0+$/, '').replace(/\.$/, '');
  if (s === '-0') s = '0';
  return s;
};
// German drawing notation: decimal comma
K.fmtDE = (v, digits) => K.formatNum(v, digits == null ? 2 : digits).replace('.', ',');

// ───────────────────────────── standards data ─────────────────────────────
// All values: mm. Source: secondary literature, MUST be verified against the standards (flag `verify`).
const METRIC = {
  //      d     P     tap    clear fine/med/coarse   ISO 4762 dk  k    s    t     ISO 4032 s   m     ISO 7089 d1    d2   h     DIN 974-1 cb d, depth
  M3: { d: 3, P: 0.5, tap: 2.5, clr: [3.2, 3.4, 3.6], shcs: { dk: 5.5, k: 3, s: 2.5, t: 1.3 }, nut: { s: 5.5, m: 2.4 }, washer: { d1: 3.2, d2: 7, h: 0.5 }, cb: { d: 6.5, t: 3.4 } },
  M4: { d: 4, P: 0.7, tap: 3.3, clr: [4.3, 4.5, 4.8], shcs: { dk: 7, k: 4, s: 3, t: 2 }, nut: { s: 7, m: 3.2 }, washer: { d1: 4.3, d2: 9, h: 0.8 }, cb: { d: 8, t: 4.4 } },
  M5: { d: 5, P: 0.8, tap: 4.2, clr: [5.3, 5.5, 5.8], shcs: { dk: 8.5, k: 5, s: 4, t: 2.5 }, nut: { s: 8, m: 4.7 }, washer: { d1: 5.3, d2: 10, h: 1 }, cb: { d: 10, t: 5.4 } },
  M6: { d: 6, P: 1, tap: 5, clr: [6.4, 6.6, 7], shcs: { dk: 10, k: 6, s: 5, t: 3 }, nut: { s: 10, m: 5.2 }, washer: { d1: 6.4, d2: 12, h: 1.6 }, cb: { d: 11, t: 6.4 } },
  M8: { d: 8, P: 1.25, tap: 6.8, clr: [8.4, 9, 10], shcs: { dk: 13, k: 8, s: 6, t: 4 }, nut: { s: 13, m: 6.8 }, washer: { d1: 8.4, d2: 16, h: 1.6 }, cb: { d: 15, t: 8.6 } },
  M10: { d: 10, P: 1.5, tap: 8.5, clr: [10.5, 11, 12], shcs: { dk: 16, k: 10, s: 8, t: 5 }, nut: { s: 16, m: 8.4 }, washer: { d1: 10.5, d2: 20, h: 2 }, cb: { d: 18, t: 10.6 } },
  M12: { d: 12, P: 1.75, tap: 10.2, clr: [13, 13.5, 14.5], shcs: { dk: 18, k: 12, s: 10, t: 6 }, nut: { s: 18, m: 10.8 }, washer: { d1: 13, d2: 24, h: 2.5 }, cb: { d: 20, t: 12.6 } },
  M16: { d: 16, P: 2, tap: 14, clr: [17, 17.5, 18.5], shcs: { dk: 24, k: 16, s: 14, t: 8 }, nut: { s: 24, m: 14.8 }, washer: { d1: 17, d2: 30, h: 3 }, cb: { d: 26, t: 16.6 } },
  M20: { d: 20, P: 2.5, tap: 17.5, clr: [21, 22, 24], shcs: { dk: 30, k: 20, s: 17, t: 10 }, nut: { s: 30, m: 18 }, washer: { d1: 21, d2: 37, h: 3 }, cb: { d: 33, t: 20.6 } },
};
const FIT_CLASS = { fein: 0, mittel: 1, grob: 2, fine: 0, medium: 1, coarse: 2 };

// ISO 286-1/-2 subset, nominal sizes up to 120 mm, values in µm
const ISO286_RANGES = [3, 6, 10, 18, 30, 50, 80, 120];
const IT = {
  5: [4, 5, 6, 8, 9, 11, 13, 15], 6: [6, 8, 9, 11, 13, 16, 19, 22], 7: [10, 12, 15, 18, 21, 25, 30, 35],
  8: [14, 18, 22, 27, 33, 39, 46, 54], 9: [25, 30, 36, 43, 52, 62, 74, 87], 10: [40, 48, 58, 70, 84, 100, 120, 140],
  11: [60, 75, 90, 110, 130, 160, 190, 220], 12: [100, 120, 150, 180, 210, 250, 300, 350], 13: [140, 180, 220, 270, 330, 390, 460, 540],
};
// fundamental deviations of shafts (µm): f,g = es; k,n,p = ei (k valid for IT4..IT7)
const SHAFT_DEV = {
  f: { es: [-6, -10, -13, -16, -20, -25, -30, -36] }, g: { es: [-2, -4, -5, -6, -7, -9, -10, -12] }, h: { es: [0, 0, 0, 0, 0, 0, 0, 0] },
  k: { ei: [0, 1, 1, 1, 2, 2, 2, 3] }, n: { ei: [4, 8, 10, 12, 15, 17, 20, 23] }, p: { ei: [6, 12, 15, 18, 22, 26, 32, 37] },
};
const HOLE_DEV = { F: [6, 10, 13, 16, 20, 25, 30, 36], G: [2, 4, 5, 6, 7, 9, 10, 12], H: [0, 0, 0, 0, 0, 0, 0, 0] }; // EI
K.iso286 = function (nominal, code) {
  const m = /^([A-Za-z]{1,2})(\d{1,2})$/.exec(String(code).trim());
  if (!m || !(nominal > 0) || nominal > 120) return null;
  const letter = m[1], grade = +m[2];
  const ri = ISO286_RANGES.findIndex(r => nominal <= r);
  if (ri < 0 || !IT[grade]) return null;
  const it = IT[grade][ri];
  let lo, hi;
  if (letter === 'js' || letter === 'JS') { lo = -it / 2; hi = it / 2; }
  else if (HOLE_DEV[letter]) { lo = HOLE_DEV[letter][ri]; hi = lo + it; }
  else if (SHAFT_DEV[letter]) {
    const d = SHAFT_DEV[letter];
    if (d.es) { hi = d.es[ri]; lo = hi - it; } else { lo = d.ei[ri]; hi = lo + it; }
  } else return null;
  return { lo: lo / 1000, hi: hi / 1000, it: it / 1000, verify: true };
};
K.ISO2768 = { // general tolerances, linear (±mm) by range upper bound
  ranges: [3, 6, 30, 120, 400, 1000, 2000],
  f: [0.05, 0.05, 0.1, 0.15, 0.2, 0.3, 0.5], m: [0.1, 0.1, 0.2, 0.3, 0.5, 0.8, 1.2], c: [0.2, 0.3, 0.5, 0.8, 1.2, 2, 3],
};

const MATERIALS = {
  'S235JR': { rho: 7.85, color: '#8a9099', label: 'Baustahl S235JR' },
  'C45': { rho: 7.85, color: '#7f868f', label: 'Vergütungsstahl C45' },
  '1.4301': { rho: 7.9, color: '#a9b0b8', label: 'Edelstahl X5CrNi18-10 (1.4301)' },
  'EN AW-6060': { rho: 2.7, color: '#b9c2cc', label: 'Aluminium EN AW-6060' },
  'EN AW-7075': { rho: 2.81, color: '#aeb8c4', label: 'Aluminium EN AW-7075' },
  'CuZn39Pb3': { rho: 8.47, color: '#c9a64a', label: 'Messing CuZn39Pb3' },
  'POM': { rho: 1.41, color: '#e8e4dc', label: 'POM (Polyoxymethylen)' },
  'PA6': { rho: 1.14, color: '#ddd6c2', label: 'PA6 (Polyamid)' },
  'PLA': { rho: 1.24, color: '#4f8fd6', label: 'PLA (3D-Druck)' },
  'PETG': { rho: 1.27, color: '#5bb39a', label: 'PETG (3D-Druck)' },
  'ABS': { rho: 1.04, color: '#d9884a', label: 'ABS' },
  '8.8': { rho: 7.85, color: '#5d636b', label: 'Stahl, Festigkeitsklasse 8.8' },
};
const COLORS = { rot: '#d64545', gruen: '#3fa45b', grün: '#3fa45b', blau: '#3d7bd9', gelb: '#e3c23a', orange: '#e38a2e', grau: '#8a9099', schwarz: '#333333', weiss: '#f2f2f2', weiß: '#f2f2f2', violett: '#8a5bd6' };
K.NORM = { METRIC, MATERIALS, COLORS };

// ───────────────────────────── lexer ─────────────────────────────
K.VIEW_KEYWORDS = new Set(['section', 'detail', 'check']);
const KEYWORDS = new Set(['param', 'let', 'part', 'meta', 'fn', 'for', 'in', 'true', 'false']);
const UNITS = { mm: 1, cm: 10, m: 1000, in: 25.4, deg: 1 };
const OPS3 = [];
const OPS2 = ['..', '==', '!=', '<=', '>=', '&&', '||'];
const OPS1 = '+-*/%^()[]{},.=<>!&|?:;';

function SyntaxErr(msg, s, e) { const er = new Error(msg); er.s = s; er.e = e; er.p3s = true; return er; }

function lex(src, errs) {
  const toks = [];
  const fail = (msg, a, b) => { if (errs) errs.push({ msg, s: a, e: b }); else throw SyntaxErr(msg, a, b); };
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i];
    if (c === '\n') { toks.push({ t: 'nl', s: i, e: i + 1 }); i++; continue; }
    if (c === ' ' || c === '\t' || c === '\r') { i++; continue; }
    if (c === '#' || (c === '/' && src[i + 1] === '/')) { while (i < n && src[i] !== '\n') i++; continue; }
    if (c === '/' && src[i + 1] === '*') { const j = src.indexOf('*/', i + 2); i = j < 0 ? n : j + 2; continue; }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] || ''))) {
      const m = /^(?:\d+(?:\.(?!\.)\d*)?|\.\d+)(?:[eE][+-]?\d+)?/.exec(src.slice(i, i + 40));
      let j = i + m[0].length;
      let unit = null;
      const um = /^(mm|cm|deg|in|m)(?![A-Za-z0-9_])/.exec(src.slice(j, j + 4));
      if (um) { unit = um[1]; j += um[1].length; } else if (src[j] === '°') { unit = 'deg'; j++; }
      toks.push({ t: 'num', v: parseFloat(m[0]) * (unit ? UNITS[unit] : 1), raw: m[0], unit, s: i, e: j });
      i = j; continue;
    }
    if (/[A-Za-z_À-ɏ]/.test(c)) {
      let j = i + 1;
      while (j < n && /[A-Za-z0-9_À-ɏ]/.test(src[j])) j++;
      const w = src.slice(i, j);
      toks.push({ t: KEYWORDS.has(w) ? w : 'id', v: w, s: i, e: j });
      i = j; continue;
    }
    if (c === '"' || c === "'") {
      let j = i + 1, out = '';
      while (j < n && src[j] !== c && src[j] !== '\n') {
        if (src[j] === '\\' && j + 1 < n) { const x = src[j + 1]; out += x === 'n' ? '\n' : x; j += 2; } else out += src[j++];
      }
      if (src[j] !== c) { fail('Zeichenkette nicht geschlossen', i, j); toks.push({ t: 'str', v: out, s: i, e: j }); i = j; continue; }
      toks.push({ t: 'str', v: out, s: i, e: j + 1 });
      i = j + 1; continue;
    }
    const two = src.substr(i, 2);
    if (OPS2.includes(two)) { toks.push({ t: two, s: i, e: i + 2 }); i += 2; continue; }
    if (OPS1.includes(c)) { toks.push({ t: c, s: i, e: i + 1 }); i++; continue; }
    fail(`Unerwartetes Zeichen „${c}“`, i, i + 1); i++;
  }
  // drop newlines inside brackets and for line continuations
  const out = [];
  const open = []; // open brackets; inside { } line ends separate the entries (sketch, body of a function)
  const contAfter = new Set(['+', '-', '*', '/', '%', '^', '&', '|', '=', ',', '(', '[', '{', '?', ':', '..', '==', '!=', '<', '>', '<=', '>=', '&&', '||', '!', '.']);
  const contBefore = new Set(['.', '+', '-', '*', '/', '&', '|', '?', ':', ')', ']', '}', '..', '&&', '||']);
  for (let k = 0; k < toks.length; k++) {
    const t = toks[k];
    if ('([{'.includes(t.t)) open.push(t.t);
    if (')]}'.includes(t.t)) open.pop();
    if (t.t === 'nl') {
      // a statement keyword at the start of a line always begins a new statement (error recovery)
      let nk = k + 1;
      while (nk < toks.length && toks[nk].t === 'nl') nk++;
      // (not after an operator or comma: `- let x = …` / `(let x = …` is an inline binding)
      const pv = out.length ? out[out.length - 1] : null;
      if (open.length && nk < toks.length && ['part', 'param', 'let', 'meta', 'fn'].includes(toks[nk].t) && !(toks[nk + 1] && toks[nk + 1].t === '=') && !(toks[nk].t === 'let' && pv && contAfter.has(pv.t))) open.length = open.lastIndexOf('{') + 1;
      if (open.length && open[open.length - 1] !== '{') continue;
      const prev = out.length ? out[out.length - 1] : null;
      if (!prev || prev.t === 'nl') continue;
      if (contAfter.has(prev.t)) continue;
      let nx = k + 1;
      while (nx < toks.length && toks[nx].t === 'nl') nx++;
      if (nx < toks.length && contBefore.has(toks[nx].t)) continue;
    }
    out.push(t);
  }
  out.push({ t: 'eof', s: n, e: n });
  return out;
}
K.lex = lex;

// ───────────────────────────── parser ─────────────────────────────
function parse(src) {
  const errors = [];
  const toks = lex(src, errors);
  let p = 0;
  let blocks = 0; // nesting of function bodies in { }
  const peek = (o = 0) => toks[Math.min(p + o, toks.length - 1)];
  const at = t => toks[p].t === t;
  const next = () => toks[p++];
  const expect = (t, what) => {
    if (!at(t)) { const k = toks[p]; throw SyntaxErr(`Erwartet ${what || '„' + t + '“'}`, k.s, Math.max(k.e, k.s + 1)); }
    return next();
  };
  const endStmt = () => {
    if (at('nl') || at(';')) { next(); return; }
    if (at('eof') || (blocks && at('}'))) return;
    const k = toks[p];
    throw SyntaxErr('Zeilenende erwartet', k.s, k.e);
  };

  function program() {
    const body = [];
    while (!at('eof')) {
      if (at('nl') || at(';')) { next(); continue; }
      const p0 = p;
      try { body.push(statement()); }
      catch (e) {
        if (!e.p3s) throw e;
        errors.push({ msg: e.message, s: e.s, e: e.e });
        if (p === p0) next();
        while (!at('eof') && !at('nl') && !at(';')) next();
      }
    }
    return { k: 'prog', body, s: 0, e: src.length, errors };
  }
  function statement() {
    const t = peek();
    if (t.t === 'param' || t.t === 'let' || t.t === 'meta') {
      next();
      const id = expect('id', 'einen Namen');
      expect('=');
      const v = expr();
      let range = null;
      if (t.t === 'param' && at('in')) { next(); range = rangeExpr(); }
      const node = { k: t.t, name: id.v, nameS: id.s, nameE: id.e, v, range, s: t.s, e: (range || v).e };
      endStmt();
      return node;
    }
    if (t.t === 'part') {
      next();
      let name, nameNode;
      if (at('str') || at('id')) { const nt = next(); name = nt.v; nameNode = { s: nt.s, e: nt.e }; } else throw SyntaxErr('Name des Teils erwartet', peek().s, peek().e);
      expect('=');
      const v = expr();
      const node = { k: 'part', name, nameNode, v, s: t.s, e: v.e };
      endStmt();
      return node;
    }
    if (t.t === 'fn') {
      next();
      const id = expect('id', 'einen Funktionsnamen');
      expect('(');
      const params = [];
      while (!at(')')) {
        const pn = expect('id', 'einen Parameternamen');
        let def = null;
        if (at('=')) { next(); def = expr(); }
        params.push({ name: pn.v, def });
        if (!at(')')) expect(',');
      }
      expect(')');
      if (at('{')) {
        const b = block();
        const node = { k: 'fn', name: id.v, params, body: b, s: t.s, e: b.e };
        endStmt();
        return node;
      }
      expect('=', '„=“ oder „{“');
      const body = expr();
      const node = { k: 'fn', name: id.v, params, body, s: t.s, e: body.e };
      endStmt();
      return node;
    }
    // use "Document" as name: another document as a module
    if (t.t === 'id' && t.v === 'use' && peek(1).t === 'str') {
      next();
      const nt = next(), as = expect('id', '„as“ und einen Namen');
      if (as.v !== 'as') throw SyntaxErr('Erwartet „as“, z. B. use "Winkel" as winkel', as.s, as.e);
      const id = expect('id', 'einen Namen');
      const node = { k: 'use', doc: nt.v, docNode: { s: nt.s, e: nt.e }, name: id.v, nameS: id.s, nameE: id.e, s: t.s, e: id.e };
      endStmt();
      return node;
    }
    // document "Name" { … }: the script of a used document, embedded so that the file is complete
    if (t.t === 'id' && t.v === 'document' && peek(1).t === 'str' && peek(2).t === '{') {
      next();
      const nt = next(), lb = next();
      let depth = 1;
      while (depth && !at('eof')) { const k = next(); if (k.t === '{') depth++; else if (k.t === '}') depth--; }
      if (depth) throw SyntaxErr('Das eingebettete Dokument ist nicht geschlossen, „}“ fehlt', lb.s, lb.e);
      const rb = toks[p - 1];
      const node = { k: 'document', name: nt.v, nameNode: { s: nt.s, e: nt.e }, lb: lb.s, rb: rb.s, s: t.s, e: rb.e };
      endStmt();
      return node;
    }
    // section, detail and check are only keywords in front of a string, so they stay usable as names
    if (t.t === 'id' && K.VIEW_KEYWORDS.has(t.v) && peek(1).t === 'str') {
      next();
      const nt = next();
      expect('=');
      const v = expr();
      const node = { k: t.v, name: nt.v, nameNode: { s: nt.s, e: nt.e }, v, s: t.s, e: v.e };
      endStmt();
      return node;
    }
    if (t.t === 'id' && peek(1).t === '=') {
      next(); next();
      const v = expr();
      const node = { k: 'let', name: t.v, nameS: t.s, nameE: t.e, v, s: t.s, e: v.e };
      endStmt();
      return node;
    }
    const v = expr();
    const node = { k: 'expr', v, s: v.s, e: v.e };
    endStmt();
    return node;
  }
  // body of a function: bindings, one per line; the last line is the result
  function block() {
    const lb = expect('{'), body = [];
    blocks++;
    try {
      while (!at('}')) {
        if (at('nl') || at(';')) { next(); continue; }
        const t = peek(), p0 = p;
        if (at('eof') || ['part', 'param', 'meta'].includes(t.t)) throw SyntaxErr('Die Funktion ist nicht geschlossen, „}“ fehlt', lb.s, lb.e);
        try {
          const st = statement();
          if (!['let', 'fn', 'expr'].includes(st.k)) throw SyntaxErr('In einer Funktion sind nur Namen, Funktionen und das Ergebnis möglich', st.s, st.e);
          body.push(st);
        } catch (e) {
          if (!e.p3s) throw e;
          errors.push({ msg: e.message, s: e.s, e: e.e });
          if (p === p0) next();
          while (!at('eof') && !at('nl') && !at(';') && !at('}')) next();
        }
      }
    } finally { blocks--; }
    const rb = next();
    return { k: 'block', body, lb: lb.s, rb: rb.s, s: lb.s, e: rb.e };
  }
  function expr() { return ternary(); }
  function ternary() {
    const c = orE();
    if (at('?')) {
      next();
      const a = expr();
      expect(':');
      const b = expr();
      return { k: 'cond', c, a, b, s: c.s, e: b.e };
    }
    return c;
  }
  function binLeft(sub, ops) {
    return function () {
      let a = sub();
      while (ops.includes(peek().t)) {
        const op = next();
        const b = sub();
        a = { k: 'bin', op: op.t, a, b, opS: op.s, s: a.s, e: b.e };
      }
      return a;
    };
  }
  const mulE = binLeft(unary, ['*', '/', '%', '&']);
  const addE = binLeft(mulE, ['+', '-', '|']);
  function rangeExpr() {
    const a = addE();
    if (at('..')) { next(); const b = addE(); return { k: 'range', a, b, s: a.s, e: b.e }; }
    return a;
  }
  function cmpE() {
    const a = rangeExpr();
    if (['==', '!=', '<', '>', '<=', '>='].includes(peek().t)) { const op = next(); const b = rangeExpr(); return { k: 'bin', op: op.t, a, b, opS: op.s, s: a.s, e: b.e }; }
    return a;
  }
  const andE = binLeft(cmpE, ['&&']);
  const orE = binLeft(andE, ['||']);
  function unary() {
    if (at('-') || at('!')) { const op = next(); const a = unary(); return { k: 'un', op: op.t, a, s: op.s, e: a.e }; }
    if (at('+')) { next(); return unary(); }
    return pow();
  }
  function pow() {
    let a = postfix();
    // implicit multiplication: a number written directly before a name or "(" (2t, 3(a + b), 0.5M8.d)
    // multiplies, binding tighter than * and /; units win (2mm, 1in), so 2m is 2 metres, not 2·m
    if (a.k === 'num' && !a.unit && peek().s === a.e && (at('id') || at('('))) {
      const b = pow();
      return { k: 'bin', op: '*', a, b, implicit: true, s: a.s, e: b.e };
    }
    if (at('^')) { next(); const b = unary(); return { k: 'bin', op: '^', a, b, s: a.s, e: b.e }; }
    return a;
  }
  function args() {
    const lp = expect('(');
    const list = [];
    while (!at(')')) {
      let name = null, s = peek().s;
      if ((at('id') || at('fn') || at('part')) && peek(1).t === '=') { name = next().v; next(); }
      const v = expr();
      list.push({ name, v, s, e: v.e });
      if (!at(')')) expect(',', '„,“ oder „)“');
    }
    const rp = expect(')');
    return { list, lp: lp.s, rp: rp.s };
  }
  function postfix() {
    let a = primary();
    if (a.k === 'num') return a; // 2(…) and 2t are implicit products (see pow), not calls
    for (;;) {
      if (at('.')) {
        next();
        const id = expect('id', 'einen Methodennamen');
        const mem = { k: 'mem', obj: a, name: id.v, s: a.s, e: id.e, nameS: id.s };
        if (at('(')) { const ar = args(); a = { k: 'call', fn: mem, args: ar.list, lp: ar.lp, rp: ar.rp, s: a.s, e: ar.rp + 1 }; } else a = mem;
      } else if (at('(')) {
        const ar = args();
        a = { k: 'call', fn: a, args: ar.list, lp: ar.lp, rp: ar.rp, s: a.s, e: ar.rp + 1 };
      } else if (at('[')) {
        next();
        const i = expr();
        const rb = expect(']');
        a = { k: 'idx', obj: a, i, s: a.s, e: rb.e };
      } else break;
    }
    return a;
  }
  // sketch { … }: points, lines, conditions and dimensions, one per line
  function sketch() {
    const t = next(), lb = expect('{'), body = [];
    while (!at('}')) {
      if (at('nl') || at(';')) { next(); continue; }
      if (at('eof') || ['part', 'param', 'let', 'meta', 'fn'].includes(peek().t)) throw SyntaxErr('Die Skizze ist nicht geschlossen, „}“ fehlt', lb.s, lb.e);
      const p0 = p;
      try {
        const a = peek();
        if (a.t === 'id' && peek(1).t === '=') { next(); next(); const v = expr(); body.push({ k: 'skdef', name: a.v, nameS: a.s, nameE: a.e, v, s: a.s, e: v.e }); }
        else { const v = expr(); body.push({ k: 'skrule', v, s: v.s, e: v.e }); }
        if (!at('nl') && !at(';') && !at('}')) throw SyntaxErr('Zeilenende erwartet', peek().s, peek().e);
      } catch (e) {
        if (!e.p3s) throw e;
        errors.push({ msg: e.message, s: e.s, e: e.e });
        if (p === p0) next();
        while (!at('eof') && !at('nl') && !at(';') && !at('}')) next();
      }
    }
    const rb = next();
    return { k: 'sketch', body, lb: lb.s, rb: rb.s, s: t.s, e: rb.e };
  }
  function primary() {
    const t = peek();
    if (t.t === 'id' && t.v === 'sketch' && peek(1).t === '{') return sketch();
    if (t.t === 'num') { next(); return { k: 'num', v: t.v, raw: t.raw, unit: t.unit, s: t.s, e: t.e }; }
    if (t.t === 'str') { next(); return { k: 'str', v: t.v, s: t.s, e: t.e }; }
    if (t.t === 'true' || t.t === 'false') { next(); return { k: 'bool', v: t.t === 'true', s: t.s, e: t.e }; }
    if (t.t === 'id') { next(); return { k: 'id', name: t.v, s: t.s, e: t.e }; }
    if (t.t === 'let') {
      // inline binding: `- let bore1 = cbore(M8).at(12, 12, t)` names an intermediate value.
      // The value binds tighter than + - * /: use parentheses for a whole expression.
      next();
      const id = expect('id', 'einen Namen');
      expect('=');
      const v = unary();
      return { k: 'letx', name: id.v, nameS: id.s, nameE: id.e, v, s: t.s, e: v.e };
    }
    if (t.t === '(') {
      next();
      if (at(')')) { const r = next(); return { k: 'vec', items: [], tuple: true, s: t.s, e: r.e }; }
      const a = expr();
      if (at(',')) { // tuple: (x, y, z) – one element needs a trailing comma: (5,)
        const items = [a];
        while (at(',')) { next(); if (at(')')) break; items.push(expr()); }
        const r = expect(')', '„,“ oder „)“');
        return { k: 'vec', items, tuple: true, s: t.s, e: r.e };
      }
      const r = expect(')');
      return { k: 'paren', a, s: t.s, e: r.e };
    }
    if (t.t === '[') {
      next();
      const items = [];
      while (!at(']')) { items.push(expr()); if (!at(']')) expect(',', '„,“ oder „]“'); }
      const r = expect(']');
      return { k: 'vec', items, s: t.s, e: r.e };
    }
    if (t.t === 'for') {
      next();
      const id = expect('id', 'eine Zählvariable');
      expect('in');
      const it = rangeExpr();
      expect(':');
      const body = expr();
      return { k: 'for', v: id.v, it, body, s: t.s, e: body.e };
    }
    throw SyntaxErr(t.t === 'eof' ? 'Unerwartetes Ende' : `Unerwartetes „${src.slice(t.s, t.e) || t.t}“`, t.s, Math.max(t.e, t.s + 1));
  }
  const ast = program();
  linkAST(ast);
  return ast;
}
K.parse = parse;
// parent links (not enumerable, so they have to be made again when a tree was copied)
K.linkAST = linkAST;
function linkAST(ast) {
  (function link(node, parent) {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { node.forEach(x => link(x, parent)); return; }
    if (node.k) Object.defineProperty(node, 'parent', { value: parent, writable: true, enumerable: false });
    for (const key of ['body', 'v', 'range', 'a', 'b', 'c', 'fn', 'obj', 'i', 'items', 'it']) if (node[key] && typeof node[key] === 'object') link(node[key], node.k ? node : parent);
    if (node.args) node.args.forEach(x => { link(x.v, node); });
    if (node.params) node.params.forEach(x => x.def && link(x.def, node));
  })(ast, null);
  return ast;
}

// ───────────────────────────── exact geometry (OpenCascade B-rep) ─────────────────────────────
// Bodies are kept as exact boundary representations (planes, cylinders, cones, spheres, tori, B-splines;
// lines, circles, arcs). Triangles are produced only for display, picking and mesh exports.
let oc = null;
K.setOCC = function (o) { oc = o; };
K.hasOCC = () => !!oc;
const del = (...xs) => { for (const x of xs) if (x && typeof x.delete === 'function') { try { x.delete(); } catch (e) { /* already freed */ } } };
function zone() { const list = []; const z = x => (list.push(x), x); z.free = () => { for (const x of list) del(x); list.length = 0; }; return z; }
const segCount = (d, fn) => fn ? Math.max(3, Math.round(fn)) : Math.max(24, Math.min(96, Math.round(d * 2.4 / 4) * 4));
function signedArea2(pts) { let a = 0; for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; }
const hashOf = s => oc.ReplicadShapeHasher.HashCode(s, 2147483647);
const occMsg = e => { try { if (oc && typeof WebAssembly !== 'undefined' && WebAssembly.Exception && e instanceof WebAssembly.Exception && oc.getExceptionMessage) return 'OpenCascade: ' + oc.getExceptionMessage(e).filter(Boolean).join(' – '); } catch (x) { /* ignore */ } return e && e.message || String(e); };
K.occMsg = occMsg;
const PR = z => z(new oc.Message_ProgressRange());

// ── 2D cross-sections: exact segments (line / 3-point arc / full circle) plus a sampled outline ──
function sampleSegs2(segs) {
  const out = [];
  for (const s of segs) {
    if (s.t === 'line') out.push(s.a);
    else if (s.t === 'circle') { const n = segCount(2 * s.r); for (let i = 0; i < n; i++) { const t = i / n * Math.PI * 2; out.push([s.c[0] + s.r * Math.cos(t), s.c[1] + s.r * Math.sin(t)]); } }
    else if (s.t === 'arc') { for (const p of arcPoints2(s, 8)) out.push(p); out.pop(); }
  }
  return out;
}
function circleFrom3(a, m, b) { // 2D circumcircle
  const ax = a[0], ay = a[1], bx = m[0], by = m[1], cx = b[0], cy = b[1];
  const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
  const ux = ((ax * ax + ay * ay) * (by - cy) + (bx * bx + by * by) * (cy - ay) + (cx * cx + cy * cy) * (ay - by)) / d;
  const uy = ((ax * ax + ay * ay) * (cx - bx) + (bx * bx + by * by) * (ax - cx) + (cx * cx + cy * cy) * (bx - ax)) / d;
  return { c: [ux, uy], r: Math.hypot(ax - ux, ay - uy) };
}
function arcPoints2(s, n) {
  const { c, r } = circleFrom3(s.a, s.m, s.b);
  const ang = p => Math.atan2(p[1] - c[1], p[0] - c[0]);
  let a0 = ang(s.a), am = ang(s.m), a1 = ang(s.b);
  const norm2 = x => ((x % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  const ccw = norm2(am - a0) < norm2(a1 - a0);
  const sweep = ccw ? norm2(a1 - a0) : -norm2(a0 - a1);
  const k = Math.max(n, Math.ceil(Math.abs(sweep) / (Math.PI / 24)));
  const pts = [];
  for (let i = 0; i <= k; i++) { const t = a0 + sweep * i / k; pts.push([c[0] + r * Math.cos(t), c[1] + r * Math.sin(t)]); }
  return pts;
}
class Profile {
  // open: why a sketch encloses no area (then there are no contours)
  constructor(contours, open) { // contours: arrays of segments; first = outer
    this.open = open || null;
    this.exact = contours.map((segs, i) => {
      const pts = sampleSegs2(segs), a = signedArea2(pts);
      return (i === 0 ? a < 0 : a > 0) ? reverseSegs(segs) : segs;
    });
    this.contours = this.exact.map(sampleSegs2);
  }
  bbox() { if (this.open) return [0, 0, 0, 0]; let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const p of this.contours[0]) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); } return [x0, y0, x1, y1]; }
  map(f) { if (this.open) return this; return new Profile(this.exact.map(segs => segs.map(s => s.t === 'circle' ? { t: 'circle', c: f(s.c), r: s.r } : s.t === 'arc' ? { t: 'arc', a: f(s.a), m: f(s.m), b: f(s.b) } : { t: 'line', a: f(s.a), b: f(s.b) }))); }
  key() { return JSON.stringify(this.exact).replace(/(\d\.\d{6})\d+/g, '$1'); }
  area() { if (this.open) return 0; let a = signedArea2(this.contours[0]); for (const h of this.contours.slice(1)) a += signedArea2(h); return a; }
  isCircle() { const e = this.exact; return e.length === 1 && e[0].length === 1 && e[0][0].t === 'circle' ? e[0][0] : null; }
}
function reverseSegs(segs) { return segs.slice().reverse().map(s => s.t === 'line' ? { t: 'line', a: s.b, b: s.a } : s.t === 'arc' ? { t: 'arc', a: s.b, m: s.m, b: s.a } : s); }
const polySegs = pts => pts.map((p, i) => ({ t: 'line', a: p, b: pts[(i + 1) % pts.length] }));
K.Profile = Profile;
K.arcPoints2 = arcPoints2;
function inPoly(p, poly) { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; }
// do the outlines (closed polygons) cross each other or themselves? Touching neighbours do not count
function polysCross(polys) {
  const E = [];
  polys.forEach((P, k) => P.forEach((a, i) => { const b = P[(i + 1) % P.length]; E.push({ a, b, k, i, n: P.length, x0: Math.min(a[0], b[0]), x1: Math.max(a[0], b[0]) }); }));
  E.sort((p, q) => p.x0 - q.x0);
  const side = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  for (let i = 0; i < E.length; i++) for (let j = i + 1; j < E.length && E[j].x0 <= E[i].x1; j++) {
    const p = E[i], q = E[j], gap = Math.abs(p.i - q.i);
    if (p.k === q.k && (gap === 1 || gap === p.n - 1)) continue;
    if (side(p.a, p.b, q.a) * side(p.a, p.b, q.b) < 0 && side(q.a, q.b, p.a) * side(q.a, q.b, p.b) < 0) return true;
  }
  return false;
}

// ── 3D paths: exact segments (line / 3-point arc / circle / spline) plus sampled points ──
class Path3 {
  constructor(segs, pts, closed, extra) { this.segs = segs; this.pts = pts; this.closed = !!closed; Object.assign(this, { axis: null, bends: [], ctrl: null }, extra || {}); }
  map(f) {
    const fd = (c, n) => norm(sub(f(add(c, n)), f(c)));
    const segs = this.segs.map(s => {
      if (s.t === 'line') return { t: 'line', a: f(s.a), b: f(s.b) };
      if (s.t === 'arc') return { t: 'arc', a: f(s.a), m: f(s.m), b: f(s.b) };
      if (s.t === 'circle') return { t: 'circle', c: f(s.c), n: fd(s.c, s.n), r: s.r, x: s.x ? fd(s.c, s.x) : null };
      if (s.t === 'helix') {
        const ax = fd(s.c, s.ax), x = fd(s.c, s.x), y = fd(s.c, cross(s.ax, s.x));
        return Object.assign({}, s, { c: f(s.c), ax, x, hand: s.hand * Math.sign(dot(cross(ax, x), y) || 1) });
      }
      return { t: 'spline', pts: s.pts.map(f) };
    });
    return new Path3(segs, this.pts.map(f), this.closed, { axis: this.axis && this.axis.map(f), bends: this.bends.map(b => ({ r: b.r, mid: f(b.mid), c: f(b.c) })), ctrl: this.ctrl && this.ctrl.map(f) });
  }
  key() { return JSON.stringify(this.segs).replace(/(\d\.\d{6})\d+/g, '$1'); }
  length() { let L = 0; for (let i = 1; i < this.pts.length; i++) L += len(sub(this.pts[i], this.pts[i - 1])); if (this.closed) L += len(sub(this.pts[0], this.pts[this.pts.length - 1])); return L; }
  start() { return this.pts[0]; }
  end() { return this.pts[this.pts.length - 1]; }
}
K.Path3 = Path3;
function rotAbout(v, axis, ang) { const c = Math.cos(ang), s = Math.sin(ang); return add(add(mulS(v, c), mulS(cross(axis, v), s)), mulS(axis, dot(axis, v) * (1 - c))); }
// polyline with filleted corners → exact lines and arcs (bend radius); legs shared by two bends give half each
function filletPath(pts, r, closed, bends) {
  const n = pts.length, segs = [], samp = [];
  const corner = i => !(!closed && (i === 0 || i === n - 1)) && r > 0;
  const T = []; // trimmed corner data
  for (let i = 0; i < n; i++) {
    if (!corner(i)) { T.push({ s: pts[i], e: pts[i] }); continue; }
    const V = pts[i], A = pts[(i - 1 + n) % n], C = pts[(i + 1) % n];
    const a = norm(sub(V, A)), c = norm(sub(C, V));
    const dl = Math.acos(Math.max(-1, Math.min(1, dot(a, c))));
    if (dl < 1e-6) { T.push({ s: V, e: V }); continue; }
    let rr = r, L = rr * Math.tan(dl / 2);
    const shareIn = closed || i - 1 > 0 ? 0.5 : 1, shareOut = closed || i + 1 < n - 1 ? 0.5 : 1;
    const maxL = Math.min(len(sub(V, A)) * shareIn, len(sub(C, V)) * shareOut);
    if (L > maxL + 1e-9) { L = maxL; rr = L / Math.tan(dl / 2); bends.reduced = Math.min(bends.reduced || Infinity, rr); }
    const S0 = sub(V, mulS(a, L)), E0 = add(V, mulS(c, L));
    const Cc = add(V, mulS(norm(sub(c, a)), rr / Math.cos(dl / 2)));
    const mid = add(Cc, mulS(norm(add(sub(S0, Cc), sub(E0, Cc))), rr));
    bends.push({ r: rr, c: Cc, mid });
    const k = Math.max(2, Math.ceil(dl / (6 * Math.PI / 180))), arcPts = [];
    const u0 = sub(S0, Cc), u1 = sub(E0, Cc);
    for (let j = 0; j <= k; j++) { const t = j / k; arcPts.push(add(Cc, mulS(add(mulS(u0, Math.sin((1 - t) * dl)), mulS(u1, Math.sin(t * dl))), 1 / Math.sin(dl)))); }
    T.push({ s: S0, e: E0, arc: { t: 'arc', a: S0, m: mid, b: E0 }, arcPts });
  }
  const last = closed ? n : n - 1;
  for (let i = 0; i < last; i++) {
    const cur = T[i], nx = T[(i + 1) % n];
    if (cur.arc) { segs.push(cur.arc); samp.push(...cur.arcPts.slice(0, -1)); }
    else samp.push(cur.s);
    if (len(sub(nx.s, cur.e)) > 1e-9) segs.push({ t: 'line', a: cur.e, b: nx.s });
  }
  if (closed) { if (T[0].arc && false) samp.push(T[0].s); }
  else { const lt = T[n - 1]; samp.push(lt.s); }
  return { segs, pts: samp };
}

// ── OCC helpers ──
const G = {
  pnt: (z, p) => z(new oc.gp_Pnt(p[0], p[1], p[2])),
  dir: (z, d) => z(new oc.gp_Dir(d[0], d[1], d[2])),
  vec: (z, v) => z(new oc.gp_Vec(v[0], v[1], v[2])),
  ax2: (z, p, n, x) => x ? z(new oc.gp_Ax2(G.pnt(z, p), G.dir(z, n), G.dir(z, x))) : z(new oc.gp_Ax2(G.pnt(z, p), G.dir(z, n))),
  edge3(z, s) { // segment → TopoDS_Edge
    if (s.t === 'line') return z(new oc.BRepBuilderAPI_MakeEdge(G.pnt(z, s.a), G.pnt(z, s.b))).Edge();
    if (s.t === 'arc') { const mk = z(new oc.GC_MakeArcOfCircle(G.pnt(z, s.a), G.pnt(z, s.m), G.pnt(z, s.b))); return z(new oc.BRepBuilderAPI_MakeEdge(z(mk.Value()))).Edge(); }
    if (s.t === 'circle') { const circ = z(new oc.gp_Circ(G.ax2(z, s.c, s.n, s.x || undefined), s.r)); return z(new oc.BRepBuilderAPI_MakeEdge(circ)).Edge(); }
    if (s.t === 'helix') {
      // exact helix: a straight line in the (angle, height) parameter plane of a cylinder
      const ax3 = z(new oc.gp_Ax3(G.pnt(z, s.c), G.dir(z, s.ax), G.dir(z, s.x)));
      const surf = z(new oc.Geom_CylindricalSurface(ax3, s.r));
      const du = 2 * Math.PI * s.hand, L = Math.hypot(du, s.pitch);
      const line = z(new oc.Geom2d_Line(z(new oc.gp_Pnt2d(du * s.u0, s.pitch * s.u0)), z(new oc.gp_Dir2d(du, s.pitch))));
      const e = z(new oc.BRepBuilderAPI_MakeEdge(line, surf, 0, L * (s.u1 - s.u0))).Edge();
      oc.BRepLib.BuildCurves3d(e);
      return e;
    }
    if (s.t === 'spline') {
      const arr = z(new oc.NCollection_Array1_gp_Pnt(1, s.pts.length));
      s.pts.forEach((p, i) => arr.SetValue(i + 1, G.pnt(z, p)));
      const bs = z(new oc.GeomAPI_PointsToBSpline(arr, 3, 8, oc.GeomAbs_Shape.GeomAbs_C2, 1e-4));
      return z(new oc.BRepBuilderAPI_MakeEdge(z(bs.Curve()))).Edge();
    }
    throw new Error('unknown segment ' + s.t);
  },
  wire(z, segs3) { const mw = z(new oc.BRepBuilderAPI_MakeWire()); for (const s of segs3) mw.Add(z(G.edge3(z, s))); if (!mw.IsDone()) throw new Error('Kontur ist nicht geschlossen oder nicht zusammenhängend'); return z(mw.Wire()); },
  face(z, segs3) { const mf = z(new oc.BRepBuilderAPI_MakeFace(G.wire(z, segs3), true)); if (!mf.IsDone()) throw new Error('Querschnitt ist nicht eben'); return z(mf.Face()); },
  segs2to3(segs, f) { return segs.map(s => { if (s.t === 'line') return { t: 'line', a: f(s.a), b: f(s.b) }; if (s.t === 'arc') return { t: 'arc', a: f(s.a), m: f(s.m), b: f(s.b) }; const c = f(s.c), ex = sub(f([s.c[0] + 1, s.c[1]]), c), ey = sub(f([s.c[0], s.c[1] + 1]), c); return { t: 'circle', c, n: norm(cross(ex, ey)), x: norm(ex), r: s.r }; }); },
  bool(op, a, b) {
    const z = zone();
    try {
      const B = op === 'union' ? oc.BRepAlgoAPI_Fuse : op === 'diff' ? oc.BRepAlgoAPI_Cut : oc.BRepAlgoAPI_Common;
      const mk = z(new B(a, b, PR(z)));
      mk.Build(PR(z));
      if (!mk.IsDone() || mk.HasErrors()) throw new Error('Boolesche Operation fehlgeschlagen');
      return mk.Shape();
    } finally { z.free(); }
  },
  // one boolean operation with several tools: much faster than one operation per tool
  boolMany(op, a, tools) {
    const z = zone();
    try {
      const la = z(new oc.NCollection_List_TopoDS_Shape()), lt = z(new oc.NCollection_List_TopoDS_Shape());
      la.Append(a); for (const t of tools) lt.Append(t);
      const mk = z(new (op === 'union' ? oc.BRepAlgoAPI_Fuse : oc.BRepAlgoAPI_Cut)());
      mk.SetArguments(la); mk.SetTools(lt);
      mk.Build(PR(z));
      if (!mk.IsDone() || mk.HasErrors()) throw new Error('Boolesche Operation fehlgeschlagen');
      return mk.Shape();
    } finally { z.free(); }
  },
  transform(shape, m) {
    const z = zone();
    try {
      const t = z(new oc.gp_Trsf());
      if (M4.det3(m) < 0) { // mirror (possibly combined): decompose as mirror(X) · (m · mirror(X))
        const mx = z(new oc.gp_Trsf()); mx.SetMirror(G.ax2(z, [0, 0, 0], [1, 0, 0]));
        const r = M4.mul(m, M4.scale(-1, 1, 1));
        t.SetValues(r[0], r[1], r[2], r[3], r[4], r[5], r[6], r[7], r[8], r[9], r[10], r[11]);
        t.Multiply(mx);
      } else t.SetValues(m[0], m[1], m[2], m[3], m[4], m[5], m[6], m[7], m[8], m[9], m[10], m[11]);
      const mk = z(new oc.BRepBuilderAPI_Transform(shape, t, true, false));
      return mk.Shape();
    } finally { z.free(); }
  },
  box(x, y, z0, center) { const z = zone(); try { return z(new oc.BRepPrimAPI_MakeBox(G.pnt(z, center ? [-x / 2, -y / 2, -z0 / 2] : [0, 0, 0]), x, y, z0)).Shape(); } finally { z.free(); } },
  cyl(r, h, z0) { const z = zone(); try { return z(new oc.BRepPrimAPI_MakeCylinder(G.ax2(z, [0, 0, z0 || 0], [0, 0, 1]), r, h)).Shape(); } finally { z.free(); } },
  sphere(r) { const z = zone(); try { return z(new oc.BRepPrimAPI_MakeSphere(r)).Shape(); } finally { z.free(); } },
  // revolve a closed (r, z) outline (exact segments) around Z
  revolveSegs(segs2) {
    const z = zone();
    try {
      const f = G.face(z, G.segs2to3(segs2, p => [p[0], 0, p[1]]));
      const ax = z(new oc.gp_Ax1(G.pnt(z, [0, 0, 0]), G.dir(z, [0, 0, 1])));
      return z(new oc.BRepPrimAPI_MakeRevol(f, ax, 2 * Math.PI, false)).Shape();
    } finally { z.free(); }
  },
  revolvePts(pts) { const P = []; for (const p of pts) if (!P.length || Math.hypot(p[0] - P[P.length - 1][0], p[1] - P[P.length - 1][1]) > 1e-9) P.push(p); if (Math.hypot(P[0][0] - P[P.length - 1][0], P[0][1] - P[P.length - 1][1]) < 1e-9) P.pop(); return G.revolveSegs(polySegs(P)); },
  cone(r1, r2, h, z0) { const pts = [[0, z0], [r1, z0], [r2, z0 + h], [0, z0 + h]].filter((p, i, a) => i === 0 || p[0] > 0 || a[i - 1][0] > 0); return G.revolvePts(pts); },
  prismContour(segs2, h) { const z = zone(); try { const f = G.face(z, G.segs2to3(segs2, p => [p[0], p[1], 0])); return z(new oc.BRepPrimAPI_MakePrism(f, G.vec(z, [0, 0, h]), false, true)).Shape(); } finally { z.free(); } },
  prism(prof, h) { let s = G.prismContour(prof.exact[0], h); for (const hole of prof.exact.slice(1)) { const t = G.prismContour(hole, h + 2); const t2 = G.transform(t, M4.translate(0, 0, -1)); const r = G.bool('diff', s, t2); del(s, t, t2); s = r; } return s; },
  sweepContour(segs2, path, frame) {
    const z = zone();
    try {
      const [P0, nn, b, t0] = frame;
      const spine = G.wire(z, path.segs);
      const prof = G.wire(z, G.segs2to3(segs2, p => add(P0, add(mulS(nn, p[0]), mulS(b, p[1])))));
      const ps = z(new oc.BRepOffsetAPI_MakePipeShell(spine));
      ps.SetMode(false);
      ps.SetTransitionMode(oc.BRepBuilderAPI_TransitionMode.BRepBuilderAPI_RightCorner);
      ps.Add(prof, false, false);
      ps.Build(PR(z));
      if (!ps.IsDone()) throw new Error('Austragung fehlgeschlagen (Querschnitt zu groß für den Biegeradius?)');
      ps.MakeSolid();
      return ps.Shape();
    } finally { z.free(); }
  },
  // walls of thickness t inside the shape; the faces in "open" are left out. Without open faces: closed cavity
  shell(shape, open, t) {
    const v0 = G.volume(shape), J = oc.GeomAbs_JoinType;
    // the join type decides which corner geometry OCCT can build; a wrong result is detected, not shown
    for (const join of [J.GeomAbs_Intersection, J.GeomAbs_Arc]) {
      const z = zone();
      let r = null;
      try {
        const l = z(new oc.NCollection_List_TopoDS_Shape()); for (const f of open) l.Append(f);
        const mk = z(new oc.BRepOffsetAPI_MakeThickSolid());
        mk.MakeThickSolidByJoin(shape, l, -t, 1e-3, oc.BRepOffset_Mode.BRepOffset_Skin, false, false, join, false, PR(z));
        if (mk.IsDone()) r = mk.Shape();
        if (r && !open.length) { const inner = r; r = Math.abs(G.volume(inner)) < v0 * (1 - 1e-9) ? G.bool('diff', shape, inner) : null; del(inner); }
        const v = r ? G.volume(r) : 0;
        if (r && v > 1e-9 && v < v0 * (1 - 1e-9) && G.valid(r)) return r;
      } catch (e) { /* next join type */ } finally { z.free(); }
      if (r) del(r);
    }
    return null;
  },
  // solid through closed contours; sections = [segs3, …]
  loft(sections, ruled) {
    const z = zone();
    try {
      const mk = z(new oc.BRepOffsetAPI_ThruSections(true, ruled, 1e-6));
      mk.CheckCompatibility(true);
      for (const segs of sections) mk.AddWire(G.wire(z, segs));
      mk.Build(PR(z));
      if (!mk.IsDone()) throw new Error('Übergang zwischen den Querschnitten nicht möglich');
      return mk.Shape();
    } finally { z.free(); }
  },
  // tilt the side faces of a prism (z = 0…h) by deg around their edges at z = 0; positive: material gets smaller upwards
  taper(shape, deg) {
    const z = zone();
    try {
      const mk = z(new oc.BRepOffsetAPI_DraftAngle(shape)), pln = z(new oc.gp_Pln(G.pnt(z, [0, 0, 0]), G.dir(z, [0, 0, 1])));
      let failed = false;
      G.explore(shape, 'face', f => {
        z(f);
        const p = G.facePlane(f);
        if (p && Math.abs(p.n[2]) > 0.5) return;
        mk.Add(f, G.dir(z, [0, 0, 1]), deg * Math.PI / 180, pln, true);
        if (!mk.AddDone()) failed = true;
      });
      if (!failed) mk.Build(PR(z));
      if (failed || !mk.IsDone()) throw new Error('Schräge nicht möglich (Winkel oder Höhe zu groß?)');
      return mk.Shape();
    } finally { z.free(); }
  },
  distance(a, b) {
    const z = zone();
    try { const d = z(new oc.BRepExtrema_DistShapeShape()); d.LoadS1(a); d.LoadS2(b); d.Perform(PR(z)); if (!d.IsDone()) throw new Error('Abstand nicht berechenbar'); return d.Value(); } finally { z.free(); }
  },
  fillet(shape, edges, r, chamfer) {
    const z = zone();
    try {
      const mk = chamfer ? z(new oc.BRepFilletAPI_MakeChamfer(shape)) : z(new oc.BRepFilletAPI_MakeFillet(shape, oc.ChFi3d_FilletShape.ChFi3d_Rational));
      for (const e of edges) mk.Add(r, e);
      mk.Build(PR(z));
      if (!mk.IsDone()) throw new Error(chamfer ? 'Fase nicht möglich (zu groß?)' : 'Rundung nicht möglich (Radius zu groß?)');
      return mk.Shape();
    } finally { z.free(); }
  },
  unify(shape) { const z = zone(); try { const u = z(new oc.ShapeUpgrade_UnifySameDomain(shape, true, true, false)); u.Build(); return u.Shape(); } catch (e) { return null; } finally { z.free(); } },
  bbox(shape) {
    const z = zone();
    try { const b = z(new oc.Bnd_Box()); oc.BRepBndLib.Add(shape, b, false); if (b.IsVoid()) return null; const p = z(b.CornerMin()), q = z(b.CornerMax()); return { min: [p.X(), p.Y(), p.Z()], max: [q.X(), q.Y(), q.Z()] }; } finally { z.free(); }
  },
  volume(shape) { const z = zone(); try { const v = z(new oc.GProp_GProps()); oc.BRepGProp.VolumeProperties(shape, v, false, false, false); return v.Mass(); } finally { z.free(); } },
  valid(shape) { const z = zone(); try { return z(new oc.BRepCheck_Analyzer(shape, true, false, false)).IsValid(); } finally { z.free(); } },
  // plane of a planar face with the normal pointing out of the material, null for curved faces
  facePlane(face) {
    const z = zone();
    try {
      const a = z(new oc.BRepAdaptor_Surface(face, true));
      if (a.GetType() !== oc.GeomAbs_SurfaceType.GeomAbs_Plane) return null;
      const p = z(new oc.gp_Pnt(0, 0, 0)), v = z(new oc.gp_Vec(0, 0, 0));
      z(new oc.BRepGProp_Face(face, false)).Normal(0, 0, p, v);
      const n = norm([v.X(), v.Y(), v.Z()]).map(c => Math.abs(c) < 1e-12 ? 0 : Math.abs(Math.abs(c) - 1) < 1e-12 ? Math.sign(c) : c);
      return { p: [p.X(), p.Y(), p.Z()], n };
    } finally { z.free(); }
  },
  props(shape) {
    const z = zone();
    try {
      const v = z(new oc.GProp_GProps()); oc.BRepGProp.VolumeProperties(shape, v, false, false, false);
      const s = z(new oc.GProp_GProps()); oc.BRepGProp.SurfaceProperties(shape, s, false, false);
      const c = z(v.CentreOfMass());
      const valid = z(new oc.BRepCheck_Analyzer(shape, true, false, false)).IsValid();
      return { volume: v.Mass(), area: s.Mass(), com: [c.X(), c.Y(), c.Z()], valid };
    } finally { z.free(); }
  },
  explore(shape, type, f) {
    const z = zone();
    try {
      const T = type === 'face' ? oc.TopAbs_ShapeEnum.TopAbs_FACE : type === 'edge' ? oc.TopAbs_ShapeEnum.TopAbs_EDGE : oc.TopAbs_ShapeEnum.TopAbs_SOLID;
      const ex = z(new oc.TopExp_Explorer(shape, T, oc.TopAbs_ShapeEnum.TopAbs_SHAPE));
      const seen = new Set();
      while (ex.More()) {
        const cur = ex.Current(), h = hashOf(cur);
        if (!seen.has(h)) { seen.add(h); f(type === 'face' ? oc.TopoDS.Face(cur) : type === 'edge' ? oc.TopoDS.Edge(cur) : cur, h); }
        del(cur);
        ex.Next();
      }
    } finally { z.free(); }
  },
  // analytic signature of a face's surface, for attributing faces to the elements they came from
  faceSig(face) {
    const z = zone();
    try {
      const a = z(new oc.BRepAdaptor_Surface(face, true)), t = a.GetType(), S = oc.GeomAbs_SurfaceType;
      const P = p => [p.X(), p.Y(), p.Z()];
      if (t === S.GeomAbs_Plane) { const pl = z(a.Plane()), ax = z(pl.Axis()); return { t: 'pl', n: P(z(ax.Direction())), p: P(z(pl.Location())) }; }
      if (t === S.GeomAbs_Cylinder) { const c = z(a.Cylinder()), ax = z(c.Axis()); return { t: 'cy', n: P(z(ax.Direction())), p: P(z(ax.Location())), r: c.Radius() }; }
      if (t === S.GeomAbs_Cone) { const c = z(a.Cone()), ax = z(c.Axis()); return { t: 'co', n: P(z(ax.Direction())), p: P(z(c.Apex())), a: Math.abs(c.SemiAngle()) }; }
      if (t === S.GeomAbs_Sphere) { const c = z(a.Sphere()); return { t: 'sp', p: P(z(c.Location())), r: c.Radius() }; }
      if (t === S.GeomAbs_Torus) { const c = z(a.Torus()), ax = z(c.Axis()); return { t: 'to', n: P(z(ax.Direction())), p: P(z(ax.Location())), R: c.MajorRadius(), r: c.MinorRadius() }; }
      return { t: 'other' };
    } catch (e) { return { t: 'other' }; } finally { z.free(); }
  },
  edgeInfo(edge) {
    const z = zone();
    try {
      const a = z(new oc.BRepAdaptor_Curve(edge)), t = a.GetType(), C = oc.GeomAbs_CurveType;
      const f = a.FirstParameter(), l = a.LastParameter();
      const P = u => { const p = z(a.Value(u)); return [p.X(), p.Y(), p.Z()]; };
      const info = { a: P(f), b: P(l), m: P((f + l) / 2) };
      if (t === C.GeomAbs_Line) info.kind = 'line';
      else if (t === C.GeomAbs_Circle) { const c = z(a.Circle()), ax = z(c.Axis()), loc = z(c.Location()), d = z(ax.Direction()); info.kind = 'circle'; info.c = [loc.X(), loc.Y(), loc.Z()]; info.n = [d.X(), d.Y(), d.Z()]; info.r = c.Radius(); }
      else info.kind = 'curve';
      const N = info.kind === 'line' ? 1 : 24; info.pts = []; for (let i = 0; i <= N; i++) info.pts.push(P(f + (l - f) * i / N));
      info.degenerate = oc.BRep_Tool.Degenerated(edge);
      return info;
    } finally { z.free(); }
  },
  mesh(shape, defl) {
    const md = oc.ReplicadMeshExtractor.extract(shape, defl, 0.25, false);
    try {
      const buf = () => oc.wasmMemory.buffer;
      const pos = new Float32Array(buf(), md.getVerticesPtr(), md.getVerticesSize()).slice();
      const nrm = new Float32Array(buf(), md.getNormalsPtr(), md.getNormalsSize()).slice();
      const tri = new Uint32Array(buf(), md.getTrianglesPtr(), md.getTrianglesSize()).slice();
      const groups = new Int32Array(buf(), md.getFaceGroupsPtr(), md.getFaceGroupsSize()).slice();
      return { pos, nrm, tri, groups };
    } finally { del(md); }
  },
  edgeMesh(shape, defl) {
    const md = oc.ReplicadEdgeMeshExtractor.extract(shape, defl, 0.25);
    try {
      const buf = () => oc.wasmMemory.buffer;
      const lines = new Float32Array(buf(), md.getLinesPtr(), md.getLinesSize()).slice();
      const groups = new Int32Array(buf(), md.getEdgeGroupsPtr(), md.getEdgeGroupsSize()).slice();
      return { lines, groups };
    } finally { del(md); }
  },
  pointDist(shape, p) {
    const z = zone();
    try { const v = z(new oc.BRepBuilderAPI_MakeVertex(G.pnt(z, p))).Vertex(); z(v); const d = z(new oc.BRepExtrema_DistShapeShape()); d.LoadS1(v); d.LoadS2(shape); d.Perform(PR(z)); return d.IsDone() ? d.Value() : Infinity; } catch (e) { return Infinity; } finally { z.free(); }
  },
};
K.G = G;
// transform a face signature by a rigid (+uniform scale, mirror) matrix
function sigXf(s, m) {
  if (!s || s.t === 'other') return s;
  const sc = len(M4.applyDir(m, [1, 0, 0]));
  const o = { t: s.t };
  if (s.n) o.n = norm(M4.applyDir(m, s.n));
  if (s.p) o.p = M4.apply(m, s.p);
  if (s.r != null) o.r = s.r * sc;
  if (s.R != null) o.R = s.R * sc;
  if (s.a != null) o.a = s.a;
  return o;
}
function sigMatch(f, l, tol) {
  if (!f || !l || f.t !== l.t || f.t === 'other') return false;
  const par = (a, b) => Math.abs(Math.abs(dot(a, b)) - 1) < 1e-6;
  const onLine = (p, q, n) => len(cross(sub(p, q), n)) < tol;
  switch (f.t) {
    case 'pl': return par(f.n, l.n) && Math.abs(dot(sub(f.p, l.p), l.n)) < tol;
    case 'cy': return par(f.n, l.n) && Math.abs(f.r - l.r) < tol && onLine(f.p, l.p, l.n);
    case 'co': return par(f.n, l.n) && len(sub(f.p, l.p)) < tol && Math.abs(f.a - l.a) < 1e-6;
    case 'sp': return len(sub(f.p, l.p)) < tol && Math.abs(f.r - l.r) < tol;
    case 'to': return par(f.n, l.n) && len(sub(f.p, l.p)) < tol && Math.abs(f.R - l.R) < tol && Math.abs(f.r - l.r) < tol;
  }
  return false;
}

// ───────────────────────────── values ─────────────────────────────
class Tol { constructor(v, code, lim) { this.v = v; this.code = code; this.lo = lim ? lim.lo : 0; this.hi = lim ? lim.hi : 0; } valueOf() { return this.v; } toString() { return `${K.formatNum(this.v)} ${this.code}`; } }
K.Tol = Tol;
class Thread { constructor(name, spec) { this.name = name; Object.assign(this, spec); } valueOf() { return this.d; } toString() { return this.name; } }
class Solid {
  // frame: placement of the body (product of the transforms applied to it); a boolean result takes the frame
  // of its first operand. Used by .from(other) to place one body relative to another.
  constructor(shape, leaves, key, attrs, frame) { this.shape = shape; this.leaves = leaves; this.key = key; this.attrs = attrs || {}; this.frame = frame || M4.ident(); }
}
// planar face of a body as a coordinate system: origin in the middle of the face, z out of the material
// free: made by frame(…), not a face; bodies are put onto it without turning them over
class Face {
  constructor(frame, free) { this.frame = frame; if (free) this.free = true; }
  get center() { return [this.frame[3], this.frame[7], this.frame[11]]; }
  get normal() { return [this.frame[2], this.frame[6], this.frame[10]]; }
}
// cutting plane: material on the side of the normal is removed, the viewer looks against the normal
class Plane { constructor(p, n) { this.p = p; this.n = n; } }
// circular region shown enlarged in the drawing
class Area { constructor(p, d, scale, view) { this.p = p; this.d = d; this.scale = scale; this.view = view; } }
class Fn { constructor(name, params, body, closure) { this.name = name; this.params = params; this.body = body; this.closure = closure; } }
// another document (use "…" as name); get(params) evaluates it
class Module { constructor(name, get) { this.name = name; this.get = get; } }
class Builtin { constructor(name, sig, impl, doc) { this.name = name; this.sig = sig; this.impl = impl; this.doc = doc; } }
K.Solid = Solid;
K.Face = Face;
K.Plane = Plane;
K.Area = Area;
// elements of a sketch while it is evaluated; numbers refer to the lists of the solver model (sketch.js)
class SkPoint { constructor(i) { this.i = i; } }
class SkEdge { constructor(kind, o) { this.kind = kind; Object.assign(this, o); } } // line a–b | arc c, a → b, radius r | circle c, r
class SkDim { constructor(cons, what) { this.cons = cons; this.what = what; } } // dimension that waits for its value: cons(v) → constraint

const typeName = v => v instanceof Solid ? 'Körper' : v instanceof Face ? (v.free ? 'Anschlussstelle' : 'Fläche') : v instanceof Module ? 'Dokument' : v instanceof Plane ? 'Ebene' : v instanceof Area ? 'Bereich' : v instanceof Profile ? 'Querschnitt' : v instanceof SkPoint ? 'Punkt der Skizze' : v instanceof SkEdge ? { line: 'Linie', arc: 'Bogen', circle: 'Kreis' }[v.kind] + ' der Skizze' : v instanceof SkDim ? 'Maß' : v instanceof Path3 ? 'Pfad' : v instanceof Thread ? 'Gewinde' : typeof v === 'number' || v instanceof Tol ? 'Zahl' : typeof v === 'string' ? 'Text' : Array.isArray(v) ? 'Liste' : typeof v === 'boolean' ? 'Wahrheitswert' : v instanceof Fn || v instanceof Builtin ? 'Funktion' : 'Wert';

const isNumLike = v => typeof v === 'number' || v instanceof Tol;
const isPoint = v => Array.isArray(v) && v.length >= 2 && v.length <= 3 && v.every(isNumLike);
// a (nested) list of bodies, e.g. the result of for or of .at() with several points
const isSolids = v => Array.isArray(v) && v.flat(Infinity).every(x => x instanceof Solid);
// "outside view" coordinate system on a plane: x to the right, y up (world Z); on horizontal faces x = world X
function planeFrame(p, n) {
  const flat = Math.abs(n[2]) > 1 - 1e-9;
  const y = flat ? null : norm(sub([0, 0, 1], mulS(n, n[2])));
  const x = flat ? [1, 0, 0] : cross(y, n), y2 = flat ? cross(n, x) : y;
  return [x[0], y2[0], n[0], p[0], x[1], y2[1], n[1], p[1], x[2], y2[2], n[2], p[2], 0, 0, 0, 1].map(v => v + 0);
}

// rotation and translation only (no mirroring, no scaling)?
function isRigid(m) {
  const c = i => [m[i], m[4 + i], m[8 + i]], [x, y, z] = [c(0), c(1), c(2)];
  return [x, y, z].every(v => Math.abs(dot(v, v) - 1) < 1e-9) && Math.abs(dot(x, y)) < 1e-9 && dot(cross(x, y), z) > 0;
}
const lineOf = (src, pos) => { let k = 1; for (let i = 0; i < pos; i++) if (src.charCodeAt(i) === 10) k++; return k; };
const roundM = m => m.map(v => (Math.round(v * 1e5) / 1e5 + 0).toString()).join();

// ───────────────────────────── evaluator ─────────────────────────────
function RunErr(msg, node) { const e = new Error(msg); e.s = node ? node.s : 0; e.e = node ? node.e : 0; e.p3s = true; return e; }

const SKETCH = root.PW3D_SKETCH || (typeof require === 'function' ? require('./sketch.js') : null);
const SKETCH_FNS = new Set(['line', 'arc', 'circle', 'fix', 'horizontal', 'vertical', 'parallel', 'perpendicular', 'equal', 'symmetric', 'on', 'tangent', 'round', 'distance', 'length', 'radius', 'diameter', 'angle']);
K.SKETCH_FNS = SKETCH_FNS;

function createKernel() {
  const solved = new Map(); // solver results by model
  const overlaps = new Map(); // common volumes by body keys
  const cache = new Map();
  const cacheGet = k => { const v = cache.get(k); if (v) { cache.delete(k); cache.set(k, v); } return v; };
  const trash = [];
  const meshCache = new Map();
  const cacheSet = (k, v) => { cache.set(k, v); if (cache.size > 400) { const old = cache.keys().next().value; trash.push(cache.get(old)); cache.delete(old); } };
  let lastLive = new Set();
  function sweepTrash(live) { // free evicted shapes that are no longer shown
    for (let i = trash.length - 1; i >= 0; i--) { const sh = trash[i].shape; if (!sh || (!live.has(sh) && ![...cache.values()].some(c => c.shape === sh))) { if (sh) del(sh); trash.splice(i, 1); } }
  }

  function run(src, opts) {
    opts = opts || {};
    const t0 = Date.now();
    if (!oc) throw new Error('Geometriekern (OpenCascade) ist nicht geladen');
    const res = { src, ast: null, parts: [], meta: {}, metaNodes: {}, params: [], errors: [], warnings: [], leaves: [], time: 0, notes: [], values: new Map(), sections: [], details: [], checks: [], sketches: [], uses: [] };
    let ast;
    try { ast = parse(src); } catch (e) { res.errors.push({ msg: e.message, s: e.s || 0, e: e.e || 0 }); res.time = Date.now() - t0; return res; }
    res.ast = ast;
    for (const e of ast.errors) res.errors.push(e);
    const budget = opts.budget || { steps: 0 }; // shared with used documents
    const global = new Map(Object.entries(builtins()));
    const ctx = { res };
    const calls = new Map(); // function → number of calls so far
    const leafSeen = new Map();
    const failed = new Set(); // names whose definition failed

    function tick(node) { if (++budget.steps > 300000) throw RunErr('Abbruch: zu viele Rechenschritte (Endlosschleife?)', node); }
    function lookup(env, name, node) {
      for (let e = env; e; e = e.parent) if (e.vars.has(name)) return e.vars.get(name);
      if (global.has(name)) return global.get(name);
      if (/^M\d+$/.test(name) && METRIC[name]) return new Thread(name, METRIC[name]);
      if (failed.has(name)) { const er = RunErr(`„${name}“ hat einen Fehler`, node); er.quiet = true; throw er; } // reported at its definition
      const cands = new Set(global.keys());
      for (let e = env; e; e = e.parent) for (const k of e.vars.keys()) cands.add(k);
      for (const k of Object.keys(METRIC)) cands.add(k);
      const near = closestName(name, cands);
      const er = RunErr(`Unbekannter Name „${name}“` + (near ? ` – meintest du „${near}“?` : ''), node);
      if (near) er.fix = { s: node.s, e: node.e, text: near, label: `„${near}“ einsetzen` };
      throw er;
    }
    const num = (v, node, what) => {
      if (v instanceof Tol || v instanceof Thread) return +v;
      if (typeof v !== 'number' || !isFinite(v)) throw RunErr(`${what || 'Zahl'} erwartet, gefunden: ${typeName(v)}`, node);
      return v;
    };

    function evalNode(node, env) {
      tick(node);
      switch (node.k) {
        case 'num':
          if (node.unit && !node.warned) {
            // 2m is 2 metres even when a name m exists – say so, the reader may have meant 2·m
            let shadow = global.has(node.unit);
            for (let e = env; e && !shadow; e = e.parent) shadow = e.vars.has(node.unit);
            if (shadow) { node.warned = true; res.warnings.push({ msg: `„${node.raw}${node.unit}“ ist eine Einheit (${node.raw} ${node.unit}), nicht ${node.raw}·${node.unit} – für das Produkt ${node.raw}*${node.unit} schreiben`, s: node.s, e: node.e }); }
          }
          return node.v;
        case 'str': return node.v;
        case 'bool': return node.v;
        case 'id': return lookup(env, node.name, node);
        case 'paren': return evalNode(node.a, env);
        case 'letx': { const v = evalNode(node.v, env); env.vars.set(node.name, v); return v; }
        case 'vec': return node.items.map(x => evalNode(x, env));
        case 'cond': return truthy(evalNode(node.c, env)) ? evalNode(node.a, env) : evalNode(node.b, env);
        case 'range': {
          const a = num(evalNode(node.a, env), node.a), b = num(evalNode(node.b, env), node.b);
          if (Math.abs(b - a) > 10000) throw RunErr('Bereich zu groß', node);
          const out = []; for (let i = a; a <= b ? i <= b + 1e-9 : i >= b - 1e-9; i += a <= b ? 1 : -1) out.push(i);
          return out;
        }
        case 'for': {
          let it = evalNode(node.it, env);
          if (typeof it === 'number') { const n = it; it = []; for (let i = 0; i < n; i++) it.push(i); }
          if (!Array.isArray(it)) throw RunErr('for erwartet einen Bereich oder eine Liste', node.it);
          return it.map((x, i) => { const e2 = { vars: new Map([[node.v, x]]), parent: env, iter: (env.iter || '') + '/' + i }; return evalNode(node.body, e2); });
        }
        case 'idx': {
          const o = evalNode(node.obj, env), i = num(evalNode(node.i, env), node.i);
          if (!Array.isArray(o)) throw RunErr('Index nur auf Listen', node);
          if (i < 0 || i >= o.length) throw RunErr('Index außerhalb der Liste', node);
          return o[Math.floor(i)];
        }
        case 'un': {
          const a = evalNode(node.a, env);
          if (node.op === '!') return !truthy(a);
          if (Array.isArray(a)) return a.map(x => -num(x, node));
          return -num(a, node.a);
        }
        case 'bin': return binop(node, evalNode(node.a, env), evalNode(node.b, env));
        case 'mem': {
          let o = evalNode(node.obj, env);
          if (typeof o === 'string') o = partNamed(o, node.obj);
          if (o instanceof Solid && o.names && o.names.vars.has(node.name)) { const v = namedValue(o, node.name); if (!res.values.has('.' + node.nameS)) res.values.set('.' + node.nameS, v); return v; }
          if (o instanceof Module) return moduleValue(o, node.name, node, env);
          if (o instanceof Face) { if (node.name === 'center' || node.name === 'normal') return o[node.name]; }
          else if (o instanceof Thread || (o && typeof o === 'object' && !Array.isArray(o) && !(o instanceof Solid))) {
            if (node.name in o) return o[node.name];
          }
          if (Array.isArray(o)) { const i = { x: 0, y: 1, z: 2 }[node.name]; if (i != null) return o[i]; }
          if (o instanceof Tol) { if (node.name === 'lo') return o.lo; if (node.name === 'hi') return o.hi; if (node.name === 'v') return o.v; }
          {
            const names = o instanceof Solid && o.names ? [...o.names.vars.keys()] : [];
            throw RunErr(names.length ? `„.${node.name}“ gibt es an diesem Körper nicht (vorhanden: ${names.join(', ')})` : `„.${node.name}“ gibt es für ${typeName(o)} nicht (Klammern vergessen?)`, node);
          }
        }
        case 'call': return call(node, env);
        case 'sketch': return evalSketch(node, env);
        default: throw RunErr('Unbekannter Ausdruck', node);
      }
    }
    const truthy = v => !!(v instanceof Tol ? v.v : v);
    function binop(node, a, b) {
      const op = node.op;
      if (a instanceof Profile || b instanceof Profile) {
        if (!(a instanceof Profile) || !(b instanceof Profile)) throw RunErr(`„${op}“ verbindet zwei Querschnitte, nicht ${typeName(a)} und ${typeName(b)}`, node);
        if (op !== '-') throw RunErr('Querschnitte: nur „-“ (Aussparung) ist möglich, z. B. circle(30) - circle(26)', node);
        const [x0, y0, x1, y1] = a.bbox(), [u0, v0, u1, v1] = b.bbox();
        if (!(u0 > x0 && v0 > y0 && u1 < x1 && v1 < y1)) throw RunErr('Die Aussparung muss ganz innerhalb des Querschnitts liegen', node);
        for (const x of [a, b]) if (x.open) throw RunErr(x.open, node);
        return new Profile(a.exact.concat([b.exact[0]]));
      }
      if (a instanceof Solid || b instanceof Solid) {
        if (!(a instanceof Solid || isSolids(a)) || !(b instanceof Solid || isSolids(b))) throw RunErr(`„${op}“ verbindet zwei Körper, nicht ${typeName(a)} und ${typeName(b)}`, node);
        return solidOp(op, a, b, node);
      }
      if (Array.isArray(a) && Array.isArray(b) && a.length + b.length && isSolids(a) && isSolids(b) && '+-|&'.includes(op)) return solidOp(op, a, b, node);
      if (Array.isArray(a) || Array.isArray(b)) {
        if (Array.isArray(a) && Array.isArray(b)) {
          if (op === '==' ) return a.length === b.length && a.every((x, i) => +x === +b[i]);
          if (a.length !== b.length) throw RunErr('Listen unterschiedlicher Länge', node);
          return a.map((x, i) => arith(op, num(x, node), num(b[i], node), node));
        }
        if (Array.isArray(a)) return a.map(x => arith(op, num(x, node), num(b, node.b), node));
        return b.map(x => arith(op, num(a, node.a), num(x, node), node));
      }
      if (op === '==') return (typeof a === 'string' ? a : +a) === (typeof b === 'string' ? b : +b);
      if (op === '!=') return (typeof a === 'string' ? a : +a) !== (typeof b === 'string' ? b : +b);
      if (op === '&&') return truthy(a) && truthy(b);
      if (op === '||') return truthy(a) || truthy(b);
      if (op === '+' && (typeof a === 'string' || typeof b === 'string')) return String(a) + String(b);
      return arith(op, num(a, node.a), num(b, node.b), node);
    }
    // bodies or lists of bodies: a list on the right is applied in one operation
    function solidOp(op, a, b, node) {
      const o = op === '+' || op === '|' ? 'union' : op === '-' ? 'diff' : op === '&' ? 'intersect' : null;
      if (!o) throw RunErr(`„${op}“ ist für Körper nicht definiert (nur + - &)`, node);
      const first = a instanceof Solid ? a : unionAll(a, node);
      if (b instanceof Solid) return boolean(o, first, b, node);
      return o === 'intersect' ? boolean(o, first, unionAll(b, node), node) : booleanMany(o, first, b.flat(Infinity), node);
    }
    function arith(op, a, b, node) {
      switch (op) {
        case '+': return a + b; case '-': return a - b; case '*': return a * b;
        case '/': if (b === 0) throw RunErr('Division durch 0', node); return a / b;
        case '%': return a % b; case '^': return Math.pow(a, b);
        case '<': return a < b; case '>': return a > b; case '<=': return a <= b; case '>=': return a >= b;
      }
      throw RunErr(`„${op}“ ist für Zahlen nicht definiert`, node);
    }

    function bindArgs(sig, argNodes, env, node) {
      const out = {}, nodes = {}, positional = [];
      for (const a of argNodes) {
        const v = evalNode(a.v, env);
        if (a.name) {
          if (sig && !sig.includes(a.name) && !sig.includes('...')) throw RunErr(`Unbekannter Parameter „${a.name}“ (möglich: ${sig.join(', ')})`, a.v);
          out[a.name] = v; nodes[a.name] = a;
        } else positional.push([v, a]);
      }
      let pi = 0;
      for (const [v, a] of positional) {
        if (!sig || sig.includes('...')) { out['$' + pi] = v; nodes['$' + pi] = a; pi++; continue; }
        while (pi < sig.length && sig[pi] in out) pi++;
        if (pi >= sig.length) throw RunErr('Zu viele Argumente', a.v);
        out[sig[pi]] = v; nodes[sig[pi]] = a; pi++;
      }
      out.$list = positional.map(x => x[0]);
      out.$nodes = nodes;
      out.$call = node;
      return out;
    }

    function call(node, env) {
      if (node.fn.k === 'mem') {
        let obj = evalNode(node.fn.obj, env);
        const name = node.fn.name;
        if (typeof obj === 'string') obj = partNamed(obj, node.fn.obj);
        if (obj instanceof Module) return callFn(moduleValue(obj, name, node.fn, env), node, env);
        if (obj instanceof Face) return faceMethod(obj, name, node, env);
        if (obj instanceof Solid) return solidMethod(obj, name, node, env);
        if (Array.isArray(obj) && obj.length && isSolids(obj) && ['fillet', 'chamfer', 'shell', 'face'].includes(name)) return solidMethod(unionAll(obj, node), name, node, env);
        if (obj instanceof Profile) {
          if (name === 'at' || name === 'move') { const a = bindArgs(['x', 'y'], node.args, env, node); const dx = num(a.x || 0, node), dy = num(a.y || 0, node); return obj.map(p => [p[0] + dx, p[1] + dy]); }
          if (name === 'rot' || name === 'rotate') {
            const a = bindArgs(['a', 'pivot'], node.args, env, node); const r = num(a.a, node) * Math.PI / 180, c = cosE(r), sn = sinE(r);
            const q = a.pivot == null ? [0, 0] : (Array.isArray(a.pivot) ? [num(a.pivot[0], node), num(a.pivot[1], node)] : (() => { throw RunErr('pivot braucht einen Punkt (x, y)', node); })());
            return obj.map(p => { const x = p[0] - q[0], y = p[1] - q[1]; return [q[0] + c * x - sn * y, q[1] + sn * x + c * y]; });
          }
          if (name === 'mirror') { const a = bindArgs(['x', 'y'], node.args, env, node); const v = norm([num(a.x || 0, node), num(a.y || 0, node), 0]); return obj.map(p => { const d = 2 * (p[0] * v[0] + p[1] * v[1]); return [p[0] - d * v[0], p[1] - d * v[1]]; }); }
          throw RunErr(`Methode „.${name}“ gibt es für Querschnitte nicht (möglich: at, rot, mirror)`, node.fn);
        }
        if (obj instanceof Path3) {
          const a = bindArgs(['x', 'y', 'z', 'pivot'], node.args, env, node), v = vec3(a, node);
          if (name === 'at' || name === 'move') return obj.map(p => add(p, v));
          if (name === 'rot' || name === 'rotate') {
            let m = M4.mul(M4.rotZ(v[2]), M4.mul(M4.rotY(v[1]), M4.rotX(v[0])));
            if (a.pivot != null) {
              if (!Array.isArray(a.pivot)) throw RunErr('pivot braucht einen Punkt (x, y, z)', node);
              const q = [num(a.pivot[0], node), num(a.pivot[1], node), a.pivot[2] == null ? 0 : num(a.pivot[2], node)];
              m = M4.mul(M4.translate(q[0], q[1], q[2]), M4.mul(m, M4.translate(-q[0], -q[1], -q[2])));
            }
            return obj.map(p => M4.apply(m, p));
          }
          throw RunErr(`Methode „.${name}“ gibt es für Pfade nicht (möglich: at, rot)`, node.fn);
        }
        // on a list of bodies: every body on its own, so "- list" can still cut them in one operation
        if (Array.isArray(obj) && isSolids(obj) && ['at', 'move', 'rot', 'rotate', 'mirror', 'scale', 'from', 'join', 'bom', 'color', 'material', 'name'].includes(name)) {
          return obj.flat(Infinity).map(x => solidMethod(x, name, node, env)).flat();
        }
        throw RunErr(`Methode „${name}“ gibt es für ${typeName(obj)} nicht`, node.fn);
      }
      if (node.fn.k === 'id' && SKETCH_FNS.has(node.fn.name)) {
        let e = env; while (e && !e.sketch) e = e.parent;
        if (e) return sketchCall(e.sketch, node, env);
      }
      const f = evalNode(node.fn, env);
      if (f instanceof Builtin) {
        const a = bindArgs(f.sig, node.args, env, node);
        a.$env = env;
        const v = f.impl(a, node);
        if (!(v instanceof Solid) && !res.values.has(node.s)) res.values.set(node.s, v);
        return v;
      }
      return callFn(f, node, env);
    }
    function callFn(f, node, env) {
      if (f instanceof Module) return callModule(f, node, env);
      if (!(f instanceof Fn)) throw RunErr(`${typeName(f)} ist keine Funktion`, node.fn);
      if ((env.depth || 0) > 120) throw RunErr('Rekursion zu tief', node);
      const a = bindArgs(f.params.map(p => p.name), node.args, env, node);
      const miss = f.params.find(p => !(p.name in a) && !p.def);
      if (miss) throw RunErr(`Argument „${miss.name}“ fehlt`, node);
      if (f.home && f.home !== runFn) return sealAll(foreign(f.doc, node, () => f.home(f, a, (env.depth || 0) + 1, env.iter)), node, a, env, f.doc);
      // elements of a second call get their own identity
      const n = calls.get(f) || 0; calls.set(f, n + 1);
      return runFn(f, a, (env.depth || 0) + 1, (env.iter || '') + (n ? '/c' + n : ''));
    }
    function runFn(f, a, depth, iter) {
      const e2 = { vars: new Map(), parent: f.closure, depth, iter };
      for (const p of f.params) e2.vars.set(p.name, p.name in a ? a[p.name] : evalNode(p.def, e2));
      if (f.body.k !== 'block') return evalNode(f.body, e2);
      let v;
      f.body.body.forEach((st, i, all) => {
        const last = i === all.length - 1;
        if (st.k === 'expr' ? !last : last) throw RunErr(last ? 'Die letzte Zeile muss das Ergebnis der Funktion sein' : 'Dieser Wert wird nicht verwendet – nur die letzte Zeile ist das Ergebnis', st);
        if (st.k === 'let') e2.vars.set(st.name, evalNode(st.v, e2));
        else if (st.k === 'fn') e2.vars.set(st.name, makeFn(st, e2));
        else v = evalNode(st.v, e2);
      });
      if (v === undefined) throw RunErr('Die Funktion hat kein Ergebnis', f.body);
      return v instanceof Solid ? withNames(v, e2.vars) : v;
    }
    const makeFn = (st, env) => { const f = new Fn(st.name, st.params, st.body, env); f.home = runFn; f.doc = opts.docName; return f; };

    // ── names inside a body: a = arm(80); a.kopf. Frames, faces and bodies move along with the body
    function withNames(s, vars) {
      const key = hashStr('names' + JSON.stringify([...vars].map(([k, v]) => [k, K.packValue(v)])) + '(' + s.key + ')');
      return derive(s, { key, names: { vars, base: M4.invert(s.frame) } });
    }
    function derive(s, over) {
      const r = new Solid(s.shape, s.leaves, s.key, s.attrs, s.frame);
      for (const k of ['sid', 'names', 'origin', 'idle', 'box', 'vol', 'ok']) if (s[k] !== undefined) r[k] = s[k];
      return Object.assign(r, over);
    }
    function namedValue(s, name) {
      const m = M4.mul(s.frame, s.names.base);
      return (function move(v) {
        if (v instanceof Face) return new Face(M4.mul(m, v.frame), v.free);
        if (v instanceof Solid) return transformSolid(v, m, null);
        return Array.isArray(v) && !isPoint(v) ? v.map(move) : v;
      })(s.names.vars.get(name));
    }
    function partNamed(name, node) {
      const p = res.parts.find(q => q.name === name);
      if (!p && failed.has('part ' + name)) throw Object.assign(RunErr('', node), { quiet: true }); // reported at its definition
      if (!p) throw RunErr(`Kein Teil „${name}“ vor dieser Zeile` + (res.parts.length ? ` (bekannt: ${res.parts.map(q => '"' + q.name + '"').join(', ')})` : ''), node);
      return p.solid;
    }

    // ── other documents
    function loadDoc(name, node) {
      const own = ast.body.find(st => st.k === 'document' && st.name === name), text = own ? src.slice(own.lb + 1, own.rb) : (opts.docs || {})[name];
      if (text == null) throw RunErr(`Das Dokument „${name}“ gibt es in diesem Browser nicht`, node);
      const stack = opts.stack || [];
      if (stack.includes(name)) throw RunErr(`„${name}“ verwendet sich selbst: ${stack.concat([name]).join(' → ')}`, node);
      const docs = Object.assign({}, opts.docs);
      for (const st of ast.body) if (st.k === 'document') docs[st.name] = src.slice(st.lb + 1, st.rb);
      const done = new Map();
      return new Module(name, params => {
        const id = JSON.stringify(K.packValue(params));
        if (!done.has(id)) done.set(id, run(text, { module: true, docName: name, params, docs, stack: stack.concat([name]), budget }));
        const m = done.get(id), e = m.errors.find(x => !x.quiet);
        if (e) throw Object.assign(new Error(e.msg), { p3s: true, line: lineOf(text, e.s) });
        return m;
      });
    }
    // errors of a used document are reported at the call
    function foreign(doc, node, f) {
      try { return f(); } catch (e) {
        if (!e.p3s || e.foreign) throw e;
        throw Object.assign(RunErr(`Dokument „${doc}“${e.line ? `, Zeile ${e.line}` : ''}: ${e.message}`, node), { foreign: true });
      }
    }
    function moduleValue(m, name, node, env) {
      const r = foreign(m.name, node, () => m.get({}));
      if (!r.env.vars.has(name)) throw RunErr(`„${name}“ gibt es im Dokument „${m.name}“ nicht`, node);
      return sealAll(r.env.vars.get(name), node, { $nodes: {} }, env, m.name);
    }
    // name(L = 60): the parts of the document with other parameters; part="…" picks one
    function callModule(m, node, env) {
      const a = bindArgs(null, node.args, env, node), params = {};
      if (a.$list.length) throw RunErr('Parameter eines Dokuments mit Namen angeben, z. B. L=60', node);
      const base = foreign(m.name, node, () => { try { return m.get({}).params; } catch (e) { return null; } }); // names only
      let pick = null;
      for (const k in a) {
        if (k.startsWith('$')) continue;
        const known = !base || base.some(p => p.name === k);
        if (k === 'part' && base && !known) { pick = a[k]; continue; }
        if (!known) throw RunErr(`Das Dokument „${m.name}“ hat keinen Parameter „${k}“` + (base.length ? ` (möglich: ${base.map(p => p.name).join(', ')})` : ''), a.$nodes[k].v);
        params[k] = a[k];
      }
      const r = foreign(m.name, node, () => m.get(params));
      let parts = r.parts;
      if (!parts.length) throw RunErr(`Das Dokument „${m.name}“ enthält kein Teil`, node);
      if (pick != null) { parts = parts.filter(p => p.name === pick); if (!parts.length) throw RunErr(`Das Dokument „${m.name}“ hat kein Teil „${pick}“ (vorhanden: ${r.parts.map(p => p.name).join(', ')})`, a.$nodes.part.v); }
      const out = parts.map((p, i) => { const q = seal(p.solid, node, a, env, m.name, i); return withNames(q, new Map([...r.env.vars].map(([k, v]) => [k, sealAll(v, node, a, env, m.name)]))); });
      return out.length === 1 ? out[0] : out;
    }
    // bodies from another document: their elements stand for the call in this script
    function sealAll(v, node, a, env, doc) {
      if (v instanceof Solid) return seal(v, node, a, env, doc, 0);
      return Array.isArray(v) ? v.map((x, i) => x instanceof Solid ? seal(x, node, a, env, doc, i) : sealAll(x, node, a, env, doc)) : v;
    }
    function seal(s, node, a, env, doc, no) {
      const iter = env.iter || '', uid = 'module@' + node.s + iter + '.' + no;
      const key = hashStr(uid + ':' + src.slice(node.s, node.e) + '(' + s.key + ')');
      const leaves = s.leaves.map((l, i) => {
        const o = Object.assign({}, l, { kind: 'module', orig: l.orig || l.kind, doc, node, nodeS: node.s, nodeE: node.e, rp: node.rp, args: {}, argNodes: {}, chain: [], iter, uid: uid + '~' + i });
        for (const k in a) if (!k.startsWith('$')) o.args[k] = a[k];
        for (const k in a.$nodes) o.argNodes[k] = a.$nodes[k];
        delete o.edgeOp; delete o.id; delete o.part; delete o._w;
        return o;
      });
      return derive(s, { key, leaves, origin: { node, from: [] } });
    }
    // frame(…) and faces: .at, .rot, .from give a new frame
    function faceMethod(f, name, node, env) {
      if (name === 'at' || name === 'move') { const v = vec3(bindArgs(['x', 'y', 'z'], node.args, env, node), node); return new Face(M4.mul(M4.translate(v[0], v[1], v[2]), f.frame), true); }
      if (name === 'rot' || name === 'rotate') { const v = vec3(bindArgs(['x', 'y', 'z'], node.args, env, node), node); return new Face(M4.mul(M4.mul(M4.rotZ(v[2]), M4.mul(M4.rotY(v[1]), M4.rotX(v[0]))), f.frame), true); }
      if (name === 'from') return new Face(M4.mul(placeOf(bindArgs(['ref'], node.args, env, node).ref, node, '.from').frame, f.frame), true);
      throw RunErr(`Methode „.${name}“ gibt es für Flächen und Anschlussstellen nicht (möglich: at, rot, from)`, node.fn);
    }
    // face, frame, body, or name of an earlier part → value with a frame
    function placeOf(ref, node, what) {
      if (typeof ref === 'string') ref = partNamed(ref, node);
      if (Array.isArray(ref) && ref.length && isSolids(ref)) ref = ref.flat(Infinity)[0];
      if (!(ref instanceof Solid || ref instanceof Face)) throw RunErr(`${what} braucht einen Körper, eine Fläche, eine Anschlussstelle oder den Namen eines Teils, gefunden: ${typeName(ref)}`, node);
      return ref;
    }

    // ── sketches
    // The entries are evaluated in order; afterwards the solver places the points and the closed outline becomes a
    // cross-section. ctx.model is the solver model, ctx.tags maps its rule numbers to the script.
    function evalSketch(node, env) {
      const ctx = { node, model: { points: [], radii: [], cons: [] }, tags: [null], names: [], edges: [], rounds: [], bad: 0 };
      const e2 = { vars: new Map(), parent: env, iter: env.iter, depth: env.depth, sketch: ctx };
      for (const st of node.body) {
        try {
          if (st.k === 'skdef') {
            let v = evalNode(st.v, e2);
            if (e2.vars.has(st.name)) throw RunErr(`„${st.name}“ gibt es in dieser Skizze schon`, { s: st.nameS, e: st.nameE });
            if (Array.isArray(v) && v.length === 2 && v.every(isNumLike)) {
              ctx.model.points.push({ x: +v[0], y: +v[1], fixed: false });
              v = new SkPoint(ctx.model.points.length - 1);
              ctx.names[v.i] = { name: st.name, stmt: st };
            } else if (isPoint(v)) throw RunErr('Punkte einer Skizze haben zwei Koordinaten (x, y)', st.v);
            else if (v instanceof SkEdge && !v.name) { v.name = st.name; v.stmt = st; }
            else if (v instanceof SkDim) throw RunErr('Ein Maß braucht einen Wert, z. B. distance(A, B) == 40', st.v);
            e2.vars.set(st.name, v);
          } else sketchRule(ctx, st, e2);
        } catch (e) {
          if (!e.p3s) throw e;
          ctx.bad++;
          res.errors.push({ msg: e.message, s: e.s, e: e.e, fix: e.fix || null });
        }
      }
      const { model } = ctx;
      const info = { s: node.s, e: node.e, lb: node.lb, rb: node.rb, node, iter: env.iter || '', ok: false, dof: null, points: [], radii: [], edges: ctx.edges, rules: ctx.tags.slice(1), names: ctx.names, rounds: ctx.rounds, conflicts: [], open: null };
      if (!res.sketches.some(x => x.s === node.s)) res.sketches.push(info);
      let sol = null;
      if (!ctx.bad) {
        // while dragging, the dragged points are held, if the conditions allow it
        if (opts.hold && opts.sketchOnly === node.s) {
          sol = SKETCH.solve(Object.assign({}, model, { points: model.points.map((p, i) => opts.hold.includes(i) ? Object.assign({}, p, { fixed: true }) : p) }));
          if (!sol.ok) sol = null;
        }
        const key = JSON.stringify(model);
        sol = sol || solved.get(key);
        if (!sol) { sol = SKETCH.solve(model); solved.set(key, sol); if (solved.size > 100) solved.delete(solved.keys().next().value); }
      }
      info.points = sol && sol.ok ? sol.points : model.points.map(p => [p.x, p.y]);
      info.radii = sol && sol.ok ? sol.radii : model.radii;
      const quiet = () => { const e = RunErr('Skizze fehlerhaft', node); e.quiet = true; return e; };
      if (!sol) throw quiet();
      info.dof = sol.dof; info.conflicts = sol.conflicts;
      const line = n => { let k = 1; for (let i = 0; i < n.s; i++) if (src.charCodeAt(i) === 10) k++; return k; };
      if (!sol.ok) {
        const at = sol.conflicts.map(t => ctx.tags[t].node).sort((a, b) => a.s - b.s), last = at[at.length - 1];
        if (at.length > 1) throw RunErr(`Diese Bedingungen widersprechen sich: ${at.map(n => `${src.slice(n.s, n.e).replace(/\s+/g, ' ')} (Zeile ${line(n)})`).join(', ')}`, last);
        if (at.length) throw RunErr('Diese Bedingung lässt sich nicht erfüllen', last);
        throw RunErr('Die Skizze ist mit diesen Maßen nicht lösbar', { s: node.s, e: node.lb + 1 });
      }
      info.ok = true;
      for (const t of sol.redundant) { const n = ctx.tags[t].node; res.warnings.push({ msg: 'Diese Bedingung ist überflüssig, sie folgt schon aus den anderen', s: n.s, e: n.e }); }
      const prof = sketchProfile(ctx, info);
      info.open = prof.open;
      const say = [sol.dof ? `${sol.dof} ${sol.dof === 1 ? 'Freiheitsgrad' : 'Freiheitsgrade'} offen` : 'vollständig bestimmt', prof.open].filter(Boolean);
      res.notes.push({ s: node.s, e: node.lb + 1, text: 'Skizze: ' + say.join(' · ') });
      return prof;
    }
    function sketchRule(ctx, st, env) {
      let v = st.v; while (v.k === 'paren') v = v.a;
      if (v.k === 'bin' && ['==', '!=', '<', '>', '<=', '>='].includes(v.op)) {
        let a = evalNode(v.a, env), b = evalNode(v.b, env), bn = v.b;
        if (b instanceof SkDim && !(a instanceof SkDim)) { [a, b] = [b, a]; bn = v.a; }
        if (!(a instanceof SkDim)) throw RunErr('Links steht ein Maß: distance, length, radius, diameter oder angle', v.a);
        if (v.op !== '==') throw RunErr('In einer Skizze legt == den Wert fest, z. B. distance(A, B) == 40', v);
        const val = num(b, bn, 'Zahl');
        addRule(ctx, v, a.what, a.refs, () => [].concat(a.cons(val, bn)), { value: val, valueNode: bn });
        return;
      }
      if (evalNode(st.v, env) instanceof SkDim) throw RunErr('Ein Maß braucht einen Wert, z. B. distance(A, B) == 40', st.v);
    }
    // register the constraints of one line of the script under a common number
    function addRule(ctx, node, what, refs, make, extra) {
      const cons = make(), tag = ctx.tags.length;
      for (const c of cons) { c.tag = tag; ctx.model.cons.push(c); }
      ctx.tags.push(Object.assign({ what, refs, node, s: node.s, e: node.e }, extra));
      return null;
    }
    function sketchCall(ctx, node, env) {
      const name = node.fn.name, { model } = ctx;
      const flags = name === 'line' || name === 'arc' || name === 'circle' ? ['aux'] : [];
      const args = [], nodes = []; let aux = false;
      for (const a of node.args) {
        const v = evalNode(a.v, env);
        if (a.name) { if (!flags.includes(a.name)) throw RunErr(`Unbekannter Parameter „${a.name}“` + (flags.length ? ` (möglich: ${flags.join(', ')})` : ''), a.v); aux = truthy(v); } else { args.push(v); nodes.push(a.v); }
      }
      const isP = v => v instanceof SkPoint, isE = v => v instanceof SkEdge, round = v => isE(v) && v.kind !== 'line';
      const need = (ok, form) => { if (!ok) throw RunErr(`${name} erwartet ${form}`, node); };
      const point = (v, n) => { if (!isP(v)) throw RunErr(isPoint(v) ? 'Punkte zuerst benennen, z. B. A = (0, 0)' : `Punkt der Skizze erwartet, gefunden: ${typeName(v)}`, n); return v.i; };
      // a line, or a pair of points (A, B)
      const isL = v => isE(v) && v.kind === 'line' || Array.isArray(v) && v.length === 2 && v.every(isP);
      const pair = v => Array.isArray(v) ? [v[0].i, v[1].i] : [v.a, v.b];
      const P = i => model.points[i], dist = (a, b) => Math.hypot(P(a).x - P(b).x, P(a).y - P(b).y);
      const rule = (make, refs) => addRule(ctx, node, name, refs || args, make);
      const dim = (what, cons) => Object.assign(new SkDim(cons, what), { refs: args });
      const pos = (v, n) => { if (!(v > 0)) throw RunErr('Das Maß muss größer als 0 sein', n); return v; };
      const edge = (kind, o) => { const e = new SkEdge(kind, Object.assign({ aux, node, s: node.s, e: node.e }, o)); ctx.edges.push(e); return e; };
      switch (name) {
        case 'line': {
          need(args.length >= 2, 'mindestens zwei Punkte, z. B. line(A, B)');
          const ids = args.map((v, i) => point(v, nodes[i])), out = [];
          for (let i = 1; i < ids.length; i++) { if (ids[i] === ids[i - 1]) throw RunErr('Anfang und Ende sind derselbe Punkt', nodes[i]); out.push(edge('line', { a: ids[i - 1], b: ids[i], part: i - 1 })); }
          return out.length === 1 ? out[0] : out;
        }
        case 'arc': {
          need(args.length === 3, 'Mitte, Anfang und Ende, z. B. arc(M, A, B); der Bogen läuft gegen den Uhrzeigersinn');
          const [c, a, b] = args.map((v, i) => point(v, nodes[i]));
          if (c === a || c === b || a === b) throw RunErr('Mitte, Anfang und Ende müssen verschiedene Punkte sein', node);
          model.radii.push((dist(c, a) + dist(c, b)) / 2 || 1);
          const r = model.radii.length - 1;
          for (const q of [a, b]) model.cons.push({ tag: 0, t: 'dist', a: c, b: q, r });
          return edge('arc', { c, a, b, r });
        }
        case 'circle': {
          need(args.length === 2, 'Mitte und Durchmesser, z. B. circle(M, 16)');
          const c = point(args[0], nodes[0]);
          model.radii.push(pos(num(args[1], nodes[1], 'Durchmesser'), nodes[1]) / 2);
          return edge('circle', { c, r: model.radii.length - 1, dNode: nodes[1] });
        }
        case 'fix':
          need(args.length, 'Punkte oder Linien, z. B. fix(A)');
          for (const [i, v] of args.entries()) for (const q of isL(v) ? pair(v) : isE(v) ? [v.c, v.a, v.b].filter(x => x != null) : [point(v, nodes[i])]) P(q).fixed = true;
          return addRule(ctx, node, name, args, () => []);
        case 'horizontal': case 'vertical':
          if (args.length && args.every(isL)) return rule(() => args.map(l => ({ t: name, a: pair(l)[0], b: pair(l)[1] })));
          need(args.length >= 2, 'Linien oder mindestens zwei Punkte');
          return rule(() => { const ids = args.map((v, i) => point(v, nodes[i])); return ids.slice(1).map((q, i) => ({ t: name, a: ids[i], b: q })); });
        case 'parallel':
          need(args.length >= 2 && args.every(isL), 'mindestens zwei Linien');
          return rule(() => args.slice(1).map(l => ({ t: name, l: pair(args[0]), m: pair(l) })));
        case 'perpendicular':
          need(args.length === 2 && args.every(isL), 'zwei Linien');
          return rule(() => [{ t: name, l: pair(args[0]), m: pair(args[1]) }]);
        case 'equal':
          need(args.length >= 2 && (args.every(isL) || args.every(round)), 'mindestens zwei Linien oder mindestens zwei Kreise oder Bögen');
          return rule(() => args.slice(1).map(x => isL(x) ? { t: 'equalLength', l: pair(args[0]), m: pair(x) } : { t: 'equalRadius', r: args[0].r, q: x.r }));
        case 'symmetric':
          need(args.length === 3 && isP(args[0]) && isP(args[1]) && (isP(args[2]) || isL(args[2])), 'zwei Punkte und eine Linie oder einen Mittelpunkt, z. B. symmetric(A, B, achse)');
          return rule(() => [isP(args[2]) ? { t: 'symPoint', a: args[0].i, b: args[1].i, p: args[2].i } : { t: 'symLine', a: args[0].i, b: args[1].i, l: pair(args[2]) }]);
        case 'on':
          need(args.length === 2 && isP(args[0]) && (isP(args[1]) || isL(args[1]) || round(args[1])), 'einen Punkt und eine Linie, einen Kreis, einen Bogen oder einen Punkt');
          return rule(() => [isP(args[1]) ? { t: 'same', a: args[0].i, b: args[1].i } : round(args[1]) ? { t: 'dist', a: args[1].c, b: args[0].i, r: args[1].r } : { t: 'onLine', p: args[0].i, l: pair(args[1]) }]);
        case 'tangent': {
          need(args.length >= 2 && args.every(v => isL(v) || round(v)), 'mindestens zwei Linien, Bögen oder Kreise, z. B. tangent(linie, bogen)');
          return rule(() => args.slice(1).map((y, i) => tangentCons(model, args[i], y, isL, pair, node)));
        }
        case 'round': {
          need(args.length >= 2 && args.slice(0, -1).every(isP), 'Eckpunkte und einen Radius, z. B. round(A, B, 5)');
          const r = pos(num(args[args.length - 1], nodes[nodes.length - 1], 'Radius'), nodes[nodes.length - 1]);
          for (const v of args.slice(0, -1)) ctx.rounds.push({ i: v.i, r, node, rNode: nodes[nodes.length - 1] });
          return null;
        }
        // ── dimensions
        case 'distance': {
          const ax = args[2];
          if (args.length === 3) {
            need(isP(args[0]) && isP(args[1]) && (ax === 'x' || ax === 'y'), 'zwei Punkte und die Richtung "x" oder "y"');
            const [a, b] = [args[0].i, args[1].i], k = ax;
            // the side on which the second point was drawn stays
            return dim('distance ' + ax, v => ({ t: 'd' + k, a, b, v: P(b)[k] < P(a)[k] ? -v : v }));
          }
          need(args.length === 2, 'zwei Punkte, Punkt und Linie oder zwei parallele Linien');
          const [a, b] = isP(args[0]) || !isP(args[1]) ? args : [args[1], args[0]];
          if (isP(a) && isP(b)) return dim(name, (v, n) => ({ t: 'dist', a: a.i, b: b.i, v: pos(v, n) }));
          need((isP(a) || isL(a)) && isL(b), 'zwei Punkte, Punkt und Linie oder zwei parallele Linien');
          return dim(name, (v, n) => ({ t: 'lineDist', p: isP(a) ? a.i : pair(a)[0], l: pair(b), v: pos(v, n) }));
        }
        case 'length':
          need(args.length === 1 && isL(args[0]), 'eine Linie');
          return dim(name, (v, n) => ({ t: 'dist', a: pair(args[0])[0], b: pair(args[0])[1], v: pos(v, n) }));
        case 'radius': case 'diameter':
          need(args.length === 1 && round(args[0]), 'einen Kreis oder Bogen');
          return dim(name, (v, n) => ({ t: 'radius', r: args[0].r, v: pos(v, n) / (name === 'radius' ? 1 : 2) }));
        case 'angle': {
          need((args.length === 1 || args.length === 2) && args.every(isL), 'zwei Linien, oder eine Linie für den Winkel zur X-Achse');
          let l = pair(args[0]);
          if (args.length === 1) return dim(name, v => ({ t: 'angleX', l, v: v * Math.PI / 180 }));
          let m = pair(args[1]);
          // measured at the common point; the side on which it was drawn stays
          const c = l.find(q => m.includes(q));
          if (c != null) { if (l[1] === c) l = [l[1], l[0]]; if (m[1] === c) m = [m[1], m[0]]; }
          const d = ([a, b]) => [P(b).x - P(a).x, P(b).y - P(a).y], u = d(l), w = d(m), left = u[0] * w[1] - u[1] * w[0] >= 0;
          return dim(name, (v, n) => { if (!(v > 0 && v < 180)) throw RunErr('Winkel zwischen 0 und 180 Grad', n); return { t: 'angle', l, m, v: (left ? v : -v) * Math.PI / 180 }; });
        }
      }
    }
    // tangent condition; at a common point it is an angle between line and radius, which the solver handles exactly
    function tangentCons(model, x, y, isL, pair, node) {
      if (isL(x) && isL(y)) throw RunErr('Zwei Linien können sich nicht tangential berühren – parallel oder on verwenden', node);
      if (isL(y)) [x, y] = [y, x];
      const ends = e => [e.a, e.b].filter(q => q != null);
      if (isL(x)) {
        const l = pair(x), c = ends(y).find(q => l.includes(q));
        return c != null ? { t: 'perpendicular', l, m: [c, y.c] } : { t: 'lineDist', p: y.c, l, r: y.r };
      }
      const c = ends(x).find(q => ends(y).includes(q));
      if (c != null) return { t: 'onLine', p: c, l: [x.c, y.c] };
      const P = i => model.points[i], d = Math.hypot(P(x.c).x - P(y.c).x, P(x.c).y - P(y.c).y);
      return { t: 'touch', a: x.c, b: y.c, r: x.r, q: y.r, inside: d < Math.max(model.radii[x.r], model.radii[y.r]) };
    }
    // closed outline(s) → cross-section; what is missing is described in Profile.open
    function sketchProfile(ctx, info) {
      const P = info.points, label = i => ctx.names[i] ? `„${ctx.names[i].name}“` : `Punkt ${i + 1}`;
      const none = msg => new Profile([], msg);
      const E = ctx.edges.filter(e => !e.aux), loops = [];
      if (!E.length) return none('Die Skizze hat noch keine Kontur');
      const at = new Map();
      for (const e of E) if (e.kind === 'circle') loops.push([{ t: 'circle', c: P[e.c], r: info.radii[e.r] }]);
      else for (const q of [e.a, e.b]) at.set(q, (at.get(q) || []).concat([e]));
      for (const [q, list] of at) if (list.length !== 2) return none(list.length < 2 ? `Die Kontur ist bei ${label(q)} offen` : `Bei ${label(q)} treffen sich mehr als zwei Linien – Hilfslinien mit aux=true kennzeichnen`);
      const seg = (e, from) => {
        const a = P[from], b = P[e.a === from ? e.b : e.a];
        if (e.kind === 'line') return { t: 'line', a, b };
        const c = P[e.c], r = info.radii[e.r], a0 = Math.atan2(P[e.a][1] - c[1], P[e.a][0] - c[0]); let a1 = Math.atan2(P[e.b][1] - c[1], P[e.b][0] - c[0]);
        while (a1 <= a0 + 1e-9) a1 += 2 * Math.PI;
        const t = (a0 + a1) / 2;
        return { t: 'arc', a, m: [c[0] + r * Math.cos(t), c[1] + r * Math.sin(t)], b };
      };
      const used = new Set(), loopOf = new Map();
      for (const e0 of E) {
        if (e0.kind === 'circle' || used.has(e0)) continue;
        const loop = [], corners = [];
        let e = e0, q = e0.a;
        do { used.add(e); corners.push(q); loop.push(seg(e, q)); q = e.a === q ? e.b : e.a; e = at.get(q).find(x => x !== e) || e; } while (!used.has(e));
        if (q !== e0.a) return none('Die Kontur ist nicht geschlossen');
        loopOf.set(loop, corners); loops.push(loop);
      }
      for (const loop of loops) for (const s of loop) if (s.t !== 'circle' && Math.hypot(s.a[0] - s.b[0], s.a[1] - s.b[1]) < 1e-6) return none('Eine Linie der Kontur hat die Länge 0');
      // rounded corners: shorten both lines, put an arc between them
      for (const rd of ctx.rounds) {
        const loop = [...loopOf.keys()].find(l => loopOf.get(l).includes(rd.i));
        if (!loop) throw RunErr(`${label(rd.i)} ist keine Ecke der Kontur`, rd.node);
        const V = P[rd.i], near = p => Math.hypot(p[0] - V[0], p[1] - V[1]) < 1e-9, i = loop.findIndex(s => near(s.a)), j = loop.findIndex(s => near(s.b));
        if (i < 0 || j < 0) throw RunErr(`${label(rd.i)} ist schon gerundet`, rd.node);
        const out = loop[i], inn = loop[j];
        if (out.t !== 'line' || inn.t !== 'line') throw RunErr('round geht nur an Ecken zwischen zwei Linien', rd.node);
        const u = norm([inn.a[0] - V[0], inn.a[1] - V[1], 0]), w = norm([out.b[0] - V[0], out.b[1] - V[1], 0]), half = Math.acos(Math.max(-1, Math.min(1, dot(u, w)))) / 2;
        if (Math.PI / 2 - half < 1e-6) continue; // straight on
        const cut = rd.r / Math.tan(half), room = Math.min(Math.hypot(inn.a[0] - V[0], inn.a[1] - V[1]), Math.hypot(out.b[0] - V[0], out.b[1] - V[1]));
        if (cut > room - 1e-6) throw RunErr(`Radius ${K.formatNum(rd.r, 2)} ist zu groß für die Ecke ${label(rd.i)}`, rd.rNode);
        const m = norm(add(u, w)), k = rd.r / Math.sin(half) - rd.r, S = [V[0] + u[0] * cut, V[1] + u[1] * cut], T = [V[0] + w[0] * cut, V[1] + w[1] * cut];
        inn.b = S; out.a = T;
        loop.splice(j + 1, 0, { t: 'arc', a: S, m: [V[0] + m[0] * k, V[1] + m[1] * k], b: T, round: rd.i });
      }
      info.loops = loops;
      // the largest outline is the outer one, the others are holes in it
      const poly = loops.map(sampleSegs2), order = loops.map((_, i) => i).sort((a, b) => Math.abs(signedArea2(poly[b])) - Math.abs(signedArea2(poly[a])));
      if (polysCross(poly)) return none('Die Kontur überschneidet sich');
      if (Math.abs(signedArea2(poly[order[0]])) < 1e-9) return none('Die Kontur schließt keine Fläche ein');
      for (const i of order.slice(1)) {
        if (!inPoly(poly[i][0], poly[order[0]])) return none('Die Skizze hat mehrere getrennte Konturen – je Kontur eine eigene Skizze anlegen');
        if (order.slice(1).some(j => j !== i && inPoly(poly[i][0], poly[j]))) return none('Eine Aussparung liegt in einer anderen Aussparung');
      }
      return new Profile(order.map(i => loops[i]));
    }

    // ── solids
    function makeLeaf(kind, a, node, extra) {
      const env = a.$env || {};
      const id = kind + '@' + node.s + (env.iter || '');
      const leaf = Object.assign({
        kind, node, nodeS: node.s, nodeE: node.e, rp: node.rp, args: {}, argNodes: {},
        chain: [], M: M4.ident(), iter: env.iter || '', uid: id, sign: 1,
      }, extra || {});
      for (const k in a) if (!k.startsWith('$')) leaf.args[k] = a[k];
      for (const k in a.$nodes) leaf.argNodes[k] = a.$nodes[k];
      return leaf;
    }
    function primSolid(kind, a, node, build, extra) {
      const kv = v => typeof v === 'number' ? v : v instanceof Thread ? 'T:' + v.name : v instanceof Tol ? 'tol:' + v.toString() : v instanceof Profile || v instanceof Path3 ? v.key() : JSON.stringify(v);
      const key = hashStr(kind + JSON.stringify(Object.keys(a).filter(k => !k.startsWith('$')).map(k => [k, kv(a[k])])) + '@' + node.s + ':' + src.slice(node.s, node.e) + (a.$env && a.$env.iter || '') + (extra && extra.keyExtra || ''));
      const hit = cacheGet(key);
      if (hit) return hit;
      const leaf = makeLeaf(kind, a, node, extra);
      let shape;
      try { shape = build(); } catch (e) { if (e.p3s) throw e; throw RunErr(occMsg(e), node); }
      leaf.local = shape;
      const s = new Solid(shape, [leaf], key, {});
      s.origin = { node, from: [] };
      s.sid = { id: hashStr(kind + JSON.stringify(Object.keys(a).filter(k => !k.startsWith('$') && a[k] != null).map(k => [k, kv(a[k])])) + (extra && extra.keyExtra || '')), M: M4.ident() };
      cacheSet(key, s);
      return s;
    }
    function transformSolid(s, m, entry) {
      const copy = entry && entry.copy || ''; // one of several positions of an .at(point, point, …)
      const key = hashStr('T' + m.map(x => x.toFixed(9)).join(',') + (entry ? entry.op + '@' + entry.node.s + ':' + src.slice(entry.node.s, entry.node.e) + entry.iter + copy : '') + '(' + s.key + ')');
      const hit = cacheGet(key);
      if (hit) return hit;
      const leaves = s.leaves.map(l => Object.assign({}, l, { M: M4.mul(m, l.M), chain: entry ? l.chain.concat([Object.assign({ m }, entry)]) : l.chain }, copy ? { iter: l.iter + copy, uid: l.uid + copy } : null));
      const r = new Solid(s.shape ? G.transform(s.shape, m) : null, leaves, key, Object.assign({}, s.attrs), M4.mul(m, s.frame));
      r.origin = { node: entry && entry.node, from: [s] };
      r.names = s.names;
      if (s.sid) r.sid = isRigid(m) ? { id: s.sid.id, M: M4.mul(m, s.sid.M) } : { id: hashStr('X' + roundM(M4.mul(m, s.sid.M)) + s.sid.id), M: M4.ident() };
      cacheSet(key, r);
      return r;
    }
    const boxOf = s => s.box || (s.box = G.bbox(s.shape) || { min: [1, 1, 1], max: [0, 0, 0] });
    const boxesMeet = (a, b) => { const p = boxOf(a), q = boxOf(b); return [0, 1, 2].every(i => p.min[i] <= q.max[i] && q.min[i] <= p.max[i]); };
    const volumeOf = s => s.vol != null ? s.vol : (s.vol = s.shape ? G.volume(s.shape) : 0);
    // a subtraction that removes nothing is allowed, but nearly always a misplaced tool
    function noteEffect(r, a, node) {
      if (r.idle == null) r.idle = !!a.shape && (r.shape === a.shape || Math.abs(volumeOf(a) - volumeOf(r)) <= 1e-9 * Math.max(1, volumeOf(a)));
      if (r.idle && node) { const at = node.k === 'bin' ? node.b : node; res.warnings.push({ msg: 'Der abgezogene Körper trifft das Teil nicht – es wird nichts entfernt', s: at.s, e: at.e }); }
      return r;
    }
    function boolean(op, a, b, node) { return booleanMany(op, a, [b], node); }
    // op: union | diff (any number of tools) or intersect (one tool)
    function booleanMany(op, a, tools, node) {
      if (!tools.length) return a;
      const key = hashStr(op + '(' + [a].concat(tools).map(x => x.key).join(',') + ')');
      const hit = cacheGet(key);
      if (hit) return op === 'diff' ? noteEffect(hit, a, node) : hit;
      let shape = a.shape, solid = tools.filter(t => t.shape);
      try {
        if (op === 'intersect') shape = a.shape && solid.length ? G.bool(op, a.shape, solid[0].shape) : null;
        else {
          if (op === 'diff') solid = a.shape ? solid.filter(t => boxesMeet(a, t)) : [];
          else if (!shape && solid.length) shape = solid.shift().shape;
          const list = solid.map(t => t.shape);
          if (list.length === 1) shape = G.bool(op, shape, list[0]);
          else if (list.length > 1) {
            let r = null;
            try { r = G.boolMany(op, shape, list); } catch (e) { /* below: one tool at a time */ }
            if (!r) { let cur = shape; for (const t of list) { const nx = G.bool(op, cur, t); if (cur !== shape) del(cur); cur = nx; } r = cur; }
            shape = r;
          }
        }
      } catch (e) { throw RunErr(e.p3s ? e.message : occMsg(e), node); }
      let leaves = a.leaves, attrs = a.attrs;
      for (const t of tools) {
        leaves = leaves.concat(op === 'diff' ? t.leaves.map(l => Object.assign({}, l, { sign: -l.sign })) : t.leaves);
        attrs = Object.assign({}, t.attrs, attrs);
      }
      const r = new Solid(shape, leaves, key, attrs, (a.shape ? a : tools.find(t => t.shape) || a).frame);
      r.origin = { node, from: [a].concat(tools) };
      r.names = a.names;
      if (a.sid && tools.every(t => t.sid)) { const inv = M4.invert(a.sid.M); r.sid = { id: hashStr(op + a.sid.id + tools.map(t => t.sid.id + roundM(M4.mul(inv, t.sid.M))).join()), M: a.sid.M }; }
      cacheSet(key, r);
      return op === 'diff' ? noteEffect(r, a, node) : r;
    }
    function unionAll(list, node) {
      const flat = [];
      (function f(x) { if (Array.isArray(x)) x.forEach(f); else if (x instanceof Solid) flat.push(x); else if (x != null) throw RunErr(`Körper erwartet, gefunden: ${typeName(x)}`, node); })(list);
      if (!flat.length) return new Solid(null, [], 'empty', {});
      return booleanMany('union', flat[0], flat.slice(1), node);
    }
    // the operation that produced invalid geometry: the first one whose inputs are all valid
    function findInvalid(s) {
      const bad = x => { if (x.ok == null) { try { x.ok = !x.shape || G.valid(x.shape); } catch (e) { x.ok = true; } } return !x.ok; };
      for (let cur = s; ;) { const next = cur.origin && cur.origin.from.find(bad); if (!next) return cur.origin && cur.origin.node || null; cur = next; }
    }
    // outermost planar faces towards ">Z", "<X", …; all = [{ f, plane }]
    function outerFaces(all, sel, tol, node) {
      const m = /^([<>])([XYZ])$/.exec(String(sel).toUpperCase().trim());
      if (!m) throw RunErr(`Flächenauswahl „${sel}“ unbekannt (möglich: ">X", "<X", ">Y", "<Y", ">Z", "<Z" oder at=(x, y, z))`, node);
      const dir = [0, 0, 0]; dir['XYZ'.indexOf(m[2])] = m[1] === '>' ? 1 : -1;
      const hit = all.filter(x => x.plane && dot(x.plane.n, dir) > 1 - 1e-9);
      if (!hit.length) throw RunErr(`Keine ebene Fläche zeigt nach ${m[1] === '>' ? '+' : '−'}${m[2]}`, node);
      const top = Math.max(...hit.map(x => dot(x.plane.p, dir)));
      return hit.filter(x => dot(x.plane.p, dir) > top - tol); // parts of one plane (cut by a slot) count as one face
    }
    // planar face as a coordinate system: ">Z" outermost face towards +Z (also "<Z", X, Y), or the face at a point
    function solidFace(s, sel, at, node) {
      const memo = s.faces || (s.faces = new Map()), id = at ? 'at' + at.join(',') : String(sel).toUpperCase().trim();
      if (memo.has(id)) return memo.get(id);
      if (!s.shape) throw RunErr('Der Körper ist leer und hat keine Flächen', node);
      const all = [];
      G.explore(s.shape, 'face', f => all.push({ f, plane: G.facePlane(f) }));
      try {
        const bb = boxOf(s), size = len(sub(bb.max, bb.min)), tol = Math.max(1e-6, size * 1e-7);
        let hit;
        if (at) {
          const near = all.filter(x => G.pointDist(x.f, at) < 0.01);
          const where = `(${at.map(v => K.formatNum(v, 2)).join(', ')})`;
          if (!near.length) throw RunErr(`An ${where} liegt keine Fläche (mehr) – Modell geändert? Fläche neu wählen.`, node);
          hit = near.filter(x => x.plane);
          if (!hit.length) throw RunErr(`Die Fläche an ${where} ist gekrümmt – .face braucht eine ebene Fläche`, node);
          if (hit.length > 1) throw RunErr(`An ${where} treffen sich ${hit.length} Flächen – einen Punkt im Inneren der gemeinten Fläche angeben`, node);
        } else {
          hit = outerFaces(all, sel, tol, node);
        }
        // origin: middle of the bounding rectangle, so holes and slots in the face do not move it
        const { p, n } = hit[0].plane, M0 = planeFrame(p, n), inv = M4.invert(M0);
        let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
        for (const x of hit) { const t = G.transform(x.f, inv), b = G.bbox(t); del(t); x0 = Math.min(x0, b.min[0]); x1 = Math.max(x1, b.max[0]); y0 = Math.min(y0, b.min[1]); y1 = Math.max(y1, b.max[1]); }
        const c = M4.apply(M0, [(x0 + x1) / 2, (y0 + y1) / 2, 0]).map(v => Math.round(v * 1e9) / 1e9 + 0);
        const face = new Face(planeFrame(c, n));
        memo.set(id, face);
        return face;
      } finally { for (const x of all) del(x.f); }
    }
    // edge selection for fillet/chamfer: "|X|Y|Z" parallel, ">X" / "<X" on the max/min side, at=(x,y,z) nearest edge
    function selectEdges(shape, sels, at, node) {
      const all = [];
      G.explore(shape, 'edge', (e, h) => { const info = G.edgeInfo(e); if (!info.degenerate) all.push({ e, h, info }); else del(e); });
      const bb = G.bbox(shape), size = bb ? len(sub(bb.max, bb.min)) : 1, tol = Math.max(1e-4, size * 1e-6) * 10;
      const ax = { X: 0, Y: 1, Z: 2 };
      const test = (info, sel) => {
        const m = /^([|<>])([XYZ])$/i.exec(sel.trim());
        if (!m) throw RunErr(`Kantenauswahl „${sel}“ unbekannt (möglich: "|X", "|Y", "|Z", ">X", "<X", ">Y", "<Y", ">Z", "<Z")`, node);
        const i = ax[m[2].toUpperCase()];
        if (m[1] === '|') { if (info.kind !== 'line') return false; const d = norm(sub(info.b, info.a)); return Math.abs(Math.abs(d[i]) - 1) < 1e-6; }
        const ref = m[1] === '>' ? bb.max[i] : bb.min[i];
        return info.pts.every(p => Math.abs(p[i] - ref) < tol);
      };
      let pick = all;
      if (at) {
        let best = null, bd = Infinity;
        for (const x of all) {
          let d = Infinity;
          const P = x.info.pts;
          for (let k = 0; k < P.length - 1; k++) { const A = P[k], B = P[k + 1], AB = sub(B, A), L2 = dot(AB, AB); const t = L2 ? Math.max(0, Math.min(1, dot(sub(at, A), AB) / L2)) : 0; d = Math.min(d, len(sub(at, add(A, mulS(AB, t))))); }
          if (d < bd) { bd = d; best = x; }
        }
        if (!best || bd > Math.max(0.05, size * 2e-3)) throw RunErr(`An (${at.map(v => K.formatNum(v, 2)).join(', ')}) liegt keine Kante (mehr) – Modell geändert? Kante neu wählen.`, node);
        pick = [best];
      } else if (sels.length) pick = all.filter(x => sels.some(s => test(x.info, s)));
      for (const x of all) if (!pick.includes(x)) del(x.e);
      if (!pick.length) throw RunErr('Keine passende Kante gefunden', node);
      return pick;
    }
    function edgeOp(s, kind, node, env) {
      const a = bindArgs(['...'], node.args, env, node);
      for (const k in a) if (!k.startsWith('$') && k !== 'at') throw RunErr(`Unbekannter Parameter „${k}“ (möglich: at)`, a.$nodes[k].v);
      const [rv, ...sels] = a.$list;
      const r = num(rv, node);
      if (!(r > 0)) throw RunErr(kind === 'fillet' ? 'Radius muss größer als 0 sein' : 'Fasenlänge muss größer als 0 sein', node);
      if (sels.some(x => typeof x !== 'string')) throw RunErr('Kantenauswahl als Text, z. B. "|Z" oder ">Z"', node);
      const at = a.at != null ? vec3({ x: a.at }, node) : null;
      if (!s.shape) throw RunErr('Kein Körper zum Bearbeiten', node);
      const key = hashStr(kind + r + JSON.stringify(sels) + JSON.stringify(at) + '@' + node.s + ':' + src.slice(node.s, node.e) + (env.iter || '') + '(' + s.key + ')');
      const hit = cacheGet(key);
      if (hit) return hit;
      const edges = selectEdges(s.shape, sels, at, node);
      let shape;
      try { shape = G.fillet(s.shape, edges.map(x => x.e), r, kind === 'chamfer'); } catch (e) { throw RunErr(e.message, node); } finally { for (const x of edges) del(x.e); }
      // the new faces belong to a leaf of this operation, so they can be selected and found in the script
      const before = new Set(); G.explore(s.shape, 'face', (f, h) => { before.add(h); del(f); });
      const sigs = []; G.explore(shape, 'face', (f, h) => { if (!before.has(h)) sigs.push(G.faceSig(f)); del(f); });
      const leaf = makeLeaf(kind, Object.assign({ r, $env: env, $nodes: Object.assign({}, a.$nodes, a.$nodes.$0 ? { r: a.$nodes.$0 } : {}) }, at ? { at } : {}), node, { localSigs: sigs, local: null, edgeOp: { r, sels, at, n: edges.length } });
      const res2 = new Solid(shape, s.leaves.concat([leaf]), key, Object.assign({}, s.attrs), s.frame);
      res2.origin = { node, from: [s] };
      res2.names = s.names;
      res2.sid = opSid(s, kind + r + JSON.stringify([sels, at]));
      cacheSet(key, res2);
      return res2;
    }
    // sid: identity of a shape without its position in space and in the script; equal parts are counted by it
    function opSid(s, what) { return s.sid && { id: hashStr(what + roundM(s.sid.M) + s.sid.id), M: s.sid.M }; }
    // hollow body with walls of thickness t inside the given shape
    function shellOp(s, node, env) {
      const a = bindArgs(['t', 'open'], node.args, env, node), t = num(a.t, node);
      if (!(t > 0)) throw RunErr('Wandstärke muss größer als 0 sein', node);
      const sels = a.open == null ? [] : [a.open].flat();
      if (sels.some(x => typeof x !== 'string')) throw RunErr('open braucht eine Flächenauswahl, z. B. ">Z" oder [">Z", "<X"]', node);
      if (!s.shape) throw RunErr('Kein Körper zum Bearbeiten', node);
      const key = hashStr('shell' + t + JSON.stringify(sels) + '@' + node.s + ':' + src.slice(node.s, node.e) + (env.iter || '') + '(' + s.key + ')');
      const hit = cacheGet(key);
      if (hit) return hit;
      // coplanar neighbours left over from unions must be one face, otherwise the offset fails
      let base = G.unify(s.shape);
      if (base && !G.valid(base)) { del(base); base = null; }
      const all = [], before = new Set();
      G.explore(base || s.shape, 'face', (f, h) => { before.add(h); all.push({ f, plane: sels.length ? G.facePlane(f) : null }); });
      let shape;
      try {
        const bb = boxOf(s), tol = Math.max(1e-6, len(sub(bb.max, bb.min)) * 1e-7), open = new Set();
        for (const sel of sels) for (const x of outerFaces(all, sel, tol, node)) open.add(x.f);
        shape = G.shell(base || s.shape, [...open], t);
      } finally { for (const x of all) del(x.f); if (base) del(base); }
      if (!shape) throw RunErr('Diese Form lässt sich nicht mit gleichmäßiger Wandstärke aushöhlen. Oft hilft: dünnere Wand, kleinere oder spätere Rundungen, oder den Hohlraum als eigenen Körper abziehen.', node);
      const sigs = []; G.explore(shape, 'face', (f, h) => { if (!before.has(h)) sigs.push(G.faceSig(f)); del(f); });
      const leaf = makeLeaf('shell', a, node, { localSigs: sigs, local: null, edgeOp: { shell: true, r: t, sels, n: 0 } });
      const r = new Solid(shape, s.leaves.concat([leaf]), key, Object.assign({}, s.attrs), s.frame);
      r.origin = { node, from: [s] };
      r.names = s.names;
      r.sid = opSid(s, 'shell' + t + JSON.stringify(sels));
      cacheSet(key, r);
      return r;
    }
    function vec3(a, node, names) {
      // accepts (x,y,z) or ([x,y,z])
      const n = names || ['x', 'y', 'z'];
      if (Array.isArray(a[n[0]])) { const v = a[n[0]]; return [num(v[0] || 0, node), num(v[1] || 0, node), num(v[2] || 0, node)]; }
      return [num(a[n[0]] == null ? 0 : a[n[0]], node), num(a[n[1]] == null ? 0 : a[n[1]], node), num(a[n[2]] == null ? 0 : a[n[2]], node)];
    }
    // .at(x, y, z), .at((x, y, z)), or several points: .at((x, y), (x, y), …) and .at(list) give one body per point
    function moveSolid(s, node, env) {
      const a = bindArgs(['...'], node.args, env, node), L = a.$list, names = ['x', 'y', 'z'];
      for (const k in a) if (!k.startsWith('$') && !names.includes(k)) throw RunErr(`Unbekannter Parameter „${k}“ (möglich: x, y, z)`, a.$nodes[k].v);
      const place = (v, more) => transformSolid(s, M4.translate(v[0], v[1], v[2]), Object.assign({ op: 'at', node, iter: env.iter || '', argNodes: {}, args: v }, more));
      const bare = n => n && n.k === 'paren' ? bare(n.a) : n;
      let pts = null, src2 = [];
      if (L.length === 1 && Array.isArray(L[0]) && L[0].every(isPoint)) { pts = L[0]; const v = bare(a.$nodes.$0.v); if (v.k === 'vec' && v.items.length === pts.length) src2 = v.items; }
      else if (L.length > 1 && L.every(isPoint)) { pts = L; src2 = L.map((_, i) => a.$nodes['$' + i].v); }
      if (pts) {
        if (names.some(n => n in a)) throw RunErr('Entweder Punkte oder x, y, z angeben', node);
        return pts.map((p, i) => place([+p[0], +p[1], +(p[2] || 0)], { copy: '/p' + i, point: bare(src2[i]) || null }));
      }
      if (L.some(Array.isArray) && !(L.length === 1 && isPoint(L[0]))) throw RunErr('.at braucht x, y, z oder Punkte (x, y, z)', node);
      let k = 0; const nodes = {};
      for (const n of names) if (n in a) nodes[n] = a.$nodes[n];
      L.forEach((v, i) => { while (k < 3 && names[k] in a) k++; if (k > 2) throw RunErr('Zu viele Argumente', a.$nodes['$' + i].v); a[names[k]] = v; nodes[names[k]] = a.$nodes['$' + i]; });
      return place(vec3(a, node), { argNodes: nodes });
    }
    function solidMethod(s, name, node, env) {
      if (name === 'shell') return shellOp(s, node, env);
      if (name === 'fillet' || name === 'chamfer') return edgeOp(s, name, node, env);
      if (name === 'face') {
        const a = bindArgs(['sel', 'at'], node.args, env, node);
        if ((a.sel == null) === (a.at == null)) throw RunErr('.face braucht eine Auswahl, z. B. ">Z", oder einen Punkt at=(x, y, z)', node);
        if (a.sel != null && typeof a.sel !== 'string') throw RunErr('Flächenauswahl als Text, z. B. ">Z", oder als Punkt mit at=(x, y, z)', node);
        const f = solidFace(s, a.sel, a.at != null ? vec3({ x: a.at }, node) : null, node);
        res.values.set('.' + node.fn.nameS, f);
        return f;
      }
      if (name === 'from') {
        // place s in the frame of another body (or of an earlier part given by name)
        const a = bindArgs(['ref'], node.args, env, node);
        const ref = placeOf(a.ref, node, '.from');
        const entry = { op: 'from', node, iter: env.iter || '', argNodes: a.$nodes, args: {} };
        return transformSolid(s, ref.frame, entry);
      }
      if (name === 'join') {
        // put the own place of s onto the target; two faces look at each other, a frame keeps its direction
        const a = bindArgs(['own', 'to', 'turn', 'slide', 'flip'], node.args, env, node);
        if (a.own == null || a.to == null) throw RunErr('.join braucht die eigene Stelle und das Ziel, z. B. a.join(a.auge, "Halter".face(">Z"))', node);
        if (/^\s*[<>][xyz]\s*$/i.test(a.own)) a.own = solidFace(s, a.own, null, a.$nodes.own.v);
        else if (typeof a.own === 'string') { if (!s.names || !s.names.vars.has(a.own)) throw RunErr(`Der Körper hat keine Stelle „${a.own}“`, a.$nodes.own.v); a.own = namedValue(s, a.own); }
        const own = placeOf(a.own, a.$nodes.own.v, '.join'), to = placeOf(a.to, a.$nodes.to.v, '.join');
        const turn = a.turn == null ? 0 : num(a.turn, a.$nodes.turn.v), slide = a.slide == null ? 0 : num(a.slide, a.$nodes.slide.v);
        const meet = (own instanceof Face && !own.free && to instanceof Face && !to.free) !== !!a.flip;
        const m = M4.mul(M4.mul(to.frame, M4.mul(M4.translate(0, 0, slide), M4.rotZ(turn))), M4.mul(meet ? M4.rotX(180) : M4.ident(), M4.invert(own.frame)));
        return transformSolid(s, m, { op: 'join', node, iter: env.iter || '', argNodes: a.$nodes, args: { turn, slide } });
      }
      if (name === 'bom') {
        const a = bindArgs(['nr', 'note'], node.args, env, node), bom = Object.assign({}, s.attrs.bom);
        for (const k of ['nr', 'note']) if (a[k] != null) bom[k] = typeof a[k] === 'number' ? K.formatNum(a[k]) : String(a[k]);
        return derive(s, { attrs: Object.assign({}, s.attrs, { bom }) });
      }
      if (name === 'at' || name === 'move') return moveSolid(s, node, env);
      const sigs = { rot: ['x', 'y', 'z', 'pivot'], rotate: ['x', 'y', 'z', 'pivot'], mirror: ['x', 'y', 'z', 'pivot'], scale: ['x', 'y', 'z', 'pivot'], color: ['c'], material: ['m'], name: ['n'] };
      if (!sigs[name]) throw RunErr(`Unbekannte Methode „.${name}“ (möglich: at, rot, mirror, scale, from, join, face, shell, fillet, chamfer, color, material, name, bom)`, node.fn);
      const a = bindArgs(sigs[name], node.args, env, node);
      const entry = { op: name === 'rotate' ? 'rot' : name, node, iter: env.iter || '', argNodes: a.$nodes, args: {} };
      // pivot=(x, y, z) or pivot=body (origin of its placement): rotate/mirror/scale about that point
      let pv = null;
      if (a.pivot != null) {
        if (Array.isArray(a.pivot) && a.pivot.length && isSolids(a.pivot)) a.pivot = a.pivot.flat(Infinity)[0];
        if (a.pivot instanceof Solid || a.pivot instanceof Face) pv = M4.apply(a.pivot.frame, [0, 0, 0]);
        else if (Array.isArray(a.pivot) && (a.pivot.length === 2 || a.pivot.length === 3)) pv = [num(a.pivot[0], node), num(a.pivot[1], node), a.pivot.length === 3 ? num(a.pivot[2], node) : 0];
        else throw RunErr(`pivot braucht einen Punkt (x, y, z), einen Körper oder eine Fläche, gefunden: ${typeName(a.pivot)}`, a.$nodes.pivot || node);
        entry.pivot = pv;
      }
      const about = m => pv ? M4.mul(M4.translate(pv[0], pv[1], pv[2]), M4.mul(m, M4.translate(-pv[0], -pv[1], -pv[2]))) : m;
      if (name === 'rot' || name === 'rotate') {
        const v = vec3(a, node); entry.args = v;
        const m = M4.mul(M4.rotZ(v[2]), M4.mul(M4.rotY(v[1]), M4.rotX(v[0])));
        return transformSolid(s, about(m), entry);
      }
      if (name === 'mirror') {
        const v = norm(vec3(a, node));
        const m = [1 - 2 * v[0] * v[0], -2 * v[0] * v[1], -2 * v[0] * v[2], 0, -2 * v[1] * v[0], 1 - 2 * v[1] * v[1], -2 * v[1] * v[2], 0, -2 * v[2] * v[0], -2 * v[2] * v[1], 1 - 2 * v[2] * v[2], 0, 0, 0, 0, 1];
        return transformSolid(s, about(m), entry);
      }
      if (name === 'scale') {
        let v;
        if (a.y == null && a.z == null && !Array.isArray(a.x)) { const k = num(a.x, node); v = [k, k, k]; } else v = vec3(a, node);
        if (Math.abs(v[0] - v[1]) > 1e-12 || Math.abs(v[0] - v[2]) > 1e-12) throw RunErr('Nur gleichmäßiges Skalieren ist möglich, z. B. .scale(2)', node);
        if (!(v[0] > 0)) throw RunErr('Faktor muss größer als 0 sein', node);
        return transformSolid(s, about(M4.scale(v[0], v[1], v[2])), entry);
      }
      const attrs = Object.assign({}, s.attrs);
      if (name === 'color') attrs.color = parseColor(a.c, node);
      if (name === 'material') {
        const m = String(a.m);
        if (!MATERIALS[m]) throw RunErr(`Unbekannter Werkstoff „${m}“ (bekannt: ${Object.keys(MATERIALS).join(', ')})`, node);
        attrs.material = m; attrs.materialNode = node;
      }
      if (name === 'name') attrs.name = String(a.n);
      return derive(s, { attrs });
    }
    function parseColor(c, node) {
      if (typeof c === 'string') {
        if (/^#[0-9a-f]{6}$/i.test(c)) return c;
        if (/^#[0-9a-f]{3}$/i.test(c)) return '#' + c.slice(1).split('').map(x => x + x).join('');
        if (COLORS[c.toLowerCase()]) return COLORS[c.toLowerCase()];
      }
      if (Array.isArray(c)) return '#' + c.slice(0, 3).map(x => Math.round(Math.max(0, Math.min(1, x)) * 255).toString(16).padStart(2, '0')).join('');
      throw RunErr('Farbe als "#rrggbb" oder Name (rot, blau, …)', node);
    }

    // ── builtins
    function threadOf(v, node) {
      if (v instanceof Thread) return v;
      if (typeof v === 'string' && METRIC[v]) return new Thread(v, METRIC[v]);
      throw RunErr(`Gewindegröße erwartet (z. B. M6; verfügbar: ${Object.keys(METRIC).join(', ')})`, node);
    }
    function builtins() {
      const B = {};
      const def = (name, sig, impl, doc) => { B[name] = new Builtin(name, sig, impl, doc); };
      const T = 2000; // through length
      def('box', ['x', 'y', 'z', 'center', 'chamfer'], (a, node) => {
        let x = a.x, y = a.y, z = a.z;
        if (Array.isArray(x)) { [x, y, z] = x; }
        x = num(x, node); y = num(y == null ? x : y, node); z = num(z == null ? x : z, node);
        if (!(x > 0 && y > 0 && z > 0)) throw RunErr('Maße müssen größer als 0 sein', node);
        const c = a.chamfer ? num(a.chamfer, node) : 0;
        if (c < 0 || c * 2 >= Math.min(x, y, z)) throw RunErr('Fase zu groß', node);
        return primSolid('box', a, node, () => {
          const s = G.box(x, y, z, !!a.center);
          if (!(c > 0)) return s;
          const es = []; G.explore(s, 'edge', e => es.push(e));
          try { return G.fillet(s, es, c, true); } finally { del(s, ...es); }
        }, { dims: [x, y, z], center: !!a.center });
      }, 'Quader');
      def('cylinder', ['d', 'h', 'center', 'r', 'fn'], (a, node) => {
        const d = a.r != null ? 2 * num(a.r, node) : num(a.d, node), h = num(a.h, node);
        if (!(d > 0 && h > 0)) throw RunErr('Durchmesser und Höhe müssen größer als 0 sein', node);
        return primSolid('cylinder', a, node, () => G.cyl(d / 2, h, a.center ? -h / 2 : 0), { feature: { type: 'cyl', d, z0: a.center ? -h / 2 : 0, z1: a.center ? h / 2 : h, tol: a.d instanceof Tol ? a.d : null } });
      }, 'Zylinder');
      def('cone', ['d1', 'd2', 'h', 'center', 'fn'], (a, node) => {
        const d1 = num(a.d1, node), d2 = num(a.d2, node), h = num(a.h, node), z0 = a.center ? -h / 2 : 0;
        if (!(h > 0) || d1 < 0 || d2 < 0 || !(d1 + d2 > 0)) throw RunErr('Durchmesser ≥ 0 und Höhe > 0', node);
        return primSolid('cone', a, node, () => G.cone(d1 / 2, d2 / 2, h, z0), { feature: { type: 'axis', z0, z1: z0 + h } });
      }, 'Kegelstumpf');
      def('sphere', ['d', 'fn', 'r'], (a, node) => {
        const d = a.r != null ? 2 * num(a.r, node) : num(a.d, node);
        if (!(d > 0)) throw RunErr('Durchmesser muss größer als 0 sein', node);
        return primSolid('sphere', a, node, () => G.sphere(d / 2));
      }, 'Kugel');
      def('tube', ['d', 'di', 'h', 'fn'], (a, node) => {
        const d = num(a.d, node), di = num(a.di, node), h = num(a.h, node);
        if (!(di > 0 && di < d && h > 0)) throw RunErr('0 < Innendurchmesser < Außendurchmesser, Höhe > 0', node);
        return primSolid('tube', a, node, () => { const o = G.cyl(d / 2, h, 0), i = G.cyl(di / 2, h + 2, -1); try { return G.bool('diff', o, i); } finally { del(o, i); } }, { feature: { type: 'cyl', d: di, z0: 0, z1: h, outer: d } });
      }, 'Rohr');
      // points may be given one per argument – path((0,0,0), (50,0,0), r=10) – or as one list
      const isPt = v => Array.isArray(v) && v.length >= 2 && v.length <= 3 && v.every(x => typeof x === 'number' || x instanceof Tol);
      const pointsArg = (a, node, named) => {
        for (const k in a) if (!k.startsWith('$') && !named.includes(k)) throw RunErr(`Unbekannter Parameter „${k}“ (möglich: ${named.join(', ')})`, a.$nodes[k] ? a.$nodes[k].v : node);
        const L = a.$list;
        if (L.length === 1) return L[0];
        if (L.length >= 2 && L.every(isPt)) return L;
        if (!L.length) throw RunErr('Punkte fehlen, z. B. (0, 0), (10, 0), (10, 5)', node);
        throw RunErr('Punkte als Tupel angeben: entweder jeder Punkt ein Argument – (0, 0), (10, 0), … – oder alle in einer Liste', node);
      };
      const toProfile = (v, node, what) => {
        if (v instanceof Profile) { if (v.open) throw RunErr(v.open, node); return v; }
        if (Array.isArray(v) && v.length >= 3 && v.every(p => Array.isArray(p) && p.length >= 2)) {
          const pts = v.map(p => [num(p[0], node), num(p[1], node)]);
          if (Math.abs(signedArea2(pts)) < 1e-9) throw RunErr('Die Punkte schließen keine Fläche ein', node);
          return new Profile([polySegs(pts)]);
        }
        throw RunErr(`${what || 'Querschnitt'} erwartet: rect(), circle(), polygon((x, y), …) oder Punkte`, node);
      };
      const toPath = (v, node) => {
        if (v instanceof Path3) return v;
        if (Array.isArray(v) && v.length >= 2 && v.every(p => Array.isArray(p) && p.length >= 2)) {
          const pts = v.map(p => [num(p[0], node), num(p[1], node), num(p[2] || 0, node)]);
          const r = filletPath(pts, 0, false, []);
          return new Path3(r.segs, r.pts, false, { ctrl: pts });
        }
        throw RunErr('Pfad erwartet: path((x, y, z), …, r=…), arc(), helix() oder Punkte', node);
      };
      def('extrude', ['points', 'h', 'taper', 'to'], (a, node) => {
        const prof = toProfile(a.points, node, 'Querschnitt');
        if (a.to != null) {
          if (a.h != null || a.taper != null) throw RunErr('Entweder h (mit taper) oder to angeben', node);
          if (!(a.to instanceof Face)) throw RunErr(`to braucht eine Fläche, z. B. k.face(">Z"), gefunden: ${typeName(a.to)}`, a.$nodes.to.v);
          const n = a.to.normal, p = a.to.center;
          if (Math.abs(n[2]) < 0.05) throw RunErr('Die Fläche steht senkrecht, eine Extrusion in Z trifft sie nicht', a.$nodes.to.v);
          const zs = prof.contours[0].map(q => p[2] + ((p[0] - q[0]) * n[0] + (p[1] - q[1]) * n[1]) / n[2]), z0 = Math.min(...zs), z1 = Math.max(...zs);
          if (z0 < 1e-9 && z1 > -1e-9) throw RunErr('Die Fläche schneidet oder berührt den Querschnitt bei z = 0', a.$nodes.to.v);
          return primSolid('extrude', { points: prof, to: a.to.frame.map(v => K.formatNum(v, 9)).join(), $env: a.$env, $nodes: a.$nodes }, node, () => {
            if (z1 - z0 < 1e-9) return G.prism(prof, z1);
            // sloped face: longer prism, cut off by a large box above the face
            const up = z0 > 0, s = G.prism(prof, up ? z1 + 1 : z0 - 1), R = 4 * (Math.abs(z1) + Math.abs(z0) + Math.hypot(...prof.bbox()) + len(p) + 1);
            const box = G.box(R, R, R, true), cut = G.transform(box, M4.mul(planeFrame(p, mulS(n, Math.sign(n[2]) * (up ? 1 : -1))), M4.translate(0, 0, R / 2)));
            try { return G.bool('diff', s, cut); } finally { del(s, box, cut); }
          }, { profile: prof });
        }
        const h = num(a.h, node), taper = a.taper == null ? 0 : num(a.taper, node);
        if (!(h > 0)) throw RunErr('Höhe muss größer als 0 sein', node);
        if (Math.abs(taper) >= 80) throw RunErr('taper: Winkel zwischen -80 und 80 Grad', node);
        if (taper) return primSolid('extrude', { points: prof, h, taper, $env: a.$env, $nodes: a.$nodes }, node, () => {
          const s = G.prism(prof, h);
          let r;
          try { r = G.taper(s, taper); if (!G.valid(r) || (G.volume(r) < G.volume(s)) !== (taper > 0)) throw new Error('Schräge nicht möglich (Winkel oder Höhe zu groß?)'); } finally { del(s); }
          return r;
        });
        return primSolid('extrude', { points: prof, h, $env: a.$env, $nodes: a.$nodes }, node, () => G.prism(prof, h), { profile: prof });
      }, 'Querschnitt extrudieren');
      def('loft', ['...'], (a, node) => {
        for (const k in a) if (!k.startsWith('$') && k !== 'ruled') throw RunErr(`Unbekannter Parameter „${k}“ (möglich: ruled)`, a.$nodes[k].v);
        const items = a.$list.map((v, i) => {
          if (!Array.isArray(v) || v.length !== 2 || !isNumLike(v[1])) throw RunErr('Je Querschnitt ein Paar (Querschnitt, Höhe), z. B. (circle(20), 30)', a.$nodes['$' + i].v);
          return { prof: toProfile(v[0], a.$nodes['$' + i].v), h: +v[1] };
        });
        if (items.length < 2) throw RunErr('loft braucht mindestens zwei Querschnitte', node);
        for (let i = 1; i < items.length; i++) if (!(items[i].h > items[i - 1].h)) throw RunErr('Die Höhen müssen von Querschnitt zu Querschnitt größer werden', a.$nodes['$' + i].v);
        const holes = items[0].prof.exact.length;
        if (items.some(x => x.prof.exact.length !== holes)) throw RunErr('Alle Querschnitte brauchen gleich viele Aussparungen', node);
        return primSolid('loft', { sections: JSON.stringify(items.map(x => [x.prof.key(), x.h])), ruled: !!a.ruled, $env: a.$env, $nodes: a.$nodes }, node, () => {
          const body = c => G.loft(items.map(x => G.segs2to3(x.prof.exact[c], p => [p[0], p[1], x.h])), !!a.ruled);
          let s = body(0);
          for (let c = 1; c < holes; c++) { const t = body(c), r = G.bool('diff', s, t); del(s, t); s = r; }
          if (!G.valid(s)) throw new Error('Der Übergang zwischen den Querschnitten durchdringt sich selbst');
          return s;
        });
      }, 'Übergangskörper');
      def('rect', ['w', 'h', 'center', 'r'], (a, node) => {
        const w = num(a.w, node), h = a.h == null ? w : num(a.h, node), c = a.center !== false;
        if (!(w > 0 && h > 0)) throw RunErr('Breite und Höhe müssen größer als 0 sein', node);
        const x0 = c ? -w / 2 : 0, y0 = c ? -h / 2 : 0, x1 = x0 + w, y1 = y0 + h;
        const r = a.r ? Math.min(num(a.r, node), w / 2, h / 2) : 0;
        if (!(r > 0)) return new Profile([polySegs([[x0, y0], [x1, y0], [x1, y1], [x0, y1]])]);
        const q = r * (1 - Math.SQRT1_2), segs = [];
        const L = (a2, b2) => { if (Math.hypot(a2[0] - b2[0], a2[1] - b2[1]) > 1e-9) segs.push({ t: 'line', a: a2, b: b2 }); };
        L([x0 + r, y0], [x1 - r, y0]); segs.push({ t: 'arc', a: [x1 - r, y0], m: [x1 - q, y0 + q], b: [x1, y0 + r] });
        L([x1, y0 + r], [x1, y1 - r]); segs.push({ t: 'arc', a: [x1, y1 - r], m: [x1 - q, y1 - q], b: [x1 - r, y1] });
        L([x1 - r, y1], [x0 + r, y1]); segs.push({ t: 'arc', a: [x0 + r, y1], m: [x0 + q, y1 - q], b: [x0, y1 - r] });
        L([x0, y1 - r], [x0, y0 + r]); segs.push({ t: 'arc', a: [x0, y0 + r], m: [x0 + q, y0 + q], b: [x0 + r, y0] });
        return new Profile([segs]);
      }, 'Rechteck-Querschnitt');
      def('circle', ['d', 'fn', 'r'], (a, node) => {
        const d = a.r != null ? 2 * num(a.r, node) : num(a.d, node);
        if (!(d > 0)) throw RunErr('Durchmesser muss größer als 0 sein', node);
        return new Profile([[{ t: 'circle', c: [0, 0], r: d / 2 }]]);
      }, 'Kreis-Querschnitt');
      def('ring', ['d', 'di', 'fn'], (a, node) => {
        const d = num(a.d, node), di = num(a.di, node);
        if (!(di > 0 && di < d)) throw RunErr('Innendurchmesser muss zwischen 0 und d liegen', node);
        return new Profile([[{ t: 'circle', c: [0, 0], r: d / 2 }], [{ t: 'circle', c: [0, 0], r: di / 2 }]]);
      }, 'Kreisring-Querschnitt');
      def('polygon', ['...'], (a, node) => toProfile(pointsArg(a, node, []), node), 'Querschnitt aus Punkten');
      def('path', ['...'], (a, node) => {
        const raw = pointsArg(a, node, ['r', 'closed']);
        if (!Array.isArray(raw) || raw.length < 2) throw RunErr('Mindestens zwei Punkte', node);
        const pts = raw.map(p => [num(p[0], node), num(p[1], node), num(p[2] || 0, node)]);
        const closed = !!a.closed, r = a.r ? num(a.r, node) : 0;
        const bends = [];
        const f = filletPath(pts, r, closed, bends);
        if (bends.reduced) res.warnings.push({ msg: `Biegeradius auf ${K.formatNum(bends.reduced, 2)} mm verkleinert – Schenkel zu kurz für r = ${K.formatNum(r)}`, s: node.s, e: node.e });
        return new Path3(f.segs, f.pts, closed, { ctrl: pts, bends });
      }, 'Pfad');
      def('arc', ['r', 'angle', 'fn'], (a, node) => {
        const r = num(a.r, node), ang = a.angle == null ? 360 : num(a.angle, node);
        if (!(r > 0) || !ang) throw RunErr('Radius > 0 und Winkel ≠ 0', node);
        const full = Math.abs(Math.abs(ang) - 360) < 1e-9;
        const n = Math.max(2, Math.ceil(segCount(2 * r, a.fn) * Math.abs(ang) / 360)), pts = [];
        for (let i = 0; i < (full ? n : n + 1); i++) { const t = ang * i / n * Math.PI / 180; pts.push([r * cosE(t), r * sinE(t), 0]); }
        const P = t => [r * cosE(t * Math.PI / 180), r * sinE(t * Math.PI / 180), 0];
        const segs = full ? [{ t: 'circle', c: [0, 0, 0], n: [0, 0, 1], r, x: [1, 0, 0] }] : [{ t: 'arc', a: P(0), m: P(ang / 2), b: P(ang) }];
        return new Path3(segs, pts, full);
      }, 'Kreisbogen');
      def('helix', ['d', 'pitch', 'turns', 'fn'], (a, node) => {
        const d = num(a.d, node), pt = num(a.pitch, node), tu = num(a.turns, node);
        if (!(d > 0 && pt > 0 && tu > 0)) throw RunErr('Durchmesser, Steigung und Windungen müssen größer als 0 sein', node);
        const n = Math.max(8, Math.ceil(24 * tu)), pts = [];
        if (n > 5000) throw RunErr('Schraubenlinie zu lang', node);
        for (let i = 0; i <= n; i++) { const t = tu * i / n; pts.push([d / 2 * Math.cos(t * 2 * Math.PI), d / 2 * Math.sin(t * 2 * Math.PI), pt * t]); }
        // exact helix, one edge per turn: smaller faces keep booleans and hidden-line removal fast
        const segs = [];
        for (let u = 0; u < tu - 1e-9; u += 0.5) segs.push({ t: 'helix', c: [0, 0, 0], ax: [0, 0, 1], x: [1, 0, 0], r: d / 2, pitch: pt, hand: 1, u0: u, u1: Math.min(tu, u + 0.5) });
        return new Path3(segs, pts, false, { axis: [[0, 0, 0], [0, 0, pt * tu]] });
      }, 'Schraubenlinie');
      def('sweep', ['profile', 'path', 'round'], (a, node) => {
        const prof = toProfile(a.profile, node), pth = toPath(a.path, node);
        const rd = a.round == null || a.round === false ? '' : a.round === true ? 'both' : String(a.round).toLowerCase();
        const caps = { start: ['both', 'beide', 'start', 'anfang'].includes(rd), end: ['both', 'beide', 'end', 'ende'].includes(rd) };
        if (rd && !caps.start && !caps.end) throw RunErr('round: true (beide Enden), "start" oder "ende"', node);
        if (rd && pth.closed) throw RunErr('Ein geschlossener Pfad hat keine Enden zum Abrunden', node);
        const circ = prof.isCircle();
        if (rd && !(circ && Math.hypot(circ.c[0], circ.c[1]) < 1e-9)) throw RunErr('Runde Enden gehen nur bei einem vollen Kreisquerschnitt um den Ursprung, z. B. circle(5)', node);
        return primSolid('sweep', { profile: prof, path: pth, round: rd, $env: a.$env, $nodes: a.$nodes }, node, () => {
          // start frame: tangent of the first segment, profile y towards world Z (world Y if the path starts vertical)
          const P = pth.pts, s0 = pth.segs[0];
          let t0 = norm(sub(P[1], P[0]));
          if (s0 && s0.t === 'helix') { // exact start tangent of the helix
            const y = cross(s0.ax, s0.x), th = 2 * Math.PI * s0.u0 * s0.hand;
            const radial = add(mulS(s0.x, -Math.sin(th)), mulS(y, Math.cos(th)));
            t0 = norm(add(mulS(radial, 2 * Math.PI * s0.r * s0.hand), mulS(s0.ax, s0.pitch)));
          }
          const up = Math.abs(t0[2]) < 0.999 ? [0, 0, 1] : [0, 1, 0];
          const b = norm(sub(up, mulS(t0, dot(up, t0)))), nn = cross(b, t0);
          const frame = [P[0], nn, b, t0];
          let s = G.sweepContour(prof.exact[0], pth, frame);
          for (const hole of prof.exact.slice(1)) { const h = G.sweepContour(hole, pth, frame), r2 = G.bool('diff', s, h); del(s, h); s = r2; }
          for (const [on, p] of [[caps.start, pth.start()], [caps.end, pth.end()]]) {
            if (!on) continue;
            const sp = G.sphere(circ.r), spm = G.transform(sp, M4.translate(p[0], p[1], p[2])), u = G.bool('union', s, spm);
            del(sp, spm, s); s = u;
          }
          return s;
        }, { profile: prof, feature: { type: 'path', pts: pth.axis || pth.pts, closed: !pth.axis && pth.closed, bends: pth.bends } });
      }, 'Austragung');
      def('revolve', ['...'], (a, node) => {
        let pts = pointsArg(a, node, ['fn']);
        if (pts instanceof Profile) {
          const prof = toProfile(pts, node);
          if (prof.contours.some(c => c.some(p => p[0] < -1e-6))) throw RunErr('Der Querschnitt liegt links der Drehachse (x < 0)', node);
          const Z = prof.contours[0].map(p => p[1]);
          return primSolid('revolve', { points: prof, $env: a.$env, $nodes: a.$nodes }, node, () => {
            let s = G.revolveSegs(prof.exact[0]);
            for (const hole of prof.exact.slice(1)) { const h = G.revolveSegs(hole), q = G.bool('diff', s, h); del(s, h); s = q; }
            return s;
          }, { feature: { type: 'axis', z0: Math.min(...Z), z1: Math.max(...Z) } });
        }
        if (!Array.isArray(pts) || pts.length < 3) throw RunErr('Mindestens 3 Punkte (r, z)', node);
        pts = pts.map(p => [Math.max(0, num(p[0], node)), num(p[1], node)]);
        let z0 = Infinity, z1 = -Infinity; for (const p of pts) { z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); }
        return primSolid('revolve', { points: JSON.stringify(pts), fn: a.fn, $env: a.$env, $nodes: a.$nodes }, node, () => G.revolvePts(pts), { feature: { type: 'axis', z0, z1 } });
      }, 'Drehkörper');

      // ── standard features (tools are cylinders/cones that reach 1 mm above the opening)
      def('hole', ['size', 'depth', 'fit', 'tip', 'chamfer'], (a, node) => {
        let d, label, thr = null;
        if (a.size instanceof Thread || typeof a.size === 'string') {
          thr = threadOf(a.size, node);
          const cls = a.fit == null ? 1 : FIT_CLASS[String(a.fit)];
          if (cls == null) throw RunErr('fit: "fein", "mittel" oder "grob" (ISO 273)', node);
          d = thr.clr[cls];
          label = `${thr.name} ${['fein', 'mittel', 'grob'][cls]}`;
        } else d = num(a.size, node);
        if (!(d > 0)) throw RunErr('Durchmesser muss größer als 0 sein', node);
        const through = a.depth == null;
        const depth = through ? T : num(a.depth, node);
        const tip = !through && a.tip !== false && a.tip !== 0;
        const ch = a.chamfer ? num(a.chamfer, node) : 0;
        return primSolid('hole', a, node, () => drillShape(d, depth, tip, ch), {
          feature: { type: 'cyl', hole: true, d, z0: -depth, z1: 0, through, tip, tol: a.size instanceof Tol ? a.size : null, std: label ? 'ISO 273' : null, stdLabel: label, chamfer: ch || null },
        });
      }, 'Bohrung');
      def('thread', ['size', 'depth', 'drill', 'chamfer'], (a, node) => {
        const t = threadOf(a.size, node);
        const through = a.depth == null;
        const depth = through ? T : num(a.depth, node);
        const drill = through ? T : (a.drill != null ? num(a.drill, node) : depth + 3 * t.P);
        const ch = a.chamfer == null ? 0 : a.chamfer === true ? (t.d - t.tap) / 2 + 0.1 : num(a.chamfer, node);
        return primSolid('thread', a, node, () => drillShape(t.tap, drill, !through, ch), {
          feature: { type: 'cyl', hole: true, d: t.tap, z0: -drill, z1: 0, through, tip: !through, thread: { name: t.name, d: t.d, P: t.P, depth: through ? null : depth }, chamfer: ch || null },
        });
      }, 'Gewindebohrung');
      def('cbore', ['size', 'depth'], (a, node) => {
        const t = threadOf(a.size, node);
        const through = a.depth == null;
        const depth = through ? T : num(a.depth, node);
        const d = t.clr[1];
        return primSolid('cbore', a, node, () => {
          const dr = drillShape(d, depth, !through, 0), cb = G.cyl(t.cb.d / 2, t.cb.t + 1, -t.cb.t);
          try { return G.bool('union', dr, cb); } finally { del(dr, cb); }
        }, { feature: { type: 'cyl', hole: true, d, z0: -depth, z1: 0, through, tip: !through, cbore: { d: t.cb.d, t: t.cb.t, std: 'DIN 974-1', for: `ISO 4762 ${t.name}` } } });
      }, 'Senkbohrung');
      const hexPrism = (s, h, z0) => { const r = s / Math.sqrt(3), pts = []; for (let i = 0; i < 6; i++) pts.push([r * Math.cos(i * Math.PI / 3), r * Math.sin(i * Math.PI / 3)]); const p = G.prism(new Profile([polySegs(pts)]), h); if (!z0) return p; const q = G.transform(p, M4.translate(0, 0, z0)); del(p); return q; };
      def('screw', ['size', 'l'], (a, node) => {
        const t = threadOf(a.size, node), l = num(a.l, node), h = t.shcs;
        if (!(l > 0)) throw RunErr('Länge muss größer als 0 sein', node);
        return primSolid('screw', a, node, () => {
          const head = G.cyl(h.dk / 2, h.k, 0), hex = hexPrism(h.s, h.t + 1, h.k - h.t), shank = G.cyl(t.d / 2, l + 0.001, -l);
          const hd = G.bool('diff', head, hex), r = G.bool('union', hd, shank);
          del(head, hex, shank, hd); return r;
        }, { norm: { std: 'ISO 4762', designation: `Zylinderschraube ISO 4762 – ${t.name} × ${K.formatNum(l)} – 8.8`, verify: true }, feature: { type: 'axis', z0: -l, z1: h.k } });
      }, 'Zylinderschraube');
      def('nut', ['size'], (a, node) => {
        const t = threadOf(a.size, node);
        return primSolid('nut', a, node, () => { const p = hexPrism(t.nut.s, t.nut.m, 0), c = G.cyl(t.d / 2, t.nut.m + 2, -1); try { return G.bool('diff', p, c); } finally { del(p, c); } },
          { norm: { std: 'ISO 4032', designation: `Sechskantmutter ISO 4032 – ${t.name} – 8`, verify: true }, feature: { type: 'axis', z0: 0, z1: t.nut.m } });
      }, 'Sechskantmutter');
      def('washer', ['size'], (a, node) => {
        const t = threadOf(a.size, node), w = t.washer;
        return primSolid('washer', a, node, () => { const o = G.cyl(w.d2 / 2, w.h, 0), i = G.cyl(w.d1 / 2, w.h + 2, -1); try { return G.bool('diff', o, i); } finally { del(o, i); } },
          { norm: { std: 'ISO 7089', designation: `Scheibe ISO 7089 – ${K.formatNum(t.d)} – 200 HV`, verify: true }, feature: { type: 'axis', z0: 0, z1: w.h } });
      }, 'Scheibe');

      // ── combinators
      def('union', ['...'], (a, node) => unionAll(a.$list, node), 'Vereinigung');
      def('diff', ['...'], (a, node) => { const [first, ...rest] = a.$list.flat(Infinity); if (!(first instanceof Solid)) throw RunErr('diff(körper, …)', node); return rest.length ? boolean('diff', first, unionAll(rest, node), node) : first; }, 'Differenz');
      def('intersect', ['...'], (a, node) => { const l = a.$list.flat(Infinity); let r = l[0]; for (let i = 1; i < l.length; i++) r = boolean('intersect', r, l[i], node); return r; }, 'Schnitt');
      const oneSolid = (v, node) => { if (v instanceof Solid) return v; if (Array.isArray(v) && v.length && isSolids(v)) return unionAll(v, node); throw RunErr(`Körper erwartet, gefunden: ${typeName(v)}`, node); };
      def('linear', ['solid', 'n', 'step'], (a, node) => {
        a.solid = oneSolid(a.solid, node);
        const n = Math.round(num(a.n, node)), st = a.step; const v = [num(st[0] || 0, node), num(st[1] || 0, node), num(st[2] || 0, node)];
        const l = []; for (let i = 0; i < n; i++) l.push(transformSolid(a.solid, M4.translate(v[0] * i, v[1] * i, v[2] * i), null));
        return unionAll(l, node);
      }, 'Lineares Muster');
      def('polar', ['solid', 'n', 'angle'], (a, node) => {
        a.solid = oneSolid(a.solid, node);
        const n = Math.round(num(a.n, node)), ang = a.angle == null ? 360 : num(a.angle, node);
        const stepA = Math.abs(ang - 360) < 1e-9 ? 360 / n : ang / Math.max(1, n - 1);
        const l = []; for (let i = 0; i < n; i++) l.push(transformSolid(a.solid, M4.rotZ(stepA * i), null));
        return unionAll(l, node);
      }, 'Kreismuster');

      // ── numbers
      const m1 = (name, f, doc) => def(name, ['x'], (a, node) => f(num(a.x, node)), doc);
      const D = Math.PI / 180;
      m1('sin', x => Math.sin(x * D)); m1('cos', x => Math.cos(x * D)); m1('tan', x => Math.tan(x * D));
      m1('asin', x => Math.asin(x) / D); m1('acos', x => Math.acos(x) / D); m1('atan', x => Math.atan(x) / D);
      m1('sqrt', Math.sqrt); m1('abs', Math.abs); m1('floor', Math.floor); m1('ceil', Math.ceil);
      def('round', ['x', 'digits'], (a, node) => { const k = 10 ** (a.digits ? num(a.digits, node) : 0); return Math.round(num(a.x, node) * k) / k; });
      def('min', ['...'], (a, node) => Math.min(...a.$list.flat().map(x => num(x, node))));
      def('max', ['...'], (a, node) => Math.max(...a.$list.flat().map(x => num(x, node))));
      def('atan2', ['y', 'x'], (a, node) => Math.atan2(num(a.y, node), num(a.x, node)) / D);
      // ── measuring, sections
      const bodyArg = (v, node) => {
        if (typeof v === 'string') v = partNamed(v, node);
        if (Array.isArray(v) && v.length && isSolids(v)) v = unionAll(v, node);
        if (!(v instanceof Solid)) throw RunErr(`Körper oder Teilname erwartet, gefunden: ${typeName(v)}`, node);
        if (!v.shape) throw RunErr('Der Körper ist leer', node);
        return v;
      };
      const measured = new Map(); // within one run
      const measure = (kind, a, b, f, node) => {
        const k = kind + a.key + b.key;
        if (!measured.has(k)) { try { measured.set(k, Math.round(f() * 1e6) / 1e6); } catch (e) { throw RunErr(occMsg(e), node); } }
        return measured.get(k);
      };
      def('distance', ['a', 'b'], (a, node) => {
        if (isPoint(a.a) && isPoint(a.b)) return len(sub(vec3({ x: a.a }, node), vec3({ x: a.b }, node)));
        if (isPoint(a.a)) [a.a, a.b] = [a.b, a.a];
        const s = bodyArg(a.a, node);
        if (isPoint(a.b)) return G.pointDist(s.shape, vec3({ x: a.b }, node));
        const t = bodyArg(a.b, node);
        return measure('distance', s, t, () => G.distance(s.shape, t.shape), node);
      }, 'Kleinster Abstand');
      def('overlap', ['a', 'b'], (a, node) => {
        const s = bodyArg(a.a, node), t = bodyArg(a.b, node);
        if (!boxesMeet(s, t)) return 0;
        return measure('overlap', s, t, () => { const c = G.bool('intersect', s.shape, t.shape), v = G.volume(c); del(c); return v; }, node);
      }, 'Gemeinsames Volumen');
      def('clash', ['...'], (a, node) => {
        const list = a.$list.length ? a.$list.flat(Infinity).map(v => ({ name: typeof v === 'string' ? v : 'Körper', solid: bodyArg(v, node) })) : res.parts;
        res.clashes = clashes(list);
        return Math.round(res.clashes.reduce((q, c) => q + c.volume, 0) * 1e3) / 1e3;
      }, 'Gemeinsames Volumen aller Teile');
      def('frame', ['p', 'rot'], (a, node) => {
        const p = a.p == null ? [0, 0, 0] : isPoint(a.p) ? vec3({ x: a.p }, node) : (() => { throw RunErr('frame braucht einen Punkt (x, y, z)', node); })();
        const w = a.rot == null ? [0, 0, 0] : isNumLike(a.rot) ? [0, 0, +a.rot] : vec3({ x: a.rot }, node);
        return new Face(M4.mul(M4.translate(p[0], p[1], p[2]), M4.mul(M4.rotZ(w[2]), M4.mul(M4.rotY(w[1]), M4.rotX(w[0])))), true);
      }, 'Anschlussstelle');
      def('volume', ['body'], (a, node) => volumeOf(bodyArg(a.body, node)), 'Volumen in mm³');
      def('plane', ['face', 'offset', 'x', 'y', 'z', 'flip'], (a, node) => {
        const axes = ['x', 'y', 'z'].filter(k => a[k] != null), off = a.offset == null ? 0 : num(a.offset, node);
        if ((a.face != null ? 1 : 0) + axes.length !== 1) throw RunErr('plane braucht genau eine Angabe: x=, y=, z= oder eine Fläche, z. B. plane(y=25)', node);
        let p, n;
        if (a.face != null) {
          if (!(a.face instanceof Face)) throw RunErr(`plane braucht eine Fläche, z. B. k.face(">Z"), gefunden: ${typeName(a.face)}`, node);
          n = a.face.normal; p = add(a.face.center, mulS(n, off));
        } else {
          // looking directions of the standard views: from the front (y), from the left (x), from above (z)
          const i = 'xyz'.indexOf(axes[0]);
          n = [0, 0, 0]; n[i] = i === 2 ? 1 : -1;
          p = [0, 0, 0]; p[i] = num(a[axes[0]], node) + off;
        }
        return new Plane(p, a.flip ? mulS(n, -1).map(v => v + 0) : n);
      }, 'Schnittebene');
      def('area', ['p', 'd', 'scale', 'view'], (a, node) => {
        if (!isPoint(a.p)) throw RunErr('area braucht einen Punkt (x, y, z)', node);
        const d = num(a.d, node), scale = a.scale == null ? 2 : num(a.scale, node);
        if (!(d > 0) || !(scale > 0)) throw RunErr('Durchmesser und Maßstab müssen größer als 0 sein', node);
        if (a.view != null && typeof a.view !== 'string') throw RunErr('view ist "front", "top", "left" oder der Name eines Schnitts', node);
        return new Area(vec3({ x: a.p }, node), d, scale, a.view || null);
      }, 'Bereich für eine Einzelheit');
      def('len', ['x'], (a, node) => Array.isArray(a.x) || typeof a.x === 'string' ? a.x.length : 0);
      def('range', ['n'], (a, node) => { const n = Math.round(num(a.n, node)); if (n > 10000) throw RunErr('Bereich zu groß', node); return Array.from({ length: n }, (_, i) => i); });
      def('tol', ['v', 'code'], (a, node) => {
        const v = num(a.v, node), code = String(a.code);
        const lim = K.iso286(v, code);
        if (!lim) throw RunErr(`Toleranzklasse „${code}“ für ${K.formatNum(v)} mm nicht in der Tabelle (ISO 286, bis 120 mm; H, G, F, JS / h, g, f, js, k, n, p; IT5–IT13)`, node);
        return new Tol(v, code, lim);
      }, 'Maß mit ISO-286-Toleranzklasse, z. B. tol(10, "H7")');
      def('thread_info', ['size'], (a, node) => threadOf(a.size, node));
      B.pi = Math.PI;
      return B;
    }

    // pairs of bodies that share volume; the material of a thread hole is filled by its screw, so it does not count
    function clashes(list) {
      const out = [];
      for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
        const a = list[i].solid, b = list[j].solid;
        if (!a.shape || !b.shape || !boxesMeet(a, b)) continue;
        const key = a.key + b.key;
        let v = overlaps.get(key);
        if (v == null) {
          let c = G.bool('intersect', a.shape, b.shape);
          v = G.volume(c);
          if (v > 1e-3) for (const l of a.leaves.concat(b.leaves)) {
            const t = l.sign < 0 && l.feature && l.feature.thread;
            if (!t) continue;
            const L = t.depth == null ? 2000 : t.depth, cyl = G.cyl(t.d / 2 + 0.01, L + 1, -L), w = G.transform(cyl, l.M), r = G.bool('diff', c, w);
            del(cyl, w, c); c = r;
          }
          v = G.volume(c); del(c);
          if (v < 1e-3) v = 0; // touching faces
          overlaps.set(key, v); if (overlaps.size > 3000) overlaps.delete(overlaps.keys().next().value);
        }
        if (v) out.push({ a: list[i].name, b: list[j].name, volume: v });
      }
      return out;
    }

    function drillShape(d, depth, tip, ch) {
      const r = d / 2;
      let s = G.cyl(r, depth + 1, -depth);
      const fuse = t => { const u = G.bool('union', s, t); del(s, t); s = u; };
      if (tip) { const th = r / Math.tan(59 * Math.PI / 180); fuse(G.cone(0, r, th + 0.001, -depth - th)); }
      if (ch > 0) fuse(G.cone(r, r + ch + 1, ch + 1, -ch));
      return s;
    }

    // ── statements
    const env = { vars: new Map(), parent: null, iter: '' };
    const paramDefs = new Map();
    let partNo = 0;
    for (const st of ast.body) {
      if (opts.sketchOnly != null && res.sketches.some(x => x.s === opts.sketchOnly)) break; // fast answer while a sketch is dragged
      try {
        if (opts.sketchOnly != null && !['param', 'let', 'fn', 'use'].includes(st.k) && !(st.s <= opts.sketchOnly && st.e > opts.sketchOnly)) continue;
        if (st.k === 'param') {
          let v = evalNode(st.v, env);
          let range = null;
          if (st.range) {
            if (st.range.k === 'range') range = [num(evalNode(st.range.a, env), st.range.a), num(evalNode(st.range.b, env), st.range.b)];
          }
          if (opts.params && st.name in opts.params) v = opts.params[st.name];
          env.vars.set(st.name, v);
          const label = lineComment(src, st.e);
          const p = { name: st.name, value: v, node: st.v, range, label, s: st.s, e: st.e, isThread: v instanceof Thread, isNum: typeof v === 'number' || v instanceof Tol };
          res.params.push(p);
          paramDefs.set(st.name, p);
        } else if (st.k === 'let') {
          env.vars.set(st.name, evalNode(st.v, env));
        } else if (st.k === 'meta') {
          const v = evalNode(st.v, env);
          res.meta[st.name] = typeof v === 'number' ? K.formatNum(v) : String(v);
          res.metaNodes[st.name] = st;
        } else if (st.k === 'fn') {
          env.vars.set(st.name, makeFn(st, env));
        } else if (st.k === 'use') {
          env.vars.set(st.name, loadDoc(st.doc, st.docNode));
          res.uses.push(st.doc);
        } else if (st.k === 'section' || st.k === 'detail') {
          const v = evalNode(st.v, env), list = st.k === 'section' ? res.sections : res.details;
          if (st.k === 'section' && !(v instanceof Plane)) throw RunErr(`section braucht eine Ebene, z. B. plane(y=25), gefunden: ${typeName(v)}`, st.v);
          if (st.k === 'detail' && !(v instanceof Area)) throw RunErr(`detail braucht einen Bereich, z. B. area((10, 0, 5), d=12, scale=5), gefunden: ${typeName(v)}`, st.v);
          if (res.sections.concat(res.details).some(x => x.name === st.name)) throw RunErr(`„${st.name}“ gibt es schon als Schnitt oder Einzelheit`, st.nameNode);
          list.push({ name: st.name, value: v, stmt: st });
        } else if (st.k === 'check') {
          const v = evalNode(st.v, env);
          if (typeof v !== 'boolean') throw RunErr(`check braucht eine Bedingung, z. B. distance(a, b) >= 2, gefunden: ${typeName(v)}`, st.v);
          // show the measured side of a comparison
          const cmp = st.v.k === 'bin' && ['<', '>', '<=', '>=', '==', '!='].includes(st.v.op), got = cmp ? show(evalNode(st.v.a, env)) : null;
          res.checks.push({ name: st.name, ok: v, stmt: st });
          if (v) res.notes.push({ s: st.s, e: st.e, text: `✓ „${st.name}“ erfüllt` + (got ? ` (${got})` : '') });
          else {
            const pairs = /\bclash\s*\(/.test(src.slice(st.v.s, st.v.e)) && res.clashes ? res.clashes.map(c => `${c.a} – ${c.b}`) : [];
            res.warnings.push({ s: st.s, e: st.e, msg: `Prüfung „${st.name}“ nicht erfüllt` + (got ? `: ${got} statt ${st.v.op} ${show(evalNode(st.v.b, env))}` : '') + (pairs.length ? ` (${pairs.slice(0, 4).join(', ')}${pairs.length > 4 ? ', …' : ''})` : '') });
          }
        } else if (st.k === 'part' || st.k === 'expr') {
          let v = evalNode(st.v, env), count = 1, sid = null;
          if (Array.isArray(v) && v.length && v.flat(Infinity).every(x => x instanceof Solid)) {
            // several equal bodies count as that many pieces in the parts list
            const all = v.flat(Infinity);
            if (all.every(x => x.sid && all[0].sid && x.sid.id === all[0].sid.id)) { count = all.length; sid = all[0].sid; }
            v = unionAll(v, st);
          }
          if (!(v instanceof Solid)) {
            if (st.k === 'part') throw RunErr(`Teil braucht einen Körper, gefunden: ${typeName(v)}`, st.v);
            res.notes.push({ s: st.s, e: st.e, text: '= ' + show(v) });
            continue;
          }
          partNo++;
          res.parts.push({ name: st.k === 'part' ? st.name : (v.attrs.name || `Teil ${partNo}`), stmt: st, solid: v, attrs: v.attrs, count, sid: (sid || v.sid || { id: v.key }).id });
        }
      } catch (e) {
        if (['let', 'param', 'use', 'part'].includes(st.k)) failed.add((st.k === 'part' ? 'part ' : '') + st.name);
        if (e.quiet) continue; // already reported
        if (!e.p3s) { e.s = st.s; e.e = st.e; }
        res.errors.push({ msg: e.message, s: e.s, e: e.e, fix: e.fix || null });
      }
    }
    res.paramDefs = paramDefs;
    res.env = env;
    if (opts.module) { if (opts.probe) res.clashes = clashes(res.parts); return res; } // used document or probe: no meshes
    // finalize parts: meshes, leaves. Cached leaves may hold nodes of an older AST with identical
    // spans; remap them so parent links are current.
    const callMap = new Map();
    (function walk(n) {
      if (!n || typeof n !== 'object') return;
      if (Array.isArray(n)) { n.forEach(walk); return; }
      if (n.k === 'call') callMap.set(n.s + ':' + n.e, n);
      for (const key of ['body', 'v', 'range', 'a', 'b', 'c', 'fn', 'obj', 'i', 'items', 'it']) if (n[key] && typeof n[key] === 'object') walk(n[key]);
      if (n.args) n.args.forEach(x => walk(x.v));
      if (n.params) n.params.forEach(x => x.def && walk(x.def));
    })(ast);
    const remap = n => callMap.get(n.s + ':' + n.e) || n;
    const leafIndex = new Map();
    res.parts.forEach((part, pi) => {
      const s = part.solid;
      const mat = part.attrs.material ? MATERIALS[part.attrs.material] : null;
      part.color = part.attrs.color || (mat ? mat.color : '#9aa7b8');
      part.material = part.attrs.material || null;
      part.density = mat ? mat.rho : null;
      part.leaves = [];
      part.frames = s.names ? [...s.names.vars].filter(([, v]) => v instanceof Face).map(([name]) => ({ name, frame: namedValue(s, name).frame })) : [];
      for (const l of s.leaves) {
        let id = leafIndex.get(l);
        if (id == null) {
          id = res.leaves.length; leafIndex.set(l, id);
          l.node = remap(l.node);
          l.chain = l.chain.map(c => Object.assign({}, c, { node: remap(c.node) }));
          res.leaves.push(Object.assign(l, { id, part: pi }));
        }
        part.leaves.push(l);
      }
      if (!s.shape) { res.errors.push({ msg: `Teil „${part.name}“ ist leer`, s: part.stmt.s, e: part.stmt.e }); part.empty = true; return; }
      let mc = meshCache.get(s.key);
      if (!mc) {
        try {
          let u = G.unify(s.shape), geo = G.props(u || s.shape);
          // merging faces can break curved geometry (e.g. a cut thread): then keep the shape as it was
          if (u && !geo.valid && G.valid(s.shape)) { trash.push({ shape: u }); u = null; geo = G.props(s.shape); }
          const shape = u || s.shape;
          const localIdx = new Map(s.leaves.map((l, i) => [l, i]));
          const mesh = partMesh(shape, s.leaves, localIdx);
          const props = Object.assign(geo, { bbox: mesh.bbox, tris: mesh.tri.length / 3 });
          mc = { shape, mesh, props, bad: props.valid ? null : findInvalid(s) };
          meshCache.set(s.key, mc);
          if (meshCache.size > 40) { const k0 = meshCache.keys().next().value; const old = meshCache.get(k0); meshCache.delete(k0); trash.push({ shape: old.shape }); }
        } catch (e) { res.errors.push({ msg: 'Auswertung des Teils fehlgeschlagen: ' + occMsg(e), s: part.stmt.s, e: part.stmt.e }); part.empty = true; return; }
      }
      part.shape = mc.shape;
      part.mesh = Object.assign({}, mc.mesh, { triLeaf: Int32Array.from(mc.mesh.triLeaf, i => i >= 0 ? leafIndex.get(s.leaves[i]) : -1) });
      part.props = Object.assign({}, mc.props);
      part.props.watertight = part.props.valid;
      if (!part.props.valid) {
        const at = mc.bad || part.stmt;
        res.warnings.push({ msg: `„${part.name}“: Geometrie ist nicht gültig` + (mc.bad ? ', sie entsteht in dieser Operation' : '') + ' (OpenCascade-Prüfung) – Export prüfen', s: at.s, e: at.e });
      }
      part.props.mass = part.density ? part.props.volume / 1000 * part.density : null;
    });
    res.parts = res.parts.filter(p => !p.empty);
    const live = new Set(); for (const p of res.parts) { live.add(p.shape); live.add(p.solid.shape); }
    for (const v of meshCache.values()) live.add(v.shape);
    sweepTrash(new Set([...live, ...lastLive])); lastLive = live;
    res.time = Date.now() - t0;
    return res;
  }
  // part for later questions (section, export): { solid: { key }, shape, props }
  const partByKey = key => { const c = meshCache.get(key); return c ? { solid: { key }, shape: c.shape, props: c.props } : null; };
  return { run, partByKey, cache, clearCache: () => { for (const v of cache.values()) trash.push(v); cache.clear(); for (const v of meshCache.values()) trash.push({ shape: v.shape }); meshCache.clear(); } };
}

function closestName(name, cands) {
  const lev = (a, b) => { const d = Array.from({ length: a.length + 1 }, (_, i) => [i]); for (let j = 1; j <= b.length; j++) d[0][j] = j; for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1].toLowerCase() === b[j - 1].toLowerCase() ? 0 : 1)); return d[a.length][b.length]; };
  let best = null, bd = Infinity;
  for (const c of cands) { const d = lev(name, c); if (d < bd) { bd = d; best = c; } }
  return bd <= Math.max(1, Math.floor(name.length / 3)) ? best : null;
}
function show(v) {
  if (v instanceof SkPoint || v instanceof SkEdge) return typeName(v);
  if (v instanceof Profile && v.open) return `Skizze (${v.open})`;
  if (v instanceof Profile) return `Querschnitt (${v.contours.length > 1 ? v.contours.length - 1 + ' Aussparung(en), ' : ''}Fläche ${K.formatNum(v.area(), 2)} mm²)`;
  if (v instanceof Path3) return `Pfad (${v.pts.length} Punkte, Länge ${K.formatNum(v.length(), 2)} mm${v.closed ? ', geschlossen' : ''})`;
  if (v instanceof Module) return `Dokument „${v.name}“`;
  if (v instanceof Face) return `${v.free ? 'Anschlussstelle' : 'Fläche'} (Mitte ${show(v.center)}, Normale ${show(v.normal)})`;
  if (v instanceof Plane) return `Ebene (Punkt ${show(v.p)}, Blick gegen ${show(v.n)})`;
  if (v instanceof Area) return `Bereich (Mitte ${show(v.p)}, Ø ${show(v.d)}, ${show(v.scale)}:1)`;
  if (v instanceof Solid) return 'Körper';
  if (v instanceof Tol) return v.toString();
  if (typeof v === 'number') return K.formatNum(v, 4);
  if (Array.isArray(v)) return v.length && v.length <= 4 && v.every(x => typeof x === 'number' || x instanceof Tol) ? '(' + v.map(show).join(', ') + ')' : '[' + v.map(show).join(', ') + ']';
  if (v instanceof Thread) return `${v.name} (P ${v.P}, Kernloch ${v.tap})`;
  if (typeof v === 'string') return JSON.stringify(v);
  return String(v);
}
function lineComment(src, pos) {
  let i = pos;
  while (i < src.length && src[i] !== '\n') {
    if (src[i] === '#') return src.slice(i + 1, src.indexOf('\n', i) < 0 ? src.length : src.indexOf('\n', i)).trim();
    if (src[i] === '/' && src[i + 1] === '/') return src.slice(i + 2, src.indexOf('\n', i) < 0 ? src.length : src.indexOf('\n', i)).trim();
    i++;
  }
  return '';
}

// ───────────────────────────── display mesh, face attribution, edges, HLR ─────────────────────────────
const localCache = new WeakMap(); // local shape → { sigs, bbox }
function localInfo(shape) {
  let c = localCache.get(shape);
  if (!c) {
    const sigs = [];
    G.explore(shape, 'face', f => { sigs.push(G.faceSig(f)); del(f); });
    c = { sigs, bbox: G.bbox(shape) };
    localCache.set(shape, c);
  }
  return c;
}
function xfBox(bb, m) {
  if (!bb) return null;
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < 8; i++) { const p = M4.apply(m, [i & 1 ? bb.max[0] : bb.min[0], i & 2 ? bb.max[1] : bb.min[1], i & 4 ? bb.max[2] : bb.min[2]]); for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], p[k]); mx[k] = Math.max(mx[k], p[k]); } }
  return { min: mn, max: mx };
}
function partMesh(shape, leaves, leafIndex) {
  const bb = G.bbox(shape);
  const size = bb ? Math.max(1, len(sub(bb.max, bb.min))) : 1;
  const defl = Math.min(0.5, Math.max(0.004, size * 0.0012));
  const m = G.mesh(shape, defl);
  const tol = Math.max(1e-5, size * 1e-7) * 50;
  // world-space signatures of every element's faces
  const L = leaves.map(l => {
    let sigs, wbb;
    if (l.local) { const li = localInfo(l.local); sigs = li.sigs.map(s => sigXf(s, l.M)); wbb = xfBox(li.bbox, l.M); }
    else { sigs = (l.localSigs || []).map(s => sigXf(s, l.M)); wbb = null; }
    return { l, id: leafIndex.get(l), sigs, wbb };
  });
  const inBox = (q, b) => !b || (q[0] >= b.min[0] - tol * 10 && q[0] <= b.max[0] + tol * 10 && q[1] >= b.min[1] - tol * 10 && q[1] <= b.max[1] + tol * 10 && q[2] >= b.min[2] - tol * 10 && q[2] <= b.max[2] + tol * 10);
  // edges not drawn as lines: seams of closed faces, and smooth joints between free-form faces of the
  // same kind (e.g. the per-turn faces of a swept spring). Tangent edges between different surfaces
  // (fillet boundaries) stay visible, as in common CAD practice.
  const faceSigs = new Map(), seam = new Set(), keep = [], edgeFaces = new Map();
  try { oc.BRepLib.EncodeRegularity(shape, 1e-6); } catch (e) { /* no smooth-edge detection */ }
  G.explore(shape, 'face', (f, h) => {
    const sig = G.faceSig(f);
    faceSigs.set(h, sig); keep.push(f);
    G.explore(f, 'edge', e => {
      const eh = hashOf(e);
      try { if (oc.BRep_Tool.IsClosed(e, f)) seam.add(eh); } catch (er) { /* ignore */ }
      let r = edgeFaces.get(eh);
      if (!r) { edgeFaces.set(eh, r = { e, f: [], t: [] }); keep.push(e); } else del(e);
      if (!r.f.some(g => g.IsSame(f))) { r.f.push(f); r.t.push(sig.t); }
    });
  });
  for (const [eh, r] of edgeFaces) {
    if (r.f.length !== 2 || r.t[0] !== 'other' || r.t[1] !== 'other') continue;
    try { if (oc.BRep_Tool.Continuity(r.e, r.f[0], r.f[1]) !== oc.GeomAbs_Shape.GeomAbs_C0) seam.add(eh); } catch (er) { /* ignore */ }
  }
  del(...keep);
  const nTri = m.tri.length / 3, triLeaf = new Int32Array(nTri).fill(-1);
  const P = i => [m.pos[i * 3], m.pos[i * 3 + 1], m.pos[i * 3 + 2]];
  for (let g = 0; g < m.groups.length; g += 3) {
    const start = m.groups[g], count = m.groups[g + 1], h = m.groups[g + 2];
    if (!count) continue;
    const sig = faceSigs.get(h);
    const q = mulS(add(add(P(m.tri[start]), P(m.tri[start + 1])), P(m.tri[start + 2])), 1 / 3);
    let pick = -1;
    const cands = L.filter(x => x.sigs.some(s => sigMatch(sig, s, tol)));
    const inside = cands.filter(x => inBox(q, x.wbb));
    if (inside.length) pick = inside[0].id; else if (cands.length) pick = cands[0].id;
    if (pick < 0) { // free-form faces (sweeps) or no analytic match: smallest element box around the face, bodies first
      let best = Infinity;
      for (const x of L) {
        if (!x.wbb || !inBox(q, x.wbb)) continue;
        const v = (x.wbb.max[0] - x.wbb.min[0] + 1e-9) * (x.wbb.max[1] - x.wbb.min[1] + 1e-9) * (x.wbb.max[2] - x.wbb.min[2] + 1e-9) * (x.l.sign > 0 ? 1 : 1e6) * (sig && sig.t === 'other' && !x.sigs.some(s => s.t === 'other') ? 1e3 : 1);
        if (v < best) { best = v; pick = x.id; }
      }
    }
    for (let t = start / 3; t < (start + count) / 3; t++) triLeaf[t] = pick;
  }
  // welded indexed mesh (exports, picking)
  const Q = 1e5, vmap = new Map(), verts = [], remap = new Uint32Array(m.pos.length / 3);
  for (let i = 0; i < m.pos.length / 3; i++) {
    const p = P(i), k = Math.round(p[0] * Q) + ',' + Math.round(p[1] * Q) + ',' + Math.round(p[2] * Q);
    let j = vmap.get(k); if (j == null) { j = verts.length; vmap.set(k, j); verts.push(p); }
    remap[i] = j;
  }
  const tri = new Uint32Array(m.tri.length), triN = [];
  for (let t = 0; t < nTri; t++) {
    for (let k = 0; k < 3; k++) tri[t * 3 + k] = remap[m.tri[t * 3 + k]];
    const a = P(m.tri[t * 3]), b = P(m.tri[t * 3 + 1]), c = P(m.tri[t * 3 + 2]);
    triN.push(norm(cross(sub(b, a), sub(c, a))));
  }
  // expanded arrays for the GPU
  const pos = new Float32Array(nTri * 9), nrm = new Float32Array(nTri * 9);
  for (let t = 0; t < nTri; t++) for (let k = 0; k < 3; k++) { const i = m.tri[t * 3 + k]; for (let c = 0; c < 3; c++) { pos[(t * 3 + k) * 3 + c] = m.pos[i * 3 + c]; nrm[(t * 3 + k) * 3 + c] = m.nrm[i * 3 + c]; } }
  // edges (without seams) as polylines and line segments
  const em = G.edgeMesh(shape, defl), edges = [], seg = [];
  for (let g = 0; g < em.groups.length; g += 3) {
    const start = em.groups[g], count = em.groups[g + 1], h = em.groups[g + 2];
    if (seam.has(h) || count < 2) continue;
    const pts = [];
    for (let i = start; i < start + count; i++) pts.push([em.lines[i * 3], em.lines[i * 3 + 1], em.lines[i * 3 + 2]]);
    for (let i = 0; i < pts.length - 1; i++) seg.push(...pts[i], ...pts[i + 1]);
    let Lsum = 0; for (let i = 1; i < pts.length; i++) Lsum += len(sub(pts[i], pts[i - 1]));
    let acc = 0, mid = pts[0];
    for (let i = 1; i < pts.length; i++) { const d = len(sub(pts[i], pts[i - 1])); if (acc + d >= Lsum / 2) { mid = lerp(pts[i - 1], pts[i], d ? (Lsum / 2 - acc) / d : 0); break; } acc += d; }
    edges.push({ hash: h, pts, mid, length: Lsum });
  }
  return { verts, tri, triLeaf, triN, pos, nrm, lines: new Float32Array(seg), edges, bbox: bb, watertight: true, openEdges: 0 };
}
// Part cut by a plane: { key, shape, caps } or null if the plane misses the part. caps are the cut faces:
// { segs: boundary as 3D segments, pos: triangle corners }. Results are kept for a few parts and planes.
const sectionCache = new Map();
K.sectionPart = function (part, plane) {
  const { p, n } = plane, key = (part.solid ? part.solid.key : part.name) + '|' + p.concat(n).map(v => v.toFixed(6)).join(',');
  if (sectionCache.has(key)) { const hit = sectionCache.get(key); sectionCache.delete(key); sectionCache.set(key, hit); return hit; }
  const bb = part.props.bbox, size = len(sub(bb.max, bb.min)) || 1, mid = mulS(add(bb.min, bb.max), 0.5);
  const h = dot(sub(mid, p), n), R = size + Math.abs(h) + 1;
  const box = G.box(2 * R, 2 * R, 2 * R, true), half = G.transform(box, M4.mul(planeFrame(sub(mid, mulS(n, h)), n), M4.translate(0, 0, -R)));
  let shape = null;
  const caps = [];
  try {
    shape = G.bool('intersect', part.shape, half);
    G.explore(shape, 'face', f => {
      const q = G.facePlane(f);
      if (q && dot(q.n, n) > 1 - 1e-9 && Math.abs(dot(sub(q.p, p), n)) < Math.max(1e-6, size * 1e-7)) {
        const defl = Math.min(0.1, size * 5e-4), e = G.edgeMesh(f, defl), m = G.mesh(f, defl), segs = [];
        const P = i => [e.lines[i * 3], e.lines[i * 3 + 1], e.lines[i * 3 + 2]];
        for (let g = 0; g < e.groups.length; g += 3) for (let i = e.groups[g]; i < e.groups[g] + e.groups[g + 1] - 1; i++) segs.push([P(i), P(i + 1)]);
        const pos = new Float32Array(m.tri.length * 3);
        for (let i = 0; i < m.tri.length; i++) for (let c = 0; c < 3; c++) pos[i * 3 + c] = m.pos[m.tri[i] * 3 + c];
        caps.push({ segs, pos });
      }
      del(f);
    });
  } finally { del(box, half); }
  const r = caps.length ? { key, shape, caps, plane } : null;
  if (!r) del(shape);
  sectionCache.set(key, r);
  if (sectionCache.size > 40) { const k0 = sectionCache.keys().next().value, old = sectionCache.get(k0); sectionCache.delete(k0); if (old) del(old.shape); }
  return r;
};
// hidden-line projection (exact): visible and hidden edges as 2D polylines in the view basis (r, u)
// shape: one body, or a list of bodies that hide each other
K.hlr = function (shape, d, up, hidden) {
  const z = zone();
  try {
    const r = norm(cross(d, up));
    const algo = z(new oc.HLRBRep_Algo());
    for (const s of [shape].flat()) {
      try { oc.BRepLib.EncodeRegularity(s, 1e-6); } catch (e) { /* tangent edges then count as sharp */ }
      algo.Add(s, 0);
    }
    const proj = z(new oc.HLRAlgo_Projector(G.ax2(z, [0, 0, 0], mulS(d, -1), r)));
    algo.Projector(proj); algo.Update(); algo.Hide();
    const ex = z(new oc.HLRBRep_HLRToShape(algo));
    // Projected edges keep their exact type where the drawing formats can carry it:
    // lines → segments, circles/arcs → {cx, cy, r, a0, a1} (degrees, counter-clockwise),
    // ellipses → {cx, cy, mx, my, ratio, u0, u1} (DXF convention), B-splines → {deg, knots, poles, weights},
    // anything else → one fine polyline per edge.
    const take = (sh, out, arcs, curves, ellipses, splines) => {
      if (!sh || sh.IsNull()) { del(sh); return; }
      G.explore(sh, 'edge', e => {
        const z2 = zone();
        try {
          const a = z2(new oc.BRepAdaptor_Curve(e)), f = a.FirstParameter(), l = a.LastParameter();
          const ty = a.GetType(), T = oc.GeomAbs_CurveType;
          const P = t => { const p = z2(a.Value(t)); return [p.X(), p.Y()]; };
          if (ty === T.GeomAbs_Circle) {
            const c = z2(a.Circle()), loc = z2(c.Location()), ax = z2(c.Axis()), dz = z2(ax.Direction()).Z();
            const cx = loc.X(), cy = loc.Y(), r = c.Radius();
            if (r > 1e-9) {
              const ang = q => Math.atan2(q[1] - cy, q[0] - cx) * 180 / Math.PI;
              if (Math.abs(l - f) >= 2 * Math.PI - 1e-7) { arcs.push({ cx, cy, r, a0: 0, a1: 360 }); return; }
              let a0 = ang(P(f)), a1 = ang(P(l));
              if (dz < 0) { const t = a0; a0 = a1; a1 = t; }
              while (a1 <= a0) a1 += 360;
              arcs.push({ cx, cy, r, a0, a1 });
              return;
            }
          }
          if (ty === T.GeomAbs_Line) { const p0 = P(f), p1 = P(l); out.push([p0[0], p0[1], p1[0], p1[1]]); return; }
          if (ty === T.GeomAbs_Ellipse) {
            // P(u) = C + a·cos u·X + b·sin u·Y with Y = axis × X; in the drawing plane (normal +Z)
            // DXF uses Y' = Z × X, so a mirrored ellipse (axis −Z) runs over −u.
            const el = z2(a.Ellipse()), loc = z2(el.Location()), xd = z2(z2(el.XAxis()).Direction()), dz = z2(z2(el.Axis()).Direction()).Z();
            const A = el.MajorRadius(), Bm = el.MinorRadius();
            if (A > 1e-9) {
              let u0 = dz < 0 ? -l : f, u1 = dz < 0 ? -f : l;
              const TAU = 2 * Math.PI;
              u0 = ((u0 % TAU) + TAU) % TAU; u1 = u0 + Math.abs(l - f);
              ellipses.push({ cx: loc.X(), cy: loc.Y(), mx: xd.X() * A, my: xd.Y() * A, ratio: Bm / A, u0, u1, full: Math.abs(l - f) >= TAU - 1e-7 });
              return;
            }
          }
          if (ty === T.GeomAbs_BSplineCurve) {
            const c = a.BSpline();
            const same = Math.abs(c.FirstParameter() - f) < 1e-9 && Math.abs(c.LastParameter() - l) < 1e-9;
            if (same && !c.IsPeriodic()) {
              const np = c.NbPoles(), poles = [];
              for (let i = 1; i <= np; i++) { const q = z2(c.Pole(i)); poles.push([q.X(), q.Y()]); }
              if (c.Degree() === 1) { curves.push(poles); return; } // a degree-1 B-spline is exactly its control polygon
              const knots = [];
              for (let i = 1; i <= c.NbKnots(); i++) { const k = c.Knot(i); for (let m = c.Multiplicity(i); m > 0; m--) knots.push(k); }
              let weights = null;
              if (c.IsRational()) { weights = []; for (let i = 1; i <= np; i++) weights.push(c.Weight(i)); }
              splines.push({ deg: c.Degree(), knots, poles, weights });
              return;
            }
          }
          const n = Math.max(16, Math.min(360, Math.ceil(Math.abs(l - f) * 24))), pts = [];
          for (let i = 0; i <= n; i++) pts.push(P(f + (l - f) * i / n));
          curves.push(pts);
        } finally { z2.free(); del(e); }
      });
      del(sh);
    };
    const V = { segs: [], arcs: [], curves: [], ellipses: [], splines: [] }, Hd = { segs: [], arcs: [], curves: [], ellipses: [], splines: [] };
    const tk = (sh, o) => take(sh, o.segs, o.arcs, o.curves, o.ellipses, o.splines);
    tk(ex.VCompound(), V); tk(ex.OutLineVCompound(), V);
    if (hidden) { tk(ex.HCompound(), Hd); tk(ex.OutLineHCompound(), Hd); }
    return { vis: V.segs, hid: Hd.segs, visArcs: V.arcs, hidArcs: Hd.arcs, visCurves: V.curves, hidCurves: Hd.curves,
      visEllipses: V.ellipses, hidEllipses: Hd.ellipses, visSplines: V.splines, hidSplines: Hd.splines };
  } finally { z.free(); }
};
// binary B-rep (OCCT BinTools) to hand a shape to another OCCT instance, e.g. the drawing worker
K.shapeToBin = function (shape) {
  const path = '/pw3d-shape-' + Math.random().toString(36).slice(2) + '.bin';
  const z = zone();
  try { oc.BinTools.Write(shape, path, PR(z)); return oc.FS.readFile(path); }
  finally { try { oc.FS.unlink(path); } catch (e) { /* ignore */ } z.free(); }
};
K.shapeFromBin = function (bytes) {
  const path = '/pw3d-shape-' + Math.random().toString(36).slice(2) + '.bin';
  const z = zone();
  try {
    oc.FS.writeFile(path, bytes);
    const sh = new oc.TopoDS_Shape();
    if (!oc.BinTools.Read(sh, path, PR(z))) { del(sh); throw new Error('B-Rep konnte nicht gelesen werden'); }
    return sh;
  } finally { try { oc.FS.unlink(path); } catch (e) { /* ignore */ } z.free(); }
};
K.freeShape = s => del(s);
K.toSTEP = function (parts) {
  const z = zone();
  try {
    const w = z(new oc.STEPControl_Writer());
    for (const p of parts) w.Transfer(p.shape, oc.STEPControl_StepModelType.STEPControl_AsIs, true, PR(z));
    const path = '/pw3d-export.step';
    w.Write(path);
    const txt = oc.FS.readFile(path, { encoding: 'utf8' });
    try { oc.FS.unlink(path); } catch (e) { /* ignore */ }
    return txt;
  } finally { z.free(); }
};
K.leafMesh = function (leaf) { // world-space display mesh of one element (ghost of a selected element)
  const w = K.leafWorldShape(leaf);
  if (!w) return null;
  const bb = G.bbox(w), size = bb ? len(sub(bb.max, bb.min)) : 1;
  const m = G.mesh(w, Math.min(0.5, Math.max(0.01, size * 0.002)));
  const em = G.edgeMesh(w, Math.min(0.5, Math.max(0.01, size * 0.002)));
  const pos = new Float32Array(m.tri.length * 3);
  for (let i = 0; i < m.tri.length; i++) for (let c = 0; c < 3; c++) pos[i * 3 + c] = m.pos[m.tri[i] * 3 + c];
  const seg = [];
  for (let g = 0; g < em.groups.length; g += 3) { const s0 = em.groups[g], n = em.groups[g + 1]; for (let i = s0; i < s0 + n - 1; i++) seg.push(em.lines[i * 3], em.lines[i * 3 + 1], em.lines[i * 3 + 2], em.lines[i * 3 + 3], em.lines[i * 3 + 4], em.lines[i * 3 + 5]); }
  return { pos, lines: new Float32Array(seg), bbox: bb };
};
// ───────────────────────────── source edits (bidirectional editing) ─────────────────────────────
// Edits: [{s, e, text}] applied right-to-left.
K.applyEdits = function (src, edits) {
  const es = edits.slice().sort((a, b) => b.s - a.s);
  let out = src;
  for (const ed of es) out = out.slice(0, ed.s) + ed.text + out.slice(ed.e);
  return out;
};
function nodeText(src, n) { return src.slice(n.s, n.e); }
function fmtUnit(v, unit) {
  if (unit && UNITS[unit] && unit !== 'deg') return K.formatNum(v / UNITS[unit]) + unit;
  if (unit === 'deg') return K.formatNum(v) + 'deg';
  return K.formatNum(v);
}
// change the numeric value of an expression node by delta; returns {edits, note}
function numericEdit(res, node, delta, valueNow) {
  const src = res.src;
  if (Math.abs(delta) < 1e-12) return { edits: [] };
  if (node.k === 'num') return { edits: [{ s: node.s, e: node.e, text: fmtUnit(node.v + delta, node.unit) }] };
  if (node.k === 'un' && node.op === '-' && node.a.k === 'num') return { edits: [{ s: node.s, e: node.e, text: K.formatNum(-node.a.v + delta) }] };
  if (node.k === 'paren') return numericEdit(res, node.a, delta, valueNow);
  if (node.k === 'id' && res.paramDefs && res.paramDefs.has(node.name)) {
    const p = res.paramDefs.get(node.name);
    if (p.isNum) {
      const r = numericEdit(res, p.node, delta, +p.value);
      r.note = `Parameter „${node.name}“ geändert (wirkt überall, wo er verwendet wird)`;
      r.param = node.name;
      return r;
    }
  }
  if (node.k === 'bin' && (node.op === '+' || node.op === '-') && node.b.k === 'num') {
    const cur = node.op === '+' ? node.b.v : -node.b.v;
    const nv = cur + delta;
    const head = src.slice(node.a.s, node.a.e);
    const text = Math.abs(nv) < 1e-9 ? head : head + (nv >= 0 ? ' + ' : ' - ') + K.formatNum(Math.abs(nv));
    return { edits: [{ s: node.s, e: node.e, text }], note: 'Ausdruck um Versatz ergänzt' };
  }
  const t = nodeText(src, node);
  const low = node.k === 'cond' || (node.k === 'bin' && ['==', '!=', '<', '>', '<=', '>=', '&&', '||'].includes(node.op)) || node.k === 'range';
  return { edits: [{ s: node.s, e: node.e, text: (low ? '(' + t + ')' : t) + (delta >= 0 ? ' + ' : ' - ') + K.formatNum(Math.abs(delta)) }], note: 'Ausdruck um Versatz ergänzt' };
}
K.numericEdit = numericEdit;

// Set the rotation (degrees) and optionally the pivot of a leaf: edits its first .rot() or inserts one
// right after the primitive. pivot: [x, y, z] sets, null removes, undefined keeps.
K.rotLeafEdit = function (res, leaf, ang, pivot) {
  const f = v => K.formatNum(v), tup = v => '(' + v.map(f).join(', ') + ')';
  const ent = leaf.chain.find(c => c.op === 'rot');
  if (!ent) {
    const text = `.rot(${ang.map(f).join(', ')}${pivot ? ', pivot=' + tup(pivot) : ''})`;
    return { edits: [{ s: leaf.nodeE, e: leaf.nodeE, text }] };
  }
  const node = ent.node, edits = [], notes = [];
  const pos = node.args.filter(x => !x.name), an = ent.argNodes || {};
  const single = pos.length === 1 && !an.y && !an.z;
  if (single || pos.length < 3) {
    const cur = ent.args;
    if (ang.some((v, i) => Math.abs(v - cur[i]) > 1e-9)) {
      if (pos.length) edits.push({ s: pos[0].s, e: pos[pos.length - 1].e, text: ang.map(f).join(', ') });
      else edits.push({ s: node.lp + 1, e: node.lp + 1, text: ang.map(f).join(', ') + (node.args.length ? ', ' : '') });
    }
  } else {
    ['x', 'y', 'z'].forEach((k, i) => {
      const d = ang[i] - ent.args[i];
      if (Math.abs(d) < 1e-9 || !an[k]) return;
      const r = numericEdit(res, an[k].v || an[k], d);
      edits.push(...r.edits); if (r.note) notes.push(r.note);
    });
  }
  if (pivot !== undefined) {
    const i = node.args.findIndex(x => x.name === 'pivot'), pa = node.args[i];
    if (pivot === null && pa) {
      const prev = node.args[i - 1];
      edits.push(prev ? { s: prev.e, e: pa.e, text: '' } : { s: pa.s, e: node.args[i + 1] ? node.args[i + 1].s : pa.e, text: '' });
    } else if (pivot && pa) edits.push({ s: pa.v.s, e: pa.v.e, text: tup(pivot) });
    else if (pivot) edits.push({ s: node.rp, e: node.rp, text: (node.args.length ? ', ' : '') + 'pivot=' + tup(pivot) });
  }
  return { edits, note: notes[0] };
};

// Move a leaf by a world-space delta. Edits the innermost .at() or inserts one.
K.moveLeafEdit = function (res, leaf, dWorld) {
  const src = res.src;
  const ci = leaf.chain.findIndex(c => c.op === 'at');
  let outer = M4.ident();
  const from = ci < 0 ? 0 : ci + 1;
  for (let i = from; i < leaf.chain.length; i++) outer = M4.mul(leaf.chain[i].m, outer);
  const dl = M4.applyDir(M4.invert(M4.linear(outer)), dWorld);
  if (ci < 0) {
    const t = `.at(${K.formatNum(dl[0])}, ${K.formatNum(dl[1])}, ${K.formatNum(dl[2])})`;
    return { edits: [{ s: leaf.nodeE, e: leaf.nodeE, text: t }], note: leaf.iter ? 'Position ergänzt (gilt für alle Wiederholungen)' : null };
  }
  const at = leaf.chain[ci];
  if ('point' in at) return movePointEdit(res, leaf, at, dl, dWorld);
  const call = at.node;
  const nodes = at.argNodes;
  let comps;
  if (nodes.x && nodes.x.v.k === 'vec' && !nodes.y) comps = nodes.x.v.items;
  else comps = [nodes.x && nodes.x.v, nodes.y && nodes.y.v, nodes.z && nodes.z.v];
  if (comps.length < 3 || comps.some(c => !c)) {
    const v = at.args;
    const t = `${K.formatNum(v[0] + dl[0])}, ${K.formatNum(v[1] + dl[1])}, ${K.formatNum(v[2] + dl[2])}`;
    return { edits: [{ s: call.lp + 1, e: call.rp, text: t }] };
  }
  const edits = [];
  let note = null;
  const seenParam = new Set();
  for (let i = 0; i < 3; i++) {
    if (Math.abs(dl[i]) < 1e-9) continue;
    const r = numericEdit(res, comps[i], dl[i], at.args[i]);
    if (r.param) { if (seenParam.has(r.param)) continue; seenParam.add(r.param); }
    edits.push(...r.edits);
    if (r.note) note = r.note;
  }
  if (leaf.iter && !note) note = 'Gilt für alle Wiederholungen dieser Zeile';
  return { edits: mergeEdits(edits), note };
};
// one position of .at(point, point, …): change that point; a computed list gets an extra .at() for all positions
function movePointEdit(res, leaf, at, dl, dWorld) {
  const pt = at.point;
  if (!pt || pt.k !== 'vec') {
    let all = M4.ident();
    for (const c of leaf.chain) all = M4.mul(c.m, all);
    const d = M4.applyDir(M4.invert(M4.linear(all)), dWorld);
    return { edits: [{ s: leaf.nodeE, e: leaf.nodeE, text: `.at(${d.map(v => K.formatNum(v)).join(', ')})` }], note: 'Punkte sind berechnet – alle Positionen verschoben' };
  }
  const edits = [];
  let note = null;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(dl[i]) < 1e-9) continue;
    if (!pt.items[i]) { edits.push({ s: pt.items[1].e, e: pt.items[1].e, text: ', ' + K.formatNum(dl[2]) }); continue; }
    const r = numericEdit(res, pt.items[i], dl[i], at.args[i]);
    edits.push(...r.edits); if (r.note) note = r.note;
  }
  return { edits: mergeEdits(edits), note };
}
// Name the body that holds a leaf, so that later lines can refer to its faces. Returns { name, edits }
// (no edits if it already has a name) or null if the body cannot be named from outside.
K.nameBodyEdit = function (res, leaf) {
  if (leaf.edgeOp || leaf.iter || leaf.sign < 0) return null;
  let term = leaf.node;
  for (let P = term.parent; P && ((P.k === 'mem' && P.obj === term) || (P.k === 'call' && P.fn === term)); P = term.parent) term = P;
  for (let P = term.parent; P; P = P.parent) if (P.k === 'fn' || P.k === 'for') return null;
  const par = term.parent;
  if (par && (par.k === 'letx' || par.k === 'let') && par.v === term) return { name: par.name, edits: [] };
  const used = new Set(res.env ? res.env.vars.keys() : []);
  let name = 'basis';
  for (let i = 2; used.has(name) || new RegExp('\\b' + name + '\\b').test(res.src); i++) name = 'basis' + i;
  return { name, edits: [{ s: term.s, e: term.s, text: `let ${name} = ` }] };
};
function mergeEdits(edits) { // drop duplicates on same range (e.g., same param twice)
  const out = [];
  for (const e of edits) if (!out.some(o => o.s === e.s && o.e === e.e)) out.push(e);
  return out;
}
// Set an argument of the leaf's primitive call to a new value (absolute)
K.setArgEdit = function (res, leaf, name, value, opts) {
  const a = leaf.argNodes[name];
  const literal = typeof value === 'string' && !(opts && opts.raw) ? JSON.stringify(value) : String(value);
  if (!a) {
    const call = leaf.node;
    const hasArgs = call.args.length > 0;
    return { edits: [{ s: call.rp, e: call.rp, text: (hasArgs ? ', ' : '') + `${name} = ${typeof value === 'number' ? K.formatNum(value) : literal}` }] };
  }
  if (typeof value === 'number') {
    const cur = +leaf.args[name];
    return numericEdit(res, a.v, value - cur, cur);
  }
  return { edits: [{ s: a.v.s, e: a.v.e, text: literal }] };
};
// Remove the term containing the leaf from its expression; returns null if not possible
K.deleteLeafEdit = function (res, leaf) {
  const src = res.src;
  if (leaf.edgeOp && leaf.node.fn && leaf.node.fn.nameS != null) {
    let s0 = leaf.node.fn.nameS - 1;
    while (s0 > 0 && /\s/.test(src[s0 - 1])) s0--;
    return { edits: [{ s: s0, e: leaf.nodeE, text: '' }] };
  }
  // one position of .at(point, point, …): remove only that point
  const pt = (leaf.chain.find(c => c.point) || {}).point;
  if (pt) {
    let item = pt;
    while (item.parent && item.parent.k === 'paren') item = item.parent;
    const box = item.parent, list = box.k === 'call' ? box.args.map(a => a.v) : box.items, i = list.indexOf(item);
    if (i >= 0 && list.length > 1) return { edits: [i ? { s: list[i - 1].e, e: item.e, text: '' } : { s: item.s, e: list[1].s, text: '' }] };
  }
  let term = leaf.node;
  const COMB = ['union', 'diff', 'intersect'];
  for (;;) {
    const P = term.parent;
    if (!P) break;
    if ((P.k === 'mem' && P.obj === term) || (P.k === 'call' && P.fn === term) || P.k === 'paren' || P.k === 'for' || P.k === 'letx') { term = P; continue; }
    if (P.k === 'call' && !(P.fn.k === 'id' && COMB.includes(P.fn.name))) { term = P; continue; }
    break;
  }
  const par = term.parent;
  const stmtOf = n => { let x = n; while (x && !['part', 'expr', 'let', 'param', 'meta', 'fn'].includes(x.k)) x = x.parent; return x; };
  const delStmt = st => {
    let s = st.s, e = st.e;
    while (e < src.length && src[e] !== '\n') e++;
    if (src[e] === '\n') e++;
    return { edits: [{ s, e, text: '' }] };
  };
  if (!par) return null;
  if (par.k === 'bin' && ['+', '-', '&', '|'].includes(par.op)) {
    if (par.b === term) return { edits: [{ s: par.a.e, e: term.e, text: '' }] };
    if (par.op === '+' || par.op === '|') return { edits: [{ s: term.s, e: par.b.s, text: '' }] };
    const st = stmtOf(par);
    return st && st.v === par ? delStmt(st) : null;
  }
  if ((par.k === 'part' || par.k === 'expr') && par.v === term) return delStmt(par);
  if (par.k === 'call') {
    const idx = par.args.findIndex(a => a.v === term);
    if (idx >= 0) {
      if (par.args.length === 1) return null;
      const a = par.args[idx];
      if (idx < par.args.length - 1) return { edits: [{ s: a.s, e: par.args[idx + 1].s, text: '' }] };
      return { edits: [{ s: par.args[idx - 1].e, e: a.e, text: '' }] };
    }
  }
  return null;
};
// Append text to a part statement (e.g. "\n  - hole(M6).at(…)")
K.appendToPartEdit = function (res, part, text) { return { edits: [{ s: part.stmt.e, e: part.stmt.e, text }] }; };
K.edgeOpEdit = function (res, part, kind, r, at) {
  const v = part.stmt.v, f = K.formatNum;
  const call = `.${kind}(${f(r)}, at=(${at.map(x => f(x, 3)).join(', ')}))`;
  const needParen = v.k === 'bin' || v.k === 'cond' || v.k === 'range' || v.k === 'letx';
  if (needParen) return { edits: [{ s: v.s, e: v.s, text: '(' }, { s: v.e, e: v.e, text: ')' + call }], callEnd: v.e + 2 + call.length };
  return { edits: [{ s: v.e, e: v.e, text: call }], callEnd: v.e + call.length };
};
K.setMetaEdit = function (res, key, value) {
  const st = res.metaNodes[key];
  const lit = JSON.stringify(String(value));
  if (st) return { edits: [{ s: st.v.s, e: st.v.e, text: lit }] };
  // insert after last meta, else at top (after header comments)
  const metas = Object.values(res.metaNodes).sort((a, b) => a.e - b.e);
  let pos = 0;
  if (metas.length) { pos = metas[metas.length - 1].e; while (pos < res.src.length && res.src[pos] !== '\n') pos++; return { edits: [{ s: pos, e: pos, text: `\nmeta ${key} = ${lit}` }] }; }
  const m = /^(?:[ \t]*(?:#|\/\/)[^\n]*\n)*/.exec(res.src);
  pos = m ? m[0].length : 0;
  return { edits: [{ s: pos, e: pos, text: `meta ${key} = ${lit}\n` }] };
};
K.setMaterialEdit = function (res, part, mat) {
  const node = part.attrs.materialNode;
  if (node) { const a = node.args[0]; return { edits: [{ s: a.v.s, e: a.v.e, text: JSON.stringify(mat) }] }; }
  const v = part.stmt.v;
  const needParen = v.k === 'bin' || v.k === 'cond' || v.k === 'letx';
  if (needParen) return { edits: [{ s: v.s, e: v.s, text: '(' }, { s: v.e, e: v.e, text: `).material(${JSON.stringify(mat)})` }] };
  return { edits: [{ s: v.e, e: v.e, text: `.material(${JSON.stringify(mat)})` }] };
};
// Find the leaf whose primitive call encloses the source position
K.leafAt = function (res, pos) {
  let best = null;
  const span = l => l.edgeOp && l.node.fn && l.node.fn.nameS != null ? [l.node.fn.nameS - 1, l.nodeE] : [l.nodeS, l.nodeE];
  for (const l of res.leaves) { const [a, b] = span(l); if (pos >= a && pos <= b) { if (!best || b - a < span(best)[1] - span(best)[0]) best = l; } }
  if (best) return best;
  // or a .at() of a chain
  for (const l of res.leaves) for (const c of l.chain) if (pos >= c.node.s && pos <= c.node.e && c.node.fn && pos >= c.node.fn.nameS) return l;
  return null;
};
// world-space feature of a leaf (axis for cylinders)
K.leafFeature = function (leaf) {
  const f = leaf.feature;
  if (!f) return null;
  if (f.type === 'path') return Object.assign({}, f, { pts: f.pts.map(p => M4.apply(leaf.M, p)), bends: (f.bends || []).map(b => ({ r: b.r, c: M4.apply(leaf.M, b.c), mid: M4.apply(leaf.M, b.mid) })), leaf });
  const p0 = M4.apply(leaf.M, [0, 0, f.z0]), p1 = M4.apply(leaf.M, [0, 0, f.z1]);
  const sx = len(M4.applyDir(leaf.M, [1, 0, 0]));
  return Object.assign({}, f, { p0, p1, axis: norm(sub(p1, p0)), d: f.d != null ? f.d * sx : null, leaf });
};
K.leafWorldShape = function (leaf) { if (!leaf.local) return null; if (!leaf._w) leaf._w = G.transform(leaf.local, leaf.M); return leaf._w; };

// ───────────────────────────── reference documentation (editor assistance) ─────────────────────────────
// sig: parameter names in call order ('...' = any number of points); p: parameter help; ex: example
K.DOCS = {
  box: { cat: 'Körper', d: 'Quader. Eine Ecke liegt im Ursprung, die Kanten zeigen in +X, +Y, +Z.', sig: ['x', 'y', 'z', 'center', 'chamfer'], p: { x: 'Länge in X (mm)', y: 'Breite in Y (mm)', z: 'Höhe in Z (mm)', center: 'true: Mittelpunkt im Ursprung', chamfer: 'Fase an allen Kanten (mm)' }, ex: 'box(80, 40, 10, chamfer=1)' },
  cylinder: { cat: 'Körper', d: 'Zylinder, Achse Z, Grundfläche bei z = 0.', sig: ['d', 'h', 'center', 'r', 'fn'], p: { d: 'Durchmesser (mm), auch tol(20, "h6")', h: 'Höhe (mm)', center: 'true: in Z mittig', r: 'Radius statt Durchmesser', fn: 'Anzahl Segmente (sonst automatisch)' }, ex: 'cylinder(d=20, h=30)' },
  cone: { cat: 'Körper', d: 'Kegelstumpf, Achse Z.', sig: ['d1', 'd2', 'h', 'center', 'fn'], p: { d1: 'Durchmesser unten', d2: 'Durchmesser oben (0 = Spitze)', h: 'Höhe' }, ex: 'cone(d1=20, d2=10, h=15)' },
  sphere: { cat: 'Körper', d: 'Kugel um den Ursprung.', sig: ['d', 'fn', 'r'], p: { d: 'Durchmesser (mm)', r: 'Radius statt Durchmesser' }, ex: 'sphere(d=30)' },
  tube: { cat: 'Körper', d: 'Rohrstück, Achse Z.', sig: ['d', 'di', 'h', 'fn'], p: { d: 'Außendurchmesser', di: 'Innendurchmesser', h: 'Länge' }, ex: 'tube(d=40, di=30, h=50)' },
  extrude: { cat: 'Körper', d: 'Querschnitt in der XY-Ebene um h in +Z verschieben (Prisma).', sig: ['points', 'h', 'taper', 'to'], p: { to: 'statt h: bis zu dieser Fläche, z. B. g.face(\">Z\")', points: 'Querschnitt: rect(), circle(), polygon(…) oder Punkte', h: 'Höhe (mm)', taper: 'Schräge der Seiten in Grad: positiv = nach oben schmaler' }, ex: 'extrude(rect(40, 20, r=3) - circle(8), 10)' },
  loft: { cat: 'Körper', d: 'Übergangskörper durch zwei oder mehr Querschnitte in verschiedenen Höhen. Jeder Querschnitt ist ein Paar (Querschnitt, Höhe).', sig: ['...'], p: { '...': '(Querschnitt, Höhe)', ruled: 'true: gerade Verbindung statt weichem Verlauf (ab drei Querschnitten)' }, ex: 'loft((rect(40, 30, r=5), 0), (circle(20), 30))' },
  distance: { cat: 'Messen', d: 'Kleinster Abstand zwischen zwei Körpern, Teilen oder Punkten in mm. 0 = Berührung oder Überschneidung.', sig: ['a', 'b'], p: { a: 'Körper, "Teilname" oder Punkt (x, y, z)', b: 'Körper, "Teilname" oder Punkt (x, y, z)' }, ex: 'distance("Deckel", "Gehäuse")' },
  overlap: { cat: 'Messen', d: 'Gemeinsames Volumen zweier Körper oder Teile in mm³. 0 = keine Überschneidung.', sig: ['a', 'b'], p: { a: 'Körper oder "Teilname"', b: 'Körper oder "Teilname"' }, ex: 'overlap("Schraube", "Gehäuse")' },
  clash: { cat: 'Messen', d: 'Gemeinsames Volumen der Teile vor dieser Zeile in mm³, 0 = keine Kollision. Schrauben in ihren Gewindebohrungen zählen nicht. Ohne Angabe alle Teile.', sig: ['...'], p: { '...': 'Körper oder "Teilnamen", ohne Angabe alle Teile' }, ex: 'check "Kollision" = clash() == 0' },
  frame: { cat: 'Lage', d: 'Anschlussstelle: Punkt mit Richtung für .join und .from. In einer Funktion benannt, ist sie von außen erreichbar (a.kopf) und wandert mit dem Teil mit.', sig: ['p', 'rot'], p: { p: 'Punkt (x, y, z)', rot: 'Drehung (x, y, z) in Grad; die Achse der Verbindung ist Z' }, ex: 'let kopf = frame((80, 0, 6))' },
  volume: { cat: 'Messen', d: 'Volumen eines Körpers oder Teils in mm³.', sig: ['body'], p: { body: 'Körper oder "Teilname"' }, ex: 'volume("Gehäuse")' },
  plane: { cat: 'Ansicht', d: 'Ebene für section. plane(y=25) schneidet bei y = 25 mit Blick von vorne, x= mit Blick von links, z= mit Blick von oben. Mit einer Fläche: offset mm nach außen, negativ in das Teil hinein.', sig: ['face', 'offset', 'x', 'y', 'z', 'flip'], p: { face: 'Fläche, z. B. k.face(">Z")', offset: 'Abstand von der Fläche (mm), negativ = in das Teil hinein', x: 'Schnitt bei diesem x', y: 'Schnitt bei diesem y', z: 'Schnitt bei diesem z', flip: 'true: von der anderen Seite schauen' }, ex: 'section "A" = plane(y=25)' },
  area: { cat: 'Ansicht', d: 'Kreisförmiger Bereich für detail, in der Zeichnung vergrößert.', sig: ['p', 'd', 'scale', 'view'], p: { p: 'Mitte (x, y, z)', d: 'Durchmesser des Bereichs (mm)', scale: 'Maßstab, 5 = 5:1', view: '"front", "top", "left" oder Name eines Schnitts, sonst automatisch' }, ex: 'detail "X" = area((78, 25, 28), d=12, scale=5)' },
  revolve: { cat: 'Körper', d: 'Profil um die Z-Achse drehen (Drehteil). Jeder Punkt ist (r, z): r = Abstand zur Achse, z = Höhe.', sig: ['...'], p: { '...': 'Profilpunkt (r, z)', fn: 'Segmente' }, ex: 'revolve((0, 0), (10, 0), (10, 30), (0, 30))' },
  sweep: { cat: 'Körper', d: 'Querschnitt entlang eines Pfades austragen: Rohre, gebogene Profile, Federn, Haken. Der Querschnitt steht immer senkrecht zum Pfad.', sig: ['profile', 'path', 'round'], p: { profile: 'Querschnitt: circle(), ring(), rect(), polygon()', path: 'Pfad: path(…), arc(…), helix(…)', round: 'runde Enden (Halbkugel, nur bei circle): true = beide, "start" oder "ende"' }, ex: 'sweep(circle(5), path((0, 0, 0), (0, 0, 15), (15, 0, 15), r=10), round="ende")' },
  rect: { cat: 'Querschnitt', d: 'Rechteck-Querschnitt, standardmäßig mittig um den Ursprung.', sig: ['w', 'h', 'center', 'r'], p: { w: 'Breite (x)', h: 'Höhe (y)', center: 'false: Ecke im Ursprung', r: 'Eckenradius' }, ex: 'rect(40, 20, r=3)' },
  circle: { cat: 'Querschnitt', d: 'Kreis-Querschnitt um den Ursprung.', sig: ['d', 'fn', 'r'], p: { d: 'Durchmesser', r: 'Radius statt Durchmesser' }, ex: 'circle(10)' },
  ring: { cat: 'Querschnitt', d: 'Kreisring-Querschnitt, z. B. für Rohre.', sig: ['d', 'di', 'fn'], p: { d: 'Außendurchmesser', di: 'Innendurchmesser' }, ex: 'ring(26.9, 22.3)' },
  polygon: { cat: 'Querschnitt', d: 'Querschnitt aus Eckpunkten (x, y), ein Punkt pro Argument. Der letzte Punkt wird automatisch mit dem ersten verbunden.', sig: ['...'], p: { '...': 'Eckpunkt (x, y)' }, ex: 'polygon((0, 0), (30, 0), (30, 10), (10, 30), (0, 30))' },
  path: { cat: 'Pfad', d: 'Pfad durch Eckpunkte. Jeder Punkt ist ein Tupel (x, y, z), ein Punkt pro Argument. Gerade Strecken verbinden die Punkte der Reihe nach; r rundet jede Ecke mit diesem Biegeradius ab.', sig: ['...'], p: { '...': 'Eckpunkt (x, y, z)', r: 'Biegeradius an den Ecken (mm), 0 = scharfe Ecke', closed: 'true: letzter Punkt wird mit dem ersten verbunden' }, ex: 'path((0, 0, 0), (120, 0, 0), (120, 90, 0), r=40)' },
  arc: { cat: 'Pfad', d: 'Kreisbogen in der XY-Ebene um den Ursprung, beginnt bei (r, 0, 0) und läuft gegen den Uhrzeigersinn.', sig: ['r', 'angle', 'fn'], p: { r: 'Radius', angle: 'Winkel in Grad (360 = geschlossener Ring)' }, ex: 'arc(r=50, angle=90)' },
  helix: { cat: 'Pfad', d: 'Schraubenlinie um die Z-Achse, beginnt bei z = 0.', sig: ['d', 'pitch', 'turns', 'fn'], p: { d: 'Durchmesser', pitch: 'Steigung je Umdrehung', turns: 'Anzahl Umdrehungen' }, ex: 'helix(d=20, pitch=6, turns=5)' },
  hole: { cat: 'Normelement', d: 'Bohrung: Öffnung bei z = 0, bohrt nach −Z. Mit Gewindegröße: Durchgangsloch nach ISO 273. Ohne depth: durchgehend.', sig: ['size', 'depth', 'fit', 'tip', 'chamfer'], p: { size: 'Ø in mm oder Gewinde (M6 …), auch tol(10, "H7")', depth: 'Tiefe (leer = durchgehend)', fit: '"fein", "mittel" oder "grob" (ISO 273)', tip: 'false: ohne Bohrspitze 118°', chamfer: 'Fase an der Bohrungskante (mm, 45°)' }, ex: '- hole(M6).at(10, 10, 12)' },
  thread: { cat: 'Normelement', d: 'Gewindebohrung (Regelgewinde ISO 261): Kernlochbohrung mit Bohrspitze, Gewindedarstellung in der Zeichnung.', sig: ['size', 'depth', 'drill', 'chamfer'], p: { size: 'Gewinde M3 … M20', depth: 'nutzbare Gewindetiefe (leer = durchgehend)', drill: 'Bohrtiefe (sonst Tiefe + 3 × Steigung)', chamfer: 'true: Senkung bis Gewinde-Ø, oder Fasenlänge in mm' }, ex: '- thread(M8, depth=12).at(20, 15, 10)' },
  cbore: { cat: 'Normelement', d: 'Senkbohrung für Zylinderschrauben ISO 4762 (DIN 974-1) mit Durchgangsloch.', sig: ['size', 'depth'], p: { size: 'Gewinde M3 … M20', depth: 'Tiefe des Durchgangslochs (leer = durchgehend)' }, ex: '- cbore(M8).at(12, 12, 15)' },
  screw: { cat: 'Normteil', d: 'Zylinderschraube mit Innensechskant ISO 4762. Kopfauflage bei z = 0, Schaft zeigt nach −Z.', sig: ['size', 'l'], p: { size: 'Gewinde M3 … M20', l: 'Schaftlänge (mm)' }, ex: 'part "Schraube" = screw(M8, l=30)' },
  nut: { cat: 'Normteil', d: 'Sechskantmutter ISO 4032, liegt auf z = 0.', sig: ['size'], p: { size: 'Gewinde M3 … M20' }, ex: 'nut(M8)' },
  washer: { cat: 'Normteil', d: 'Scheibe ISO 7089, liegt auf z = 0.', sig: ['size'], p: { size: 'Gewinde M3 … M20' }, ex: 'washer(M8)' },
  union: { cat: 'Verknüpfen', d: 'Vereinigt Körper (wie a + b + …).', sig: ['...'], p: { '...': 'Körper oder Liste' }, ex: 'union(for i in 0..3: cylinder(d=5, h=10).at(i*10, 0, 0))' },
  diff: { cat: 'Verknüpfen', d: 'Zieht alle weiteren Körper vom ersten ab (wie a - b - …).', sig: ['...'], p: { '...': 'Körper' }, ex: 'diff(box(20, 20, 5), cylinder(d=5, h=5))' },
  intersect: { cat: 'Verknüpfen', d: 'Schnittmenge (wie a & b).', sig: ['...'], p: { '...': 'Körper' }, ex: 'intersect(box(20, 20, 20), sphere(d=26).at(10, 10, 10))' },
  linear: { cat: 'Muster', d: 'n Kopien eines Körpers, jeweils um step verschoben.', sig: ['solid', 'n', 'step'], p: { solid: 'Körper', n: 'Anzahl', step: 'Abstand als Tupel (dx, dy, dz)' }, ex: 'linear(hole(M5).at(10, 10, 8), 4, (15, 0, 0))' },
  polar: { cat: 'Muster', d: 'n Kopien, um die Z-Achse verteilt.', sig: ['solid', 'n', 'angle'], p: { solid: 'Körper', n: 'Anzahl', angle: 'Gesamtwinkel (Standard 360°)' }, ex: 'polar(hole(9).at(30, 0, 10), 6)' },
  tol: { cat: 'Toleranz', d: 'Nennmaß mit ISO-286-Toleranzklasse; rechnet wie eine Zahl, erscheint in Zeichnung und Eigenschaften.', sig: ['v', 'code'], p: { v: 'Nennmaß (mm, bis 120)', code: 'Klasse, z. B. "H7", "g6", "k6"' }, ex: 'hole(tol(10, "H7"))' },
  range: { cat: 'Zahlen', d: 'Liste 0, 1, …, n−1.', sig: ['n'], p: { n: 'Anzahl' }, ex: 'for i in range(4): …' },
  round: { cat: 'Zahlen', d: 'Runden.', sig: ['x', 'digits'], p: { x: 'Zahl', digits: 'Nachkommastellen' }, ex: 'round(2.345, 1)' },
  min: { cat: 'Zahlen', d: 'Kleinster Wert.', sig: ['...'], p: {}, ex: 'min(a, b)' }, max: { cat: 'Zahlen', d: 'Größter Wert.', sig: ['...'], p: {}, ex: 'max(a, b)' },
  sin: { cat: 'Zahlen', d: 'Sinus (Grad).', sig: ['x'], p: {}, ex: 'sin(30)' }, cos: { cat: 'Zahlen', d: 'Kosinus (Grad).', sig: ['x'], p: {}, ex: 'cos(30)' }, tan: { cat: 'Zahlen', d: 'Tangens (Grad).', sig: ['x'], p: {}, ex: 'tan(45)' },
  sqrt: { cat: 'Zahlen', d: 'Quadratwurzel.', sig: ['x'], p: {}, ex: 'sqrt(2)' }, abs: { cat: 'Zahlen', d: 'Betrag.', sig: ['x'], p: {}, ex: 'abs(-3)' },
};
// functions inside sketch { … }
K.SKETCH_DOCS = {
  line: { d: 'Linie durch Punkte der Skizze; mehrere Punkte ergeben einen Linienzug.', sig: ['a', 'b', '…', 'aux'], p: { aux: 'true: Hilfslinie, gehört nicht zur Kontur' }, ex: 'unten = line(A, B)' },
  arc: { d: 'Kreisbogen um die Mitte, gegen den Uhrzeigersinn vom Anfang zum Ende.', sig: ['mitte', 'anfang', 'ende', 'aux'], p: { aux: 'true: Hilfslinie' }, ex: 'kopf = arc(N, B, C)' },
  circle: { d: 'Kreis. Der Durchmesser ist ein Startwert, diameter(…) == … legt ihn fest.', sig: ['mitte', 'd', 'aux'], p: { d: 'Durchmesser (Startwert)', aux: 'true: Hilfslinie' }, ex: 'loch = circle(M, 16)' },
  fix: { d: 'Hält Punkte oder Linien an ihrer Stelle fest.', sig: ['a', '…'], p: {}, ex: 'fix(M)' },
  horizontal: { d: 'Linien sind waagerecht, oder Punkte liegen auf gleicher Höhe.', sig: ['a', 'b', '…'], p: {}, ex: 'horizontal(M, N)' },
  vertical: { d: 'Linien sind senkrecht, oder Punkte liegen übereinander.', sig: ['a', 'b', '…'], p: {}, ex: 'vertical(links)' },
  parallel: { d: 'Linien sind parallel.', sig: ['l1', 'l2', '…'], p: {}, ex: 'parallel(unten, oben)' },
  perpendicular: { d: 'Zwei Linien stehen rechtwinklig zueinander.', sig: ['l1', 'l2'], p: {}, ex: 'perpendicular(unten, links)' },
  tangent: { d: 'Benachbarte Elemente gehen tangential ineinander über oder berühren sich.', sig: ['a', 'b', '…'], p: {}, ex: 'tangent(unten, kopf, oben)' },
  equal: { d: 'Linien sind gleich lang, Kreise und Bögen haben den gleichen Radius.', sig: ['a', 'b', '…'], p: {}, ex: 'equal(links, rechts)' },
  symmetric: { d: 'Zwei Punkte liegen symmetrisch zu einer Linie oder zu einem Mittelpunkt.', sig: ['a', 'b', 'achse'], p: {}, ex: 'symmetric(A, B, achse)' },
  on: { d: 'Ein Punkt liegt auf einer Linie (auch auf ihrer Verlängerung), einem Kreis, einem Bogen oder einem anderen Punkt.', sig: ['p', 'auf'], p: {}, ex: 'on(P, unten)' },
  round: { d: 'Rundet Ecken zwischen zwei Linien.', sig: ['a', '…', 'r'], p: { r: 'Radius (mm), letztes Argument' }, ex: 'round(A, B, 5)' },
  distance: { d: 'Maß: Abstand zweier Punkte, eines Punktes von einer Linie oder paralleler Linien.', sig: ['a', 'b', 'richtung'], p: { richtung: '"x" waagerecht oder "y" senkrecht, sonst direkt' }, ex: 'distance(M, N) == L' },
  length: { d: 'Maß: Länge einer Linie.', sig: ['linie'], p: {}, ex: 'length(unten) == 40' },
  radius: { d: 'Maß: Radius eines Bogens oder Kreises.', sig: ['bogen'], p: {}, ex: 'radius(kopf) == 10' },
  diameter: { d: 'Maß: Durchmesser eines Kreises oder Bogens.', sig: ['kreis'], p: {}, ex: 'diameter(loch) == 16' },
  angle: { d: 'Maß: Winkel zwischen zwei Linien in Grad, oder einer Linie zur X-Achse.', sig: ['l1', 'l2'], p: {}, ex: 'angle(unten, links) == 90' },
};
K.METHOD_DOCS = {
  at: { d: 'Verschieben um (x, y, z) – bei Querschnitten (x, y). Mit mehreren Punkten entsteht an jedem Punkt eine Kopie: .at((8, 8), (72, 8)) oder .at(liste).', sig: ['x', 'y', 'z'], p: { x: 'in X (mm) oder erster Punkt (x, y, z)', y: 'in Y (mm) oder zweiter Punkt', z: 'in Z (mm) oder dritter Punkt' }, ex: '.at(10, 20, 0)' },
  face: { d: 'Ebene Fläche des Körpers als Koordinatensystem für .from(…): Ursprung in der Mitte der Fläche, z zeigt aus dem Material heraus. Von außen gesehen zeigt x nach rechts und y nach oben, bei waagerechten Flächen ist x die X-Richtung.', sig: ['sel', 'at'], p: { sel: '">Z" = äußerste Fläche in Richtung +Z, "<Z" = in Richtung −Z (X, Y genauso)', at: 'Punkt im Inneren der Fläche (x, y, z), statt der Auswahl' }, ex: 'hole(M6).at(10, 0).from(platte.face(">Z"))' },
  shell: { d: 'Aushöhlen: Wände der Stärke t nach innen, die Außenmaße bleiben. open nennt die offenen Seiten; ohne open entsteht ein geschlossener Hohlraum. Rundungen vor .shell ergeben auch innen Rundungen.', sig: ['t', 'open'], p: { t: 'Wandstärke (mm)', open: 'offene Seite, z. B. ">Z", oder mehrere: [">Z", "<X"]' }, ex: 'box(80, 50, 30).shell(2, open=">Z")' },
  rot: { d: 'Drehen um die X-, dann Y-, dann Z-Achse (Grad) – bei Querschnitten ein Winkel. Ohne pivot um den Ursprung des Koordinatensystems, in dem .rot steht (vor .at also um den eigenen Ursprung).', sig: ['x', 'y', 'z', 'pivot'], p: { x: 'um X (°)', y: 'um Y (°)', z: 'um Z (°)', pivot: 'Drehpunkt (x, y, z) oder ein Körper (dessen Ursprung), Standard: (0, 0, 0)' }, ex: '.rot(0, 0, 45, pivot=(40, 20, 0))' },
  mirror: { d: 'Spiegeln an der Ebene mit dieser Normalen, durch den Ursprung oder durch pivot.', sig: ['x', 'y', 'z', 'pivot'], p: { pivot: 'Punkt auf der Spiegelebene (x, y, z) oder Körper' }, ex: '.mirror(1, 0, 0, pivot=(50, 0, 0))' },
  scale: { d: 'Gleichmäßig skalieren; mit pivot um diesen Punkt.', sig: ['x', 'y', 'z', 'pivot'], p: { pivot: 'fester Punkt (x, y, z) oder Körper, Standard: Ursprung' }, ex: '.scale(2)' },
  from: { d: 'Relativ zu einem anderen Körper platzieren: übernimmt dessen Lage (alle .at/.rot/.mirror, die auf ihn angewendet wurden). Davor stehende .at/.rot wirken im Koordinatensystem des anderen Körpers. Statt eines Körpers geht auch eine Fläche oder der Name eines vorher definierten Teils.', sig: ['ref'], p: { ref: 'Körper (z. B. mit let benannt), Fläche (platte.face(">Z")) oder "Teilname"' }, ex: 'washer(M8).from(b1)' },
  join: { d: 'Verbinden: setzt die eigene Stelle auf das Ziel. Zwei Flächen liegen aneinander, Anschlussstellen (frame) übereinander. Mit einem param für turn oder slide wird die Verbindung beweglich.', sig: ['own', 'to', 'turn', 'slide', 'flip'], p: { own: 'eigene Stelle: a.kopf, Fläche oder ">Z"', to: 'Ziel: "Teil".face(">Z"), "Teil".kopf oder Körper', turn: 'Drehung um die Achse in Grad', slide: 'Verschiebung entlang der Achse (mm)', flip: 'true: umgedreht' }, ex: '.join("<Z", "Halter".face(">Z"), turn=w)' },
  bom: { d: 'Angaben für die Stückliste.', sig: ['nr', 'note'], p: { nr: 'Sachnummer', note: 'Bemerkung' }, ex: '.bom(nr="PW-0410")' },
  fillet: { d: 'Kanten runden. Ohne Auswahl alle Kanten; Auswahl: "|Z" = parallel zu Z, ">Z" = Kanten der obersten Fläche, "<Z" = der untersten (X, Y genauso); at=(x, y, z) = die Kante durch diesen Punkt. Exakte Rundungsflächen.', sig: ['r', '...'], p: { r: 'Radius (mm)', '...': 'Kantenauswahl, z. B. "|Z" oder ">Z"', at: 'Punkt auf der Kante (x, y, z)' }, ex: '.fillet(3, "|Z")' },
  chamfer: { d: 'Kanten fasen (45°). Auswahl wie bei .fillet.', sig: ['d', '...'], p: { d: 'Fasenlänge (mm)', '...': 'Kantenauswahl', at: 'Punkt auf der Kante (x, y, z)' }, ex: '.chamfer(1, ">Z")' },
  material: { d: 'Werkstoff (für Masse, Farbe, Schriftfeld).', sig: ['m'], p: { m: 'Werkstoff' }, ex: '.material("S235JR")' },
  color: { d: 'Farbe als "#rrggbb" oder Name.', sig: ['c'], p: { c: 'Farbe' }, ex: '.color("#cc3333")' },
  name: { d: 'Name des Teils.', sig: ['n'], p: { n: 'Name' }, ex: '.name("Deckel")' },
};
K.KEYWORD_DOCS = {
  param: 'param NAME = WERT in MIN..MAX   # Beschriftung – Parameter mit Schieberegler',
  let: 'let NAME = AUSDRUCK – Zwischenergebnis benennen; geht auch mitten im Ausdruck: „- let b1 = cbore(M8).at(12, 12, t)“ (dort bindet der Wert enger als + und -, sonst Klammern setzen)',
  part: 'part "Name" = KÖRPER – ein Teil des Modells (eigene Zeichnung, eigene Masse)',
  meta: 'meta titel = "…" – Angaben für das Schriftfeld (titel, sachnummer, ersteller, genehmigt, firma, status, toleranz)',
  sketch: 'let NAME = sketch { … } – Skizze: Punkte mit Startwerten, Linien, Abhängigkeiten und Maße, je eine Angabe pro Zeile; ergibt einen Querschnitt',
  section: 'section "A" = plane(y=25) – Schnitt: in der Zeichnung mit Schraffur, im 3D-Fenster einschaltbar',
  detail: 'detail "X" = area((x, y, z), d=12, scale=5) – vergrößerte Einzelheit in der Zeichnung',
  check: 'check "Name" = BEDINGUNG – warnt, wenn die Bedingung nicht (mehr) stimmt, z. B. distance(a, b) >= 2',
  fn: 'fn NAME(a, b = 2) = AUSDRUCK – eigene Funktion; mit { … } über mehrere Zeilen, die letzte Zeile ist das Ergebnis, Namen darin sind am Körper erreichbar',
  use: 'use "Dokument" as NAME – anderes Dokument aus diesem Browser: NAME(L=60) ergibt sein Teil mit anderen Parametern, part="…" wählt eines von mehreren',
  document: 'document "Name" { … } – eingebettetes Dokument für use, entsteht beim Teilen und Speichern',
  for: 'for i in 0..3: AUSDRUCK – Liste aus Wiederholungen; Körper-Listen gehen direkt mit + und -: „- (for i in 0..3: hole(5).at(10*i, 0))“',
};

// parts list: equal shapes with the same material and number share a line, standard parts come last
K.bom = function (res) {
  const rows = new Map();
  res.parts.forEach((p, i) => {
    const norm = p.leaves.length && p.leaves.every(l => l.norm && l.norm.designation === p.leaves[0].norm.designation) ? p.leaves[0].norm : null;
    const info = p.attrs.bom || {}, key = JSON.stringify([norm ? norm.designation : p.sid, p.material, info.nr || '', info.note || '']);
    if (!rows.has(key)) rows.set(key, { name: norm ? norm.designation.split(/\s+(?=ISO)/)[0] : p.name, nr: info.nr || (norm ? norm.designation.split(/\s+(?=ISO)/)[1] : ''), note: info.note || '', material: p.material || '', norm: !!norm, qty: 0, mass: null, parts: [] });
    const row = rows.get(key);
    row.qty += p.count || 1; row.parts.push(i);
    if (p.props.mass != null) row.mass = (row.mass || 0) + p.props.mass;
  });
  // "Arm unten" and "Arm oben" of the same shape are listed as "Arm"
  for (const row of rows.values()) if (!row.norm && row.parts.length > 1) {
    const w = row.parts.map(i => res.parts[i].name.split(/\s+/)); let n = 0;
    while (n < w[0].length && w.every(x => x[n] === w[0][n])) n++;
    if (n) row.name = w[0].slice(0, n).join(' ');
  }
  return [...rows.values()].sort((a, b) => a.norm - b.norm).map((x, i) => Object.assign({ pos: i + 1 }, x));
};
// documents that a script uses and does not contain itself; find(name) → source or null
const USE = /^[ \t]*use[ \t]+("[^"\n]*"|'[^'\n]*')/gm, DOCUMENT = /^[ \t]*document[ \t]+("[^"\n]*"|'[^'\n]*')[ \t]*\{/gm;
K.usedDocs = function (src, find) {
  const out = {}, scan = (text, has) => {
    const own = new Set([...has, ...[...text.matchAll(DOCUMENT)].map(m => m[1].slice(1, -1))]);
    for (const m of text.matchAll(USE)) { const n = m[1].slice(1, -1); if (own.has(n) || n in out) continue; const t = find(n); if (t == null) continue; out[n] = t; scan(t, []); }
  };
  if (/\buse\b/.test(src)) scan(src, []);
  return out;
};
// script with all used documents inside, for sharing
K.embedDocs = function (src, docs) {
  let out = src;
  for (const [n, t] of Object.entries(docs)) out += `${out.endsWith('\n') ? '' : '\n'}\ndocument ${JSON.stringify(n)} {\n${t.replace(/\s+$/, '')}\n}\n`;
  const count = a => a.body.filter(st => st.k === 'document').length;
  if (out !== src && count(parse(out)) !== count(parse(src)) + Object.keys(docs).length) throw new Error('Ein verwendetes Dokument hat Klammerfehler und lässt sich nicht einbetten');
  return out;
};
// turn or slide of a .join in the chain of an element
K.joinEdit = function (res, entry, name, value) {
  const n = entry.argNodes[name];
  if (n) return numericEdit(res, n.v, value - entry.args[name], entry.args[name]);
  return { edits: [{ s: entry.node.rp, e: entry.node.rp, text: `, ${name}=${K.formatNum(value, 3)}` }] };
};
// connect two faces: part gets .join(own face, target face). own/target: ">Z" or point on the face
K.joinFacesEdit = function (res, part, own, target, to) {
  const v = part.stmt.v, src = nodeText(res.src, v), pt = p => `(${p.map(x => K.formatNum(x, 3)).join(', ')})`, simple = ['call', 'id', 'paren'].includes(v.k);
  const face = x => typeof x === 'string' ? `face("${x}")` : `face(at=${pt(x)})`, goal = `${JSON.stringify(target.name)}.${face(to)}`;
  if (typeof own === 'string') return { edits: [{ s: v.s, e: v.s, text: simple ? '' : '(' }, { s: v.e, e: v.e, text: `${simple ? '' : ')'}.join("${own}", ${goal})` }].filter(e => e.text) };
  const vars = res.env.vars; let i = 1; while (vars.has('teil' + i)) i++;
  return { edits: [{ s: v.s, e: v.e, text: `(let teil${i} = (${src})).join(teil${i}.${face(own)}, ${goal})` }] };
};
K.createKernel = createKernel;
K.show = show;
// ── values as plain data, to send them to another thread. Bodies are reduced to their key
K.packValue = function pack(v) {
  if (v == null || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map(pack);
  if (v instanceof Solid) return { $: 'Solid', key: v.key };
  if (v instanceof Fn || v instanceof Builtin || v instanceof Module) return { $: 'Fn', name: v.name };
  if (v instanceof Tol) return { $: 'Tol', v: v.v, code: v.code, lo: v.lo, hi: v.hi };
  if (v instanceof Thread) return { $: 'Thread', name: v.name };
  if (v instanceof Profile) return { $: 'Profile', exact: v.exact, open: v.open };
  if (v instanceof SkEdge) { const { kind, a, b, c, r, s, part, name } = v; return { $: 'SkEdge', kind, a, b, c, r, s, part, name }; }
  for (const [name, C] of PLAIN) if (v instanceof C) return Object.assign({ $: name }, v);
  const o = {}; for (const k in v) o[k] = pack(v[k]);
  return o;
};
K.unpackValue = function unpack(v) {
  if (v == null || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map(unpack);
  switch (v.$) {
    case 'Solid': return new Solid(null, [], v.key);
    case 'Fn': return new Fn(v.name, [], null, null);
    case 'Tol': return new Tol(v.v, v.code, v);
    case 'Thread': return new Thread(v.name, METRIC[v.name]);
    case 'Profile': return new Profile(v.exact, v.open);
    case 'SkEdge': return new SkEdge(v.kind, v);
  }
  const o = {}; for (const k in v) if (k !== '$') o[k] = unpack(v[k]);
  const C = PLAIN.find(x => x[0] === v.$);
  return C ? Object.assign(Object.create(C[1].prototype), o) : o;
};
const PLAIN = [['Face', Face], ['Plane', Plane], ['Area', Area], ['Path3', Path3], ['SkPoint', SkPoint]];
K.SkPoint = SkPoint; K.SkEdge = SkEdge;

root.PW3D_K = K;
if (typeof module !== 'undefined' && module.exports) module.exports = K;
})(typeof globalThis !== 'undefined' ? globalThis : this);
