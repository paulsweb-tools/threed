// SPDX-License-Identifier: MPL-2.0
/*
 * Pauls 3D – sketch editor: draws the sketches of the script and changes them by small text edits.
 * The script stays the only source: every click writes points, lines, conditions or dimensions into sketch { … }.
 * create(app) → { refresh, show, hide, key }; app is the interface to the page (see index.html).
 */
(function (root) {
'use strict';
const NS = 'http://www.w3.org/2000/svg';

const TOOLS = [
  ['select', 'Auswahl (Esc): anklicken, ziehen', 'M6 3l12 9-5 1 3 6-2.5 1-3-6-4.5 3z'],
  ['line', 'Linie (L): Punkt für Punkt, Esc beendet', 'M5 19L19 5M3.5 19a1.5 1.5 0 103 0a1.5 1.5 0 10-3 0M17.5 5a1.5 1.5 0 103 0a1.5 1.5 0 10-3 0'],
  ['rect', 'Rechteck (R): zwei Ecken', 'M4 6h16v12H4z'],
  ['circle', 'Kreis (K): Mitte, dann Größe', 'M4 12a8 8 0 1016 0a8 8 0 10-16 0M12 11.5v1M11.5 12h1'],
  ['arc', 'Bogen (B): Mitte, Anfang, Ende', 'M4 18A14 14 0 0118 4M4 18h.5M18 4h.5M17 17h1'],
];
// [name, label, title, key]; what can be applied depends on the selection, see possible()
const RULES = [
  ['dim', 'Maß', 'Maß eintragen (D): Linie, zwei Punkte, Punkt und Linie, zwei Linien, Kreis oder Bogen', 'd'],
  ['horizontal', 'waagerecht', 'Waagerecht (H): Linien oder Punkte', 'h'], ['vertical', 'senkrecht', 'Senkrecht (V): Linien oder Punkte', 'v'],
  ['parallel', 'parallel', 'Parallel: mehrere Linien'], ['perpendicular', 'rechtwinklig', 'Rechtwinklig: zwei Linien'],
  ['tangent', 'tangential', 'Tangential (T): Linie und Bogen oder Kreis', 't'], ['equal', 'gleich', 'Gleich lang oder gleicher Radius'],
  ['symmetric', 'symmetrisch', 'Symmetrisch: zwei Punkte, dann Achse oder Mittelpunkt'], ['on', 'auf', 'Punkt liegt auf Linie, Kreis, Bogen oder Punkt'],
  ['fix', 'fest', 'Fest (F): Lage festhalten', 'f'], ['round', 'runden', 'Ecke runden: Punkte wählen'],
  ['aux', 'Hilfslinie', 'Hilfslinie an/aus: gehört nicht zur Kontur'], ['delete', 'löschen', 'Löschen (Entf)'],
];
const SIGN = { horizontal: ['H', 'waagerecht'], vertical: ['V', 'senkrecht'], parallel: ['∥', 'parallel'], perpendicular: ['⊥', 'rechtwinklig'], tangent: ['T', 'tangential'], equal: ['=', 'gleich'], symmetric: ['S', 'symmetrisch'], on: ['⊙', 'liegt auf'], fix: ['F', 'fest'] };

function create(app) {
  const { K, ta, el, toast } = app;
  const box = document.querySelector('#skWrap');
  const E = { visible: false, at: 0, info: null, sel: [], tool: 'select', pts: [], hover: null, mouse: null, view: { x: 0, y: 0, k: 6 }, fitted: false, input: null, live: null };
  const f3 = v => K.formatNum(v, 3), hyp = Math.hypot;

  // ───────────── frame ─────────────
  const pick = el('select', { id: 'skPick', 'aria-label': 'Skizze' });
  const state = el('span', { id: 'skState', class: 'muted', role: 'status' });
  const extrude = el('button', { onclick: addPart }, 'Extrudieren');
  const bar = el('div', { id: 'skBar' }, el('label', null, 'Skizze ', pick), el('button', { onclick: newSketch }, 'Neue Skizze'), extrude,
    el('button', { onclick: () => { fit(); draw(); } }, 'Einpassen'), state);
  const rules = el('div', { id: 'skRules' }, ...RULES.map(([n, label, title]) => el('button', { 'data-rule': n, title, onclick: () => apply(n) }, label)));
  const tools = el('div', { id: 'skTools' });
  for (const [n, title, d] of TOOLS) {
    const b = el('button', { title, 'aria-label': title, 'data-sk': n, onclick: () => setTool(n) });
    b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
    tools.append(b);
  }
  const svg = document.createElementNS(NS, 'svg');
  const field = el('div', { id: 'skField' }, tools);
  const hint = el('div', { id: 'skHint' });
  field.prepend(svg); field.append(hint);
  box.append(bar, rules, field);
  pick.onchange = () => { E.at = +pick.value; E.sel = []; E.fitted = false; setTool('select'); refresh(); };

  const X = x => field.clientWidth / 2 + (x - E.view.x) * E.view.k, Y = y => field.clientHeight / 2 - (y - E.view.y) * E.view.k;
  const world = (px, py) => [E.view.x + (px - field.clientWidth / 2) / E.view.k, E.view.y - (py - field.clientHeight / 2) / E.view.k];
  const S = (tag, a, text) => { const e = document.createElementNS(NS, tag); for (const k in a) if (a[k] != null) e.setAttribute(k, a[k]); if (text != null) e.textContent = text; return e; };

  // ───────────── sketch data ─────────────
  const P = i => E.info.points[i], nameOf = i => E.info.names[i] && E.info.names[i].name;
  const edgeKey = e => e.s + ':' + (e.part || 0);
  const same = (a, b) => a.k === b.k && a.id === b.id;
  const items = () => E.sel.map(s => s.k === 'p' ? { k: 'p', i: s.id } : s.k === 'e' ? { k: 'e', e: E.info.edges.find(e => edgeKey(e) === s.id) } : { k: 'r', r: E.info.rules.find(r => r.s === s.id) || E.info.rounds.find(r => r.node.s === s.id) }).filter(x => x.k === 'p' ? P(x.i) : x.e || x.r);
  function arcAngles(e) { const c = P(e.c); const a0 = Math.atan2(P(e.a)[1] - c[1], P(e.a)[0] - c[0]); let a1 = Math.atan2(P(e.b)[1] - c[1], P(e.b)[0] - c[0]); while (a1 <= a0 + 1e-9) a1 += 2 * Math.PI; return [a0, a1]; }
  function mid(e) { // point on an edge for labels
    if (e.kind === 'line') return [(P(e.a)[0] + P(e.b)[0]) / 2, (P(e.a)[1] + P(e.b)[1]) / 2];
    const r = E.info.radii[e.r], c = P(e.c), t = e.kind === 'circle' ? Math.PI / 4 : (arcAngles(e)[0] + arcAngles(e)[1]) / 2;
    return [c[0] + r * Math.cos(t), c[1] + r * Math.sin(t)];
  }

  function refresh() {
    if (!E.visible) return;
    const res = app.result();
    if (!res) return;
    const list = res.sketches;
    // keep the sketch by position in the list if its text position moved
    let info = list.find(x => x.s === E.at) || list[Math.min(E.index || 0, list.length - 1)] || null;
    // with contradictions keep showing the last valid shape
    const shape = info && JSON.stringify([info.names.map(n => n && n.name), info.edges.map(e => [e.kind, e.a, e.b, e.c, e.r])]);
    if (info && info.ok) E.good = { shape, points: info.points, radii: info.radii };
    else if (info && E.good && E.good.shape === shape) info = Object.assign({}, info, { points: E.good.points, radii: E.good.radii });
    pick.innerHTML = '';
    list.forEach((x, i) => pick.append(el('option', { value: x.s }, x.node.parent && x.node.parent.name || `Skizze ${i + 1}`)));
    E.info = info; E.live = null;
    if (info) { E.at = info.s; E.index = list.indexOf(info); pick.value = info.s; if (!E.fitted && info.points.length) fit(); }
    const err = info && res.errors.find(x => x.s >= info.s && x.s <= info.e);
    state.className = err ? 'bad' : info && info.dof === 0 && !info.open ? 'ok' : 'muted';
    state.textContent = !info ? (res.errors.length ? res.errors[0].msg : 'Noch keine Skizze') : err ? err.msg : [info.dof ? `${info.dof} ${info.dof === 1 ? 'Freiheitsgrad' : 'Freiheitsgrade'} offen` : info.dof === 0 ? 'vollständig bestimmt' : '', info.open].filter(Boolean).join(' · ');
    state.title = state.textContent;
    const nm = info && info.node.parent && info.node.parent.k === 'let' && info.node.parent.name;
    extrude.classList.toggle('hidden', !(info && info.ok && !info.open && nm && !new RegExp('(^|[^\\wÀ-ɏ])' + nm + '(?![\\wÀ-ɏ])').test(res.src.slice(info.e))));
    E.sel = info ? E.sel.filter(s => s.k === 'p' ? P(s.id) : s.k === 'e' ? info.edges.some(e => edgeKey(e) === s.id) : info.rules.some(r => r.s === s.id) || info.rounds.some(r => r.node.s === s.id)) : [];
    updateButtons(); draw();
  }
  function fit() {
    if (!E.info || !E.info.points.length || !field.clientWidth) return;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const add = (x, y) => { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); };
    for (const p of E.info.points) add(p[0], p[1]);
    for (const e of E.info.edges) if (e.kind !== 'line') { const c = P(e.c), r = E.info.radii[e.r]; if (e.kind === 'circle') { add(c[0] - r, c[1] - r); add(c[0] + r, c[1] + r); } else { const [a, b] = arcAngles(e); for (let i = 0; i <= 8; i++) add(c[0] + r * Math.cos(a + (b - a) * i / 8), c[1] + r * Math.sin(a + (b - a) * i / 8)); } }
    E.view.x = (x0 + x1) / 2; E.view.y = (y0 + y1) / 2;
    E.view.k = Math.max(0.05, Math.min(60, Math.min((field.clientWidth - 200) / Math.max(x1 - x0, 1), (field.clientHeight - 160) / Math.max(y1 - y0, 1))));
    E.fitted = true;
  }

  // ───────────── drawing ─────────────
  function gridStep() { const raw = 12 / E.view.k, p = 10 ** Math.floor(Math.log10(raw)); return [1, 2, 5, 10].map(m => m * p).find(s => s >= raw); }
  function edgePath(e) {
    if (e.kind === 'line') return `M${X(P(e.a)[0])} ${Y(P(e.a)[1])}L${X(P(e.b)[0])} ${Y(P(e.b)[1])}`;
    const c = P(e.c), r = E.info.radii[e.r] * E.view.k;
    if (e.kind === 'circle') return `M${X(c[0]) - r} ${Y(c[1])}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
    const [a0, a1] = arcAngles(e);
    return `M${X(P(e.a)[0])} ${Y(P(e.a)[1])}A${r} ${r} 0 ${a1 - a0 > Math.PI ? 1 : 0} 0 ${X(P(e.b)[0])} ${Y(P(e.b)[1])}`;
  }
  function loopPath(loop) {
    let d = '';
    loop.forEach((s, i) => {
      if (s.t === 'circle') { const r = s.r * E.view.k; d += `M${X(s.c[0]) - r} ${Y(s.c[1])}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`; return; }
      if (!i) d += `M${X(s.a[0])} ${Y(s.a[1])}`;
      if (s.t === 'line') { d += `L${X(s.b[0])} ${Y(s.b[1])}`; return; }
      for (const p of K.arcPoints2(s, 24).slice(1)) d += `L${X(p[0]).toFixed(2)} ${Y(p[1]).toFixed(2)}`;
    });
    return d + 'Z';
  }
  function draw() {
    if (!E.visible) return;
    svg.innerHTML = '';
    const W = field.clientWidth, H = field.clientHeight, I = E.live || E.info, keep = E.info;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    if (E.live) E.info = Object.assign({}, keep, { points: E.live.points, radii: E.live.radii, loops: E.live.loops });
    const g = gridStep(), a = world(0, H), b = world(W, 0);
    let d = '';
    for (let x = Math.ceil(a[0] / g) * g; x < b[0]; x += g) d += `M${X(x)} 0V${H}`;
    for (let y = Math.ceil(a[1] / g) * g; y < b[1]; y += g) d += `M0 ${Y(y)}H${W}`;
    svg.append(S('path', { d, class: 'g' }), S('path', { d: `M0 ${Y(0)}H${W}`, class: 'ax x' }), S('path', { d: `M${X(0)} 0V${H}`, class: 'ax y' }));
    if (I) {
      const isSel = (k, id) => E.sel.some(s => s.k === k && s.id === id), hov = (k, id) => E.hover && E.hover.k === k && E.hover.id === id;
      const full = E.info.dof === 0, loops = !E.info.open && E.info.loops;
      if (loops) svg.append(S('path', { d: loops.map(loopPath).join(''), class: 'area' + (full ? ' full' : ''), 'fill-rule': 'evenodd' }));
      for (const e of E.info.edges) {
        const id = edgeKey(e), thin = loops && !e.aux && E.info.rounds.length;
        svg.append(S('path', { d: edgePath(e), class: 'e' + (e.aux ? ' aux' : '') + (full ? ' full' : '') + (thin ? ' thin' : '') + (isSel('e', id) ? ' sel' : hov('e', id) ? ' hov' : '') }));
      }
      drawDims(isSel);
      drawSigns(isSel);
      E.info.points.forEach((p, i) => {
        const n = nameOf(i);
        svg.append(S('circle', { cx: X(p[0]), cy: Y(p[1]), r: isSel('p', i) || hov('p', i) ? 6 : 4, class: 'p' + (isSel('p', i) ? ' sel' : hov('p', i) ? ' hov' : '') }));
        if (n) svg.append(S('text', { x: X(p[0]) + 8, y: Y(p[1]) + 15, class: 'n' }, n));
      });
    }
    drawPreview();
    E.info = keep;
  }
  function labelBox(x, y, text, id, cls, title) {
    const w = text.length * 7 + 10, g = S('g', { class: 'lab ' + cls, 'data-r': id });
    if (title) g.append(S('title', {}, title));
    g.append(S('rect', { x: x - w / 2, y: y - 9, width: w, height: 18, rx: 4 }), S('text', { x, y: y + 4, 'text-anchor': 'middle' }, text));
    svg.append(g);
  }
  function dimText(r) { const t = app.text().slice(r.valueNode.s, r.valueNode.e), v = f3(r.value).replace('.', ','); return /^-?[\d.]+$/.test(t) ? v : `${t} = ${v}`; }
  function drawDims(isSel) {
    const bad = r => E.info.conflicts.length && E.info.conflicts.some(t => E.info.rules[t - 1] === r);
    const cls = r => 'dim' + (isSel('r', r.s) ? ' sel' : '') + (bad(r) ? ' bad' : '');
    const line = (d, r) => svg.append(S('path', { d, class: 'dl ' + cls(r) }));
    let n = 0;
    for (const r of E.info.rules) {
      if (!r.valueNode) continue;
      const [a, b] = r.refs, off = 26 + (n++ % 3) * 6;
      if (r.what.startsWith('distance') || r.what === 'length') {
        let p, q;
        const ends = v => Array.isArray(v) ? [v[0].i, v[1].i] : [v.a, v.b];
        if (r.what === 'length') [p, q] = ends(a).map(P);
        else if (a instanceof K.SkPoint && b instanceof K.SkPoint) { p = P(a.i); q = P(b.i); }
        else { // point and line: foot of the perpendicular
          const pt = a instanceof K.SkPoint ? a : b instanceof K.SkPoint ? b : null, l = ends(pt === a ? b : pt ? a : b).map(P);
          p = pt ? P(pt.i) : P(ends(a)[0]);
          const u = [l[1][0] - l[0][0], l[1][1] - l[0][1]], t = ((p[0] - l[0][0]) * u[0] + (p[1] - l[0][1]) * u[1]) / (u[0] ** 2 + u[1] ** 2 || 1);
          q = [l[0][0] + u[0] * t, l[0][1] + u[1] * t];
          line(`M${X(p[0])} ${Y(p[1])}L${X(q[0])} ${Y(q[1])}`, r);
          labelBox((X(p[0]) + X(q[0])) / 2, (Y(p[1]) + Y(q[1])) / 2, dimText(r), r.s, cls(r));
          continue;
        }
        const A = [X(p[0]), Y(p[1])], B = [X(q[0]), Y(q[1])];
        let nrm; // offset direction, away from the middle of the sketch
        if (r.what.endsWith(' x')) nrm = [0, 1]; else if (r.what.endsWith(' y')) nrm = [1, 0]; else { const L = hyp(B[0] - A[0], B[1] - A[1]) || 1; nrm = [-(B[1] - A[1]) / L, (B[0] - A[0]) / L]; }
        const C = centre(), m = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2];
        if ((m[0] - C[0]) * nrm[0] + (m[1] - C[1]) * nrm[1] < 0) nrm = nrm.map(v => -v);
        const at = Math.max(A[0] * nrm[0] + A[1] * nrm[1], B[0] * nrm[0] + B[1] * nrm[1]) + off;
        const to = Q => { const k = at - (Q[0] * nrm[0] + Q[1] * nrm[1]); return [Q[0] + nrm[0] * k, Q[1] + nrm[1] * k]; };
        const A2 = to(A), B2 = to(B);
        line(`M${A}L${A2}M${B}L${B2}M${A2}L${B2}`, r);
        labelBox((A2[0] + B2[0]) / 2, (A2[1] + B2[1]) / 2, dimText(r), r.s, cls(r));
      } else if (r.what === 'radius' || r.what === 'diameter') {
        const e = a, c = P(e.c), R = E.info.radii[e.r], t = e.kind === 'circle' ? 0.6 : (arcAngles(e)[0] + arcAngles(e)[1]) / 2, k = R + 22 / E.view.k;
        line(`M${X(c[0])} ${Y(c[1])}L${X(c[0] + k * Math.cos(t))} ${Y(c[1] + k * Math.sin(t))}`, r);
        labelBox(X(c[0] + k * Math.cos(t)), Y(c[1] + k * Math.sin(t)), (r.what === 'radius' ? 'R ' : 'Ø ') + dimText(r), r.s, cls(r));
      } else if (r.what === 'angle') {
        const m1 = refMid(a), m2 = b ? refMid(b) : m1, l1 = refEnds(a), l2 = b ? refEnds(b) : null, c = l2 && l1.find(i => l2.includes(i));
        let x = (X(m1[0]) + X(m2[0])) / 2, y = (Y(m1[1]) + Y(m2[1])) / 2;
        if (c != null) { // on an arc around the common point
          const V = [X(P(c)[0]), Y(P(c)[1])], dir = l => { const o = P(l.find(i => i !== c)); return Math.atan2(Y(o[1]) - V[1], X(o[0]) - V[0]); };
          let t0 = dir(l1), t1 = dir(l2); while (t1 - t0 > Math.PI) t1 -= 2 * Math.PI; while (t1 - t0 < -Math.PI) t1 += 2 * Math.PI;
          const q = t => [V[0] + 46 * Math.cos(t), V[1] + 46 * Math.sin(t)];
          line(`M${q(t0)}A46 46 0 0 ${t1 > t0 ? 1 : 0} ${q(t1)}`, r); [x, y] = q((t0 + t1) / 2);
        }
        labelBox(x, y, dimText(r) + '°', r.s, cls(r));
      }
    }
    for (const rd of E.info.rounds) {
      const p = P(rd.i), C = centre(), dx = X(p[0]) - C[0], dy = Y(p[1]) - C[1], L = hyp(dx, dy) || 1;
      labelBox(X(p[0]) + dx / L * 24, Y(p[1]) + dy / L * 24, 'R ' + app.text().slice(rd.rNode.s, rd.rNode.e), rd.node.s, 'dim' + (isSel('r', rd.node.s) ? ' sel' : ''));
    }
  }
  const refEnds = v => v instanceof K.SkPoint ? [v.i] : Array.isArray(v) ? [v[0].i, v[1].i] : v.kind === 'line' ? [v.a, v.b] : [v.c];
  function refMid(v) { if (v instanceof K.SkEdge) return mid(v); const q = refEnds(v).map(P); return [(q[0][0] + q[q.length - 1][0]) / 2, (q[0][1] + q[q.length - 1][1]) / 2]; }
  function centre() { const n = E.info.points.length || 1, s = E.info.points.reduce((a, p) => [a[0] + p[0], a[1] + p[1]], [0, 0]); return [X(s[0] / n), Y(s[1] / n)]; }
  function drawSigns(isSel) {
    const used = new Map(); // several signs at one place stand side by side
    E.info.rules.forEach((r, i) => {
      if (r.valueNode || !SIGN[r.what]) return;
      const refs = r.what === 'symmetric' ? r.refs.slice(0, 2) : r.what === 'on' ? r.refs.slice(0, 1) : r.what === 'tangent' ? r.refs.slice(1) : r.refs;
      const spots = r.what !== 'tangent' && refs.length > 1 && refs.every(v => v instanceof K.SkPoint) && r.what !== 'symmetric' && r.what !== 'fix' ? [refs.map(v => P(v.i)).reduce((a, p, _, l) => [a[0] + p[0] / l.length, a[1] + p[1] / l.length], [0, 0])] : refs.map(refMid);
      for (const q of spots) {
        const key = q.map(v => v.toFixed(2)).join(), k = used.get(key) || 0; used.set(key, k + 1);
        labelBox(X(q[0]) + 14 + k * 20, Y(q[1]) - 14, SIGN[r.what][0], r.s, 'sg' + (isSel('r', r.s) ? ' sel' : '') + (E.info.conflicts.includes(i + 1) ? ' bad' : ''), SIGN[r.what][1]);
      }
    });
  }
  function drawPreview() {
    const m = E.mouse; if (!m || E.tool === 'select') return;
    const q = E.pts, add = d => svg.append(S('path', { d, class: 'pre' })), Q = p => `${X(p.x)} ${Y(p.y)}`;
    svg.append(S('circle', { cx: X(m.x), cy: Y(m.y), r: m.i != null || m.first ? 7 : 3, class: 'pre' }));
    if (!q.length) return;
    if (E.tool === 'line') { add(`M${Q(q[q.length - 1])}L${Q(m)}`); if (m.align) svg.append(S('text', { x: X(m.x) + 10, y: Y(m.y) - 10, class: 'n' }, SIGN[m.align][1])); }
    if (E.tool === 'rect') add(`M${Q(q[0])}H${X(m.x)}V${Y(m.y)}H${X(q[0].x)}Z`);
    if (E.tool === 'circle') { const r = hyp(m.x - q[0].x, m.y - q[0].y) * E.view.k; add(`M${X(q[0].x) - r} ${Y(q[0].y)}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`); }
    if (E.tool === 'arc') {
      if (q.length === 1) return add(`M${Q(q[0])}L${Q(m)}`);
      const r = hyp(q[1].x - q[0].x, q[1].y - q[0].y), a0 = Math.atan2(q[1].y - q[0].y, q[1].x - q[0].x), t = E.turn || 0;
      let d = `M${Q(q[1])}`; for (let i = 1; i <= 40; i++) d += `L${X(q[0].x + r * Math.cos(a0 + t * i / 40))} ${Y(q[0].y + r * Math.sin(a0 + t * i / 40))}`;
      add(d + `M${Q(q[0])}L${Q(m)}`);
    }
  }

  // ───────────── picking ─────────────
  function distEdge(e, x, y) { // px
    if (e.kind === 'line') {
      const a = [X(P(e.a)[0]), Y(P(e.a)[1])], b = [X(P(e.b)[0]), Y(P(e.b)[1])], u = [b[0] - a[0], b[1] - a[1]], t = Math.max(0, Math.min(1, ((x - a[0]) * u[0] + (y - a[1]) * u[1]) / (u[0] ** 2 + u[1] ** 2 || 1)));
      return hyp(x - a[0] - u[0] * t, y - a[1] - u[1] * t);
    }
    const c = P(e.c), dx = x - X(c[0]), dy = Y(c[1]) - y;
    if (e.kind === 'arc') { const [a0, a1] = arcAngles(e); let t = Math.atan2(dy, dx); while (t < a0) t += 2 * Math.PI; if (t > a1) return Infinity; }
    return Math.abs(hyp(dx, dy) - E.info.radii[e.r] * E.view.k);
  }
  function pickAt(x, y, points) {
    if (!E.info) return null;
    let best = null, bd = 11;
    E.info.points.forEach((p, i) => { const d = hyp(x - X(p[0]), y - Y(p[1])); if (d < bd) { bd = d; best = { k: 'p', id: i }; } });
    if (best || points) return best;
    bd = 8;
    for (const e of E.info.edges) { const d = distEdge(e, x, y); if (d < bd) { bd = d; best = { k: 'e', id: edgeKey(e) }; } }
    return best;
  }
  // target of a click with a drawing tool: existing point, aligned position or grid
  function target(x, y, ev) {
    const h = pickAt(x, y, true);
    if (h) return { x: P(h.id)[0], y: P(h.id)[1], i: h.id };
    const first = E.pts[0];
    if (first && first.i == null && E.tool === 'line' && E.pts.length > 2 && hyp(x - X(first.x), y - Y(first.y)) < 11) return Object.assign({}, first, { first: true });
    const w = world(x, y), g = ev && ev.shiftKey ? gridStep() / 10 : gridStep() / 2;
    const t = { x: Math.round(w[0] / g) * g, y: Math.round(w[1] / g) * g };
    const last = E.pts[E.pts.length - 1];
    if (E.tool === 'line' && last) {
      const dx = Math.abs(w[0] - last.x), dy = Math.abs(w[1] - last.y);
      if (dy < dx * 0.05) { t.y = last.y; t.align = 'horizontal'; } else if (dx < dy * 0.05) { t.x = last.x; t.align = 'vertical'; }
    }
    return t;
  }

  // ───────────── script edits ─────────────
  function names() { // names that are taken
    const res = app.result(), used = new Set([...K.SKETCH_FNS, ...Object.keys(K.DOCS), ...(res && res.env ? res.env.vars.keys() : [])]);
    for (const st of E.info.node.body) if (st.name) used.add(st.name);
    return { point: () => take(used, i => i < 26 ? String.fromCharCode(65 + i) : 'P' + (i - 25)), edge: kind => take(used, i => ({ line: 'l', arc: 'b', circle: 'k' })[kind] + (i + 1)) };
  }
  function take(used, make) { for (let i = 0; ; i++) { const n = make(i); if (!used.has(n)) { used.add(n); return n; } } }
  const lineEnd = p => { const t = app.text(), m = /^[ \t]*(#|\/\/)[^\n]*/.exec(t.slice(p)); return m ? p + m[0].length : p; };
  // new entries: points after the last point, lines after the last line, conditions at the end
  function insert(add, more) {
    const t = app.text(), I = E.info, body = I.node.body, last = f => body.filter(f).reduce((m, st) => Math.max(m, lineEnd(st.e)), I.lb + 1);
    const isPoint = st => I.names.some(n => n && n.stmt && n.stmt.s === st.s), isEdge = st => I.edges.some(e => e.s >= st.s && e.e <= st.e);
    const pp = last(isPoint), pe = Math.max(pp, last(isEdge)), pr = Math.max(pe, last(() => true));
    const first = body.length ? body[0].s : -1, ls = first < 0 ? -1 : t.lastIndexOf('\n', first - 1) + 1;
    const ind = first >= 0 && /^[ \t]*$/.test(t.slice(ls, first)) && t.slice(ls, first) || '  ';
    const text = new Map();
    for (const [pos, list] of [[pp, add.points], [pe, add.edges], [pr, add.rules]]) for (const l of list || []) text.set(pos, (text.get(pos) || '') + '\n' + ind + l);
    const edits = [...text].map(([s, x]) => ({ s, e: s, text: x }));
    if (text.has(pr) && !t.slice(pr, I.rb).includes('\n')) edits.find(e => e.s === pr).text += '\n';
    else if (!body.length && !t.slice(I.lb, I.rb).includes('\n')) edits[edits.length - 1].text += '\n';
    commit(edits.concat(more || []));
  }
  function commit(edits) { app.applyEdits(edits); }
  const whole = st => { // a statement with its line, or only itself if others stand beside it
    const t = app.text(), ls = t.lastIndexOf('\n', st.s - 1), end = lineEnd(st.e);
    if (/^\s*$/.test(t.slice(ls + 1, st.s)) && (t[end] === '\n' || end >= t.length)) return { s: Math.max(0, ls), e: end, text: '' };
    const m = /^[ \t]*;[ \t]*/.exec(t.slice(st.e)); return { s: st.s, e: st.e + (m ? m[0].length : 0), text: '' };
  };
  const pt = i => nameOf(i);
  // how a line, arc or circle is written in a condition; names it if necessary (edits)
  function ref(e, nm, edits) {
    if (e.kind === 'line' && (!e.name || e.part || E.info.edges.some(x => x !== e && x.s === e.s))) return `(${pt(e.a)}, ${pt(e.b)})`;
    if (e.name) return e.name;
    if (e.given) return e.given;
    e.given = nm.edge(e.kind);
    edits.push({ s: e.s, e: e.s, text: e.given + ' = ' });
    return e.given;
  }

  // ───────────── conditions ─────────────
  function sorted() { const it = items(); return { P: it.filter(x => x.k === 'p').map(x => x.i), L: it.filter(x => x.e && x.e.kind === 'line').map(x => x.e), R: it.filter(x => x.e && x.e.kind !== 'line').map(x => x.e), r: it.filter(x => x.k === 'r').map(x => x.r), n: it.length }; }
  function possible(name) {
    if (!E.info) return false;
    const { P: p, L, R, r, n } = sorted(), only = c => c === n && n > 0;
    switch (name) {
      case 'dim': return !!dimFor() || (n === 1 && r.length === 1 && !!(r[0].valueNode || r[0].rNode));
      case 'horizontal': case 'vertical': return only(L.length) || (only(p.length) && n > 1);
      case 'parallel': return only(L.length) && n > 1;
      case 'perpendicular': return only(L.length) && n === 2;
      case 'tangent': return only(L.length + R.length) && n === 2 && R.length > 0;
      case 'equal': return n > 1 && (only(L.length) || only(R.length));
      case 'symmetric': return (p.length === 2 && L.length === 1 && n === 3) || (p.length === 3 && n === 3);
      case 'on': return n === 2 && p.length >= 1 && !r.length;
      case 'fix': return only(p.length + L.length);
      case 'round': return only(p.length);
      case 'aux': return only(L.length + R.length);
      case 'delete': return n > 0;
    }
    return false;
  }
  function updateButtons() { rules.querySelectorAll('button').forEach(b => { b.disabled = !possible(b.dataset.rule); }); tools.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.sk === E.tool)); }
  async function apply(name) {
    if (!possible(name)) return;
    await app.settled();
    if (!possible(name)) return;
    const { P: p, L, R, r } = sorted(), nm = names(), edits = [], order = items();
    const refs = list => list.map(x => x.k === 'p' ? pt(x.i) : ref(x.e, nm, edits));
    if (name === 'dim') { if (r.length) return editValue(r[0]); return askDim(); }
    if (name === 'delete') return remove();
    if (name === 'aux') return toggleAux(L.concat(R));
    if (name === 'round') return ask(X(P(p[0])[0]), Y(P(p[0])[1]), '5', v => { E.sel = []; insert({ rules: [`round(${p.map(pt).join(', ')}, ${v})`] }); });
    const args = name === 'symmetric' || name === 'on' ? refs(order.filter(x => x.k === 'p').concat(order.filter(x => x.k !== 'p'))) : refs(order);
    E.sel = [];
    insert({ rules: [`${name}(${args.join(', ')})`] }, edits);
  }
  // dimension that fits the selection: [{ label, make(edits) → text, value, at }]
  function dimFor() {
    const { P: p, L, R, n } = sorted(), d = (a, b) => hyp(P(a)[0] - P(b)[0], P(a)[1] - P(b)[1]);
    const one = (label, make, value, at) => ({ label, make, value, at });
    if (n === 1 && L.length) return [one('Länge', re => `length(${re(L[0])})`, d(L[0].a, L[0].b), mid(L[0]))];
    if (n === 1 && R.length) { const e = R[0], r = E.info.radii[e.r]; return e.kind === 'circle' ? [one('Durchmesser', re => `diameter(${re(e)})`, 2 * r, mid(e))] : [one('Radius', re => `radius(${re(e)})`, r, mid(e))]; }
    if (n === 2 && p.length === 2) {
      const [a, b] = p, at = [(P(a)[0] + P(b)[0]) / 2, (P(a)[1] + P(b)[1]) / 2], dx = Math.abs(P(a)[0] - P(b)[0]), dy = Math.abs(P(a)[1] - P(b)[1]);
      const out = [one('direkt', () => `distance(${pt(a)}, ${pt(b)})`, d(a, b), at)];
      if (dx > 1e-3 && dy > 1e-3) out.push(one('waagerecht', () => `distance(${pt(a)}, ${pt(b)}, "x")`, dx, at), one('senkrecht', () => `distance(${pt(a)}, ${pt(b)}, "y")`, dy, at));
      return out;
    }
    const off = (q, l) => { const a = P(l.a), b = P(l.b), len = hyp(b[0] - a[0], b[1] - a[1]) || 1; return Math.abs((b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0])) / len; };
    if (n === 2 && p.length === 1 && L.length === 1) return p[0] === L[0].a || p[0] === L[0].b ? null : [one('Abstand', re => `distance(${pt(p[0])}, ${re(L[0])})`, off(P(p[0]), L[0]), P(p[0]))];
    if (n === 2 && L.length === 2) {
      const [l, m] = L, at = [(mid(l)[0] + mid(m)[0]) / 2, (mid(l)[1] + mid(m)[1]) / 2], c = [l.a, l.b].find(i => i === m.a || i === m.b);
      const dir = (e, from) => { const [a, b] = from != null && e.b === from ? [e.b, e.a] : [e.a, e.b]; return Math.atan2(P(b)[1] - P(a)[1], P(b)[0] - P(a)[0]); };
      let w = Math.abs(dir(m, c) - dir(l, c)) * 180 / Math.PI; if (w > 180) w = 360 - w;
      if (Math.min(w, 180 - w) < 0.01) return [one('Abstand', re => `distance(${re(l)}, ${re(m)})`, off(P(l.a), m), at)];
      return [one('Winkel °', re => `angle(${re(l)}, ${re(m)})`, w, at)];
    }
    return null;
  }
  function askDim() {
    const list = dimFor(); if (!list) return;
    const at = list[0].at;
    ask(X(at[0]), Y(at[1]), f3(+list[0].value.toFixed(2)), (v, k) => {
      const edits = [], nm = names(), text = list[k].make(e => ref(e, nm, edits));
      E.sel = [];
      insert({ rules: [`${text} == ${v}`] }, edits);
    }, list);
  }
  function editValue(r) {
    const n = r.valueNode || r.rNode, lab = [...svg.querySelectorAll('.lab')].find(g => +g.dataset.r === (r.node ? r.node.s : r.s)), b = lab ? lab.querySelector('rect') : null;
    ask(b ? +b.getAttribute('x') + b.getAttribute('width') / 2 : 200, b ? +b.getAttribute('y') + 9 : 100, app.text().slice(n.s, n.e), v => commit([{ s: n.s, e: n.e, text: v }]));
  }
  // small input at a place of the sketch; several kinds can be offered
  function ask(x, y, value, done, kinds) {
    closeAsk();
    const inp = el('input', { type: 'text', value, 'aria-label': 'Wert', spellcheck: 'false' });
    const sel = kinds && kinds.length > 1 ? el('select', { 'aria-label': 'Richtung' }, ...kinds.map((k, i) => el('option', { value: i }, k.label))) : null;
    if (sel) sel.onchange = () => { inp.value = f3(+kinds[sel.value].value.toFixed(2)); inp.focus(); inp.select(); };
    const src = app.text();
    const ok = () => {
      let v = inp.value.trim(); if (/^\d+,\d+$/.test(v)) v = v.replace(',', '.');
      closeAsk();
      if (!v) return;
      if (app.text() !== src) return toast('Das Skript wurde inzwischen geändert – bitte noch einmal');
      done(v, sel ? +sel.value : 0);
    };
    const f = el('div', { class: 'ask' }, sel || (kinds ? el('span', null, kinds[0].label) : null), inp, el('button', { onclick: ok }, 'OK'));
    f.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); ok(); } else if (e.key === 'Escape') closeAsk(); });
    f.addEventListener('pointerdown', e => e.stopPropagation());
    f.style.left = Math.max(60, Math.min(field.clientWidth - 230, x - 60)) + 'px'; f.style.top = Math.max(4, Math.min(field.clientHeight - 44, y - 16)) + 'px';
    field.append(f); E.input = f; inp.focus(); inp.select();
  }
  function closeAsk() { if (E.input) { E.input.remove(); E.input = null; } }

  function toggleAux(list) {
    const t = app.text(), edits = [], on = !list.every(e => e.aux), done = new Set();
    for (const e of list) {
      if (e.aux === on || done.has(e.s)) continue;
      done.add(e.s);
      const a = e.node.args.find(x => x.name === 'aux');
      if (on) edits.push(a ? { s: a.v.s, e: a.v.e, text: 'true' } : { s: e.node.rp, e: e.node.rp, text: ', aux=true' });
      else if (a) { const s = t.lastIndexOf(',', a.s); edits.push({ s, e: a.e, text: '' }); }
    }
    E.sel = [];
    commit(edits);
  }
  function remove() {
    const it = items(), I = E.info, pts = new Set(it.filter(x => x.k === 'p').map(x => x.i)), body = I.node.body;
    const edges = new Set(it.filter(x => x.e).map(x => x.e)), kill = new Set(), edits = [];
    for (const e of I.edges) if ([e.a, e.b, e.c].some(i => pts.has(i))) edges.add(e);
    const stmt = n => body.find(s => n.s >= s.s && n.e <= s.e);
    for (const x of it) if (x.k === 'r') kill.add(stmt(x.r.node));
    for (const i of pts) if (I.names[i]) kill.add(stmt(I.names[i].stmt));
    // of line(A, B, C, …) the other lines stay
    for (const s of new Set([...edges].map(e => e.s))) {
      const all = I.edges.filter(e => e.s === s), left = all.filter(e => !edges.has(e));
      if (!left.length) { kill.add(stmt(all[0])); continue; }
      const runs = []; for (const e of left) { const r = runs[runs.length - 1]; if (r && r[r.length - 1].part === e.part - 1) r.push(e); else runs.push([e]); }
      const st = stmt(all[0]);
      edits.push({ s: st.s, e: st.e, text: runs.map(r => `line(${[pt(r[0].a), ...r.map(e => pt(e.b))].join(', ')}${r[0].aux ? ', aux=true' : ''})`).join('; ') });
    }
    // conditions on something that is gone
    const gone = v => v instanceof K.SkPoint ? pts.has(v.i) : Array.isArray(v) ? v.some(gone) : v instanceof K.SkEdge ? [...edges].some(e => e.s === v.s && (e.part || 0) === (v.part || 0)) : false;
    for (const r of I.rules) {
      const st = stmt(r.node); if (kill.has(st) || !r.refs.some(gone)) continue;
      const rest = r.node.args && ['fix', 'horizontal', 'vertical'].includes(r.what) && (r.what === 'fix' || r.refs.every(v => !(v instanceof K.SkPoint))) ? r.node.args.filter((_, i) => !gone(r.refs[i])) : [];
      if (rest.length) edits.push({ s: r.node.lp + 1, e: r.node.rp, text: rest.map(a => app.text().slice(a.s, a.e)).join(', ') }); else kill.add(st);
    }
    for (const rd of I.rounds) if (pts.has(rd.i)) kill.add(stmt(rd.node));
    for (const st of kill) if (st) edits.push(whole(st));
    E.sel = [];
    commit(edits);
  }

  // ───────────── drawing tools ─────────────
  const HINT = { select: 'Anklicken wählt aus (mehrere nacheinander) · Punkte und Linien ziehen · Maß anklicken ändert den Wert · Rad zoomt',
    line: 'Punkt für Punkt klicken · auf den Anfang klicken schließt die Kontur · Esc beendet', rect: 'Zwei gegenüberliegende Ecken klicken', circle: 'Mitte klicken, dann einen Punkt auf dem Kreis', arc: 'Mitte, Anfang und Ende klicken – der Bogen folgt der Maus' };
  function setTool(t) { E.tool = t; E.pts = []; E.turn = 0; E.hover = null; closeAsk(); if (t !== 'select') E.sel = []; hint.textContent = HINT[t]; field.classList.toggle('drawing', t !== 'select'); updateButtons(); draw(); }
  let busy = false;
  async function clickTool(m) {
    if (busy) return; busy = true;
    try {
      await app.settled();
      if (!E.info) { if (app.result().errors.length) return toast('Erst den Fehler im Skript beheben'); await newSketch(); }
      if (!E.info) return;
      const nm = names(), points = [];
      // name of a clicked point; new ones are written to the script
      const use = p => { if (p.i != null) return pt(p.i); if (p.name) return p.name; p.name = nm.point(); points.push(`${p.name} = (${f3(p.x)}, ${f3(p.y)})`); return p.name; };
      const q = E.pts, last = q[q.length - 1];
      if (last && hyp(m.x - last.x, m.y - last.y) < 1e-9) return;
      if (E.tool === 'line') {
        if (!last) { q.push(m); return; }
        const a = use(last), b = m.first ? use(q[0]) : use(m), n = nm.edge('line');
        const rules = m.align && m.i == null && !m.first ? [`${m.align}(${n})`] : [];
        if (q.length > 1 && b === use(q[0])) q.length = 0; else q.push(m); // closed: next click starts a new line
        insert({ points, edges: [`${n} = line(${a}, ${b})`], rules });
      } else if (E.tool === 'rect') {
        if (!last) { q.push(m); return; }
        if (Math.abs(m.x - last.x) < 1e-9 || Math.abs(m.y - last.y) < 1e-9) return;
        const c = [last, { x: m.x, y: last.y }, m, { x: last.x, y: m.y }].map(use), l = [0, 1, 2, 3].map(() => nm.edge('line'));
        q.length = 0;
        insert({ points, edges: l.map((n, i) => `${n} = line(${c[i]}, ${c[(i + 1) % 4]})`), rules: [`horizontal(${l[0]}, ${l[2]})`, `vertical(${l[1]}, ${l[3]})`] });
      } else if (E.tool === 'circle') {
        if (!last) { q.push(m); return; }
        const c = use(last); q.length = 0;
        insert({ points, edges: [`${nm.edge('circle')} = circle(${c}, ${f3(2 * hyp(m.x - last.x, m.y - last.y))})`] });
      } else if (E.tool === 'arc') {
        if (q.length < 2) { q.push(m); E.turn = 0; return; }
        const r = hyp(q[1].x - q[0].x, q[1].y - q[0].y), t = Math.atan2(m.y - q[0].y, m.x - q[0].x), left = E.turn >= 0;
        const end = m.i != null ? m : { x: q[0].x + r * Math.cos(t), y: q[0].y + r * Math.sin(t) }, [c, a, b] = [q[0], q[1], end].map(use);
        q.length = 0; E.turn = 0;
        insert({ points, edges: [`${nm.edge('arc')} = arc(${c}, ${left ? `${a}, ${b}` : `${b}, ${a}`})`] });
      }
    } finally { busy = false; draw(); }
  }
  async function newSketch() {
    const t = app.text(), res = app.result(), used = new Set(res && res.env ? res.env.vars.keys() : []);
    let i = 1; while (used.has('skizze' + i)) i++;
    const pre = !t || t.endsWith('\n') ? '' : '\n', s = t.length + pre.length;
    E.at = s + `let skizze${i} = `.length; E.index = res ? res.sketches.length : 0; E.info = null; E.sel = []; E.fitted = true; E.view = { x: 20, y: 15, k: 8 };
    commit([{ s: t.length, e: t.length, text: `${pre}let skizze${i} = sketch {\n}\n` }]);
    await app.settled();
    setTool(E.tool === 'select' ? 'line' : E.tool);
  }
  async function addPart() {
    await app.settled();
    const st = E.info && E.info.node.parent; if (!st || !st.name) return;
    const t = app.text(), have = new Set(app.result().parts.map(p => p.name)); let i = 1; while (have.has('Teil ' + i)) i++;
    ask(200, 20, '10', v => { commit([{ s: t.length, e: t.length, text: `${t.endsWith('\n') ? '' : '\n'}part "Teil ${i}" = extrude(${st.name}, ${v})\n` }]); toast('Teil eingefügt – im Reiter Modell zu sehen'); }, [{ label: 'Höhe' }]);
  }

  // ───────────── dragging ─────────────
  // While dragging, only the sketch is solved. The dragged points are held at the mouse if the conditions allow it.
  // At the end the solved positions become the new starting values in the script.
  const literal = n => n.k === 'num' || (n.k === 'un' && n.op === '-' && n.a.k === 'num');
  function moved(info, points, radii, src) { // edits for the literal coordinates
    const edits = [], num = n => n.k === 'num' ? n.v : -n.a.v;
    info.names.forEach((n, i) => { const v = n && n.stmt.v; if (!v || v.k !== 'vec' || v.items.length !== 2) return; v.items.forEach((c, k) => { if (literal(c) && Math.abs(num(c) - points[i][k]) > 6e-4) edits.push({ s: c.s, e: c.e, text: f3(points[i][k]) }); }); });
    for (const e of info.edges) if (e.kind === 'circle' && e.dNode.k === 'num' && Math.abs(e.dNode.v - 2 * radii[e.r]) > 6e-4) edits.push({ s: e.dNode.s, e: e.dNode.e, text: f3(2 * radii[e.r]) });
    return K.applyEdits(src, edits);
  }
  let drag = null;
  function dragTo(d, w) {
    const pts = d.info.points.map(p => p.slice()), radii = d.info.radii.slice(), hold = [];
    if (d.circle) radii[d.circle.r] = Math.max(0.1, snap(hyp(w[0] - P(d.circle.c)[0], w[1] - P(d.circle.c)[1])));
    else for (const i of d.points) { pts[i] = d.points.length === 1 ? [snap(w[0]), snap(w[1])] : [pts[i][0] + snap(w[0] - d.w0[0]), pts[i][1] + snap(w[1] - d.w0[1])]; hold.push(i); }
    d.want = { src: moved(d.info, pts, radii, d.src), hold };
    if (!d.running) solveDrag(d);
  }
  const snap = v => { const g = gridStep() / 10; return Math.round(v / g) * g; };
  async function solveDrag(d) {
    d.running = true;
    while (d.want) {
      const want = d.want; d.want = null;
      try {
        const r = await app.runSketch(want.src, d.info.s, want.hold), s = r.sketches.find(x => x.s === d.info.s);
        if (s && s.ok) { d.last = s; if (drag === d) { E.live = s; draw(); } }
      } catch (e) { /* keep the last position */ }
    }
    d.running = false;
    if (d.done) d.done();
  }
  async function endDrag(d) {
    if (d.running) await new Promise(r => { d.done = r; });
    if (d.last && app.text() === d.src) { const t = moved(d.info, d.last.points, d.last.radii, d.src); if (t !== d.src) app.setSource(t); else { E.live = null; draw(); } } else { E.live = null; draw(); }
  }

  // ───────────── pointer ─────────────
  const local = e => { const r = field.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const down = new Map();
  let press = null;
  svg.addEventListener('contextmenu', e => e.preventDefault());
  svg.addEventListener('pointerdown', e => {
    const [x, y] = local(e);
    svg.setPointerCapture(e.pointerId); down.set(e.pointerId, [x, y]); closeAsk();
    if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
    if (down.size === 2) { const [a, b] = [...down.values()]; press = { pinch: hyp(a[0] - b[0], a[1] - b[1]), k: E.view.k }; drag = null; return; }
    const lab = e.target.closest && e.target.closest('.lab');
    press = { x, y, vx: E.view.x, vy: E.view.y, button: e.button, hit: E.tool === 'select' && e.button === 0 ? lab ? { k: 'r', id: +lab.dataset.r } : pickAt(x, y) : null, label: !!lab };
  });
  svg.addEventListener('pointermove', e => {
    const [x, y] = local(e);
    if (down.has(e.pointerId)) down.set(e.pointerId, [x, y]);
    if (press && press.pinch) { if (down.size === 2) { const [a, b] = [...down.values()]; E.view.k = clampK(press.k * hyp(a[0] - b[0], a[1] - b[1]) / press.pinch); draw(); } return; }
    if (press && !press.moved && hyp(x - press.x, y - press.y) > 4) {
      press.moved = true;
      const h = press.hit;
      if (h && h.k !== 'r' && app.isSettled() && E.info.dof !== 0 && E.info.ok) {
        const ed = h.k === 'e' && E.info.edges.find(q => edgeKey(q) === h.id);
        drag = { info: E.info, src: app.text(), w0: world(press.x, press.y), points: h.k === 'p' ? [h.id] : ed.kind === 'line' ? [ed.a, ed.b] : [ed.c, ed.a, ed.b].filter(i => i != null), circle: ed && ed.kind === 'circle' ? ed : null };
      } else if (h && h.k !== 'r' && E.info.dof === 0) toast('Die Skizze ist vollständig bestimmt – zum Ändern ein Maß anklicken');
    }
    if (press && press.moved) {
      if (drag) dragTo(drag, world(x, y));
      else if (!press.hit) { E.view.x = press.vx - (x - press.x) / E.view.k; E.view.y = press.vy + (y - press.y) / E.view.k; draw(); }
      return;
    }
    if (E.tool === 'select') { const h = pickAt(x, y); if (JSON.stringify(h) !== JSON.stringify(E.hover)) { E.hover = h; draw(); } svg.style.cursor = h || (e.target.closest && e.target.closest('.lab')) ? 'pointer' : 'default'; return; }
    E.mouse = target(x, y, e);
    if (E.tool === 'arc' && E.pts.length === 2) { // follow the turning direction of the mouse
      const a = q => Math.atan2(q.y - E.pts[0].y, q.x - E.pts[0].x), full = 2 * Math.PI, t = ((a(E.mouse) - a(E.pts[1])) % full + full) % full; // 0…360° to the left
      const c = [t, t - full]; E.turn = Math.abs(c[0] - E.turn) <= Math.abs(c[1] - E.turn) ? c[0] : c[1];
    }
    draw();
  });
  const up = e => {
    const [x, y] = local(e);
    down.delete(e.pointerId);
    const p = press; if (!down.size) press = null;
    if (drag) { const d = drag; drag = null; endDrag(d); return; }
    if (!p || p.pinch || p.moved || e.type === 'pointercancel') return;
    if (p.button === 2) { if (E.pts.length) { E.pts = []; draw(); } else setTool('select'); return; }
    if (p.button !== 0) return;
    if (E.tool !== 'select') { E.mouse = target(x, y, e); clickTool(E.mouse); return; }
    const h = p.hit;
    if (!h) E.sel = [];
    else if (h.k === 'r') { const r = E.info.rules.find(q => q.s === h.id && q.valueNode) || E.info.rounds.find(q => q.node.s === h.id); E.sel = [h]; updateButtons(); draw(); if (r) editValue(r); return; }
    else if (E.sel.some(s => same(s, h))) E.sel = E.sel.filter(s => !same(s, h)); else E.sel = E.sel.filter(s => s.k !== 'r').concat([h]);
    updateButtons(); draw();
  };
  svg.addEventListener('pointerup', up); svg.addEventListener('pointercancel', up);
  svg.addEventListener('pointerleave', () => { if (E.mouse || E.hover) { E.mouse = null; E.hover = null; draw(); } });
  const clampK = k => Math.max(0.02, Math.min(400, k));
  svg.addEventListener('wheel', e => {
    e.preventDefault(); closeAsk();
    const [x, y] = local(e), w = world(x, y);
    E.view.k = clampK(E.view.k * Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0015)));
    const w2 = world(x, y); E.view.x += w[0] - w2[0]; E.view.y += w[1] - w2[1]; draw();
  }, { passive: false });
  new ResizeObserver(() => { if (E.visible) { if (!E.fitted) fit(); draw(); } }).observe(field);

  setTool('select');
  return {
    refresh,
    show(pos) { E.visible = true; const r = app.result(), h = r && pos != null && r.sketches.find(x => pos >= x.s && pos <= x.e); if (h && h.s !== E.at) { E.at = h.s; E.sel = []; E.fitted = false; } refresh(); },
    hide() { E.visible = false; closeAsk(); },
    reset() { E.at = -1; E.index = 0; E.info = null; E.sel = []; E.fitted = false; setTool('select'); },
    // keyboard while the sketch is shown; true if the key was used
    key(e) {
      const k = e.key.toLowerCase();
      if (e.key === 'Escape') { if (E.pts.length) { E.pts = []; draw(); } else if (E.tool !== 'select') setTool('select'); else { E.sel = []; updateButtons(); draw(); } return true; }
      if (e.key === 'Delete' || e.key === 'Backspace') { apply('delete'); return true; }
      const t = { l: 'line', r: 'rect', k: 'circle', b: 'arc' }[k]; if (t) { setTool(t); return true; }
      const r = RULES.find(x => x[3] === k); if (r) { apply(r[0]); return true; }
      return false;
    },
    state: E,
  };
}

root.PW3D_SKETCH_EDITOR = { create };
})(typeof globalThis !== 'undefined' ? globalThis : this);
