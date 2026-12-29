// SPDX-License-Identifier: MPL-2.0
/*
 * Pauls 3D – sketch solver: positions of points and radii from geometric constraints and dimensions.
 * Uses planegcs (the constraint solver of FreeCAD, LGPL, see lib/NOTICE.md) through its low-level interface.
 * A sketch is reduced to points, radii and constraints between them; arcs and circles are not solver objects,
 * which keeps every condition regular (a tangent at a common point is an angle, not a distance).
 */
(function (root) {
'use strict';
const S = {};
let gcs = null; // module with GcsSystem
S.setSolver = m => { gcs = m; };
S.hasSolver = () => !!gcs;

// model: { points: [{ x, y, fixed }], radii: [r, …], cons: [{ tag, t, … }] }
//   points and radii are referenced by index, a line is a pair of point indices; angles in radians
//   tag > 0 names a rule of the sketch in the answer, 0 = belongs to the geometry (radius of an arc)
// result: { ok, points: [[x, y]], radii, dof, conflicts: [tag], redundant: [tag] }
S.solve = function (model) {
  if (!gcs) throw new Error('Der Skizzenlöser ist nicht geladen');
  return walk(model) || direct(model);
};

function direct(model) {
  let out = null;
  // the methods differ in how they find the solution; the later ones help with poor starting values
  for (const method of [0, 1, 2]) {
    out = attempt(model, method);
    if (out.ok || out.conflicts.length) return out;
  }
  return out;
}

// Dimensions far from the drawn size are approached in steps, each starting from the previous result. In one
// jump the solver may end in a mirrored solution, e.g. with crossed tangents. null: not needed or not possible.
function walk(model) {
  const dims = model.cons.map((c, i) => ({ i, from: measured(model, c), to: c.v })).filter(d => d.from != null);
  const far = Math.max(0, ...dims.map(d => Math.abs(d.to - d.from) / Math.max(Math.abs(d.to), Math.abs(d.from), 1e-9)));
  if (far < 0.1) return null;
  const n = Math.min(12, Math.ceil(far * 12));
  let cur = model, out = null;
  for (let k = 0; k <= n; k++) {
    const cons = model.cons.slice();
    for (const d of dims) cons[d.i] = Object.assign({}, cons[d.i], { v: k === n ? d.to : d.from + (d.to - d.from) * k / n });
    out = attempt(Object.assign({}, cur, { cons }), 0);
    if (!out.ok) return null; // e.g. dimensions that only fit together at their final values
    cur = Object.assign({}, cur, { points: model.points.map((p, i) => ({ x: out.points[i][0], y: out.points[i][1], fixed: p.fixed })), radii: out.radii });
  }
  return out;
}
// value of a length dimension in the drawn state
function measured(model, c) {
  if (c.v == null || c.r != null && c.t !== 'radius') return null;
  const p = i => model.points[i];
  switch (c.t) {
    case 'dist': return Math.hypot(p(c.a).x - p(c.b).x, p(c.a).y - p(c.b).y);
    case 'dx': return p(c.b).x - p(c.a).x;
    case 'dy': return p(c.b).y - p(c.a).y;
    case 'radius': return model.radii[c.r];
    case 'lineDist': { const [a, b] = c.l.map(p), q = p(c.p), L = Math.hypot(b.x - a.x, b.y - a.y); return L ? Math.abs((b.x - a.x) * (q.y - a.y) - (b.y - a.y) * (q.x - a.x)) / L : null; }
  }
  return null;
}

// how far a constraint is from being met, in mm (angles: times 1 mm). The solver also reports success when it
// only found the best compromise, so every result is checked.
function misfit(c, P, R) {
  const size = c.r != null ? R[c.r] : c.v, abs = Math.abs;
  const vec = ([a, b]) => [P[b][0] - P[a][0], P[b][1] - P[a][1]], L = v => Math.hypot(v[0], v[1]);
  const cross = (u, v) => u[0] * v[1] - u[1] * v[0], dot = (u, v) => u[0] * v[0] + u[1] * v[1];
  const off = (p, l) => cross(vec(l), vec([l[0], p])) / (L(vec(l)) || 1e-12); // signed distance from a line
  const turn = a => abs(Math.atan2(Math.sin(a), Math.cos(a)));
  switch (c.t) {
    case 'dist': return abs(L(vec([c.a, c.b])) - size);
    case 'dx': return abs(P[c.b][0] - P[c.a][0] - c.v);
    case 'dy': return abs(P[c.b][1] - P[c.a][1] - c.v);
    case 'lineDist': return abs(abs(off(c.p, c.l)) - size);
    case 'horizontal': return abs(P[c.a][1] - P[c.b][1]);
    case 'vertical': return abs(P[c.a][0] - P[c.b][0]);
    case 'parallel': { const u = vec(c.l), v = vec(c.m); return abs(cross(u, v)) / (L(u) * L(v) || 1e-12); }
    case 'perpendicular': { const u = vec(c.l), v = vec(c.m); return abs(dot(u, v)) / (L(u) * L(v) || 1e-12); }
    case 'angle': { const u = vec(c.l), v = vec(c.m); return turn(Math.atan2(cross(u, v), dot(u, v)) - c.v); }
    case 'angleX': { const u = vec(c.l); return turn(Math.atan2(u[1], u[0]) - c.v); }
    case 'equalLength': return abs(L(vec(c.l)) - L(vec(c.m)));
    case 'equalRadius': return abs(R[c.r] - R[c.q]);
    case 'radius': return abs(R[c.r] - c.v);
    case 'onLine': return abs(off(c.p, c.l));
    case 'same': return L(vec([c.a, c.b]));
    case 'symLine': return Math.max(abs(off(c.a, c.l) + off(c.b, c.l)), abs(dot(vec([c.a, c.b]), vec(c.l))) / (L(vec(c.l)) || 1e-12));
    case 'symPoint': return Math.hypot(P[c.a][0] + P[c.b][0] - 2 * P[c.p][0], P[c.a][1] + P[c.b][1] - 2 * P[c.p][1]);
    case 'touch': return abs(L(vec([c.a, c.b])) - (c.inside ? abs(R[c.r] - R[c.q]) : R[c.r] + R[c.q]));
  }
  return Infinity;
}

function attempt(model, method) {
  const g = new gcs.GcsSystem(), junk = [];
  const keep = x => (junk.push(x), x);
  try {
    const P = model.points.map(p => ({ x: g.push_p_param(p.x, !!p.fixed), y: g.push_p_param(p.y, !!p.fixed) }));
    const R = model.radii.map(r => g.push_p_param(r, false));
    const val = v => g.push_p_param(v, true);
    const pt = i => P[i].pt || (P[i].pt = keep(g.make_point(P[i].x, P[i].y)));
    const ln = ([a, b]) => keep(g.make_line(P[a].x, P[a].y, P[b].x, P[b].y));
    const size = c => c.r != null ? R[c.r] : val(c.v); // a radius of the sketch or a given number
    for (const c of model.cons) {
      const o = [c.tag, true, 1];
      switch (c.t) {
        case 'dist': g.add_constraint_p2p_distance(pt(c.a), pt(c.b), size(c), ...o); break;
        case 'dx': g.add_constraint_difference(P[c.a].x, P[c.b].x, val(c.v), ...o); break;
        case 'dy': g.add_constraint_difference(P[c.a].y, P[c.b].y, val(c.v), ...o); break;
        case 'lineDist': g.add_constraint_p2l_distance(pt(c.p), ln(c.l), size(c), ...o); break;
        case 'horizontal': g.add_constraint_horizontal_pp(pt(c.a), pt(c.b), ...o); break;
        case 'vertical': g.add_constraint_vertical_pp(pt(c.a), pt(c.b), ...o); break;
        case 'parallel': g.add_constraint_parallel(ln(c.l), ln(c.m), ...o); break;
        case 'perpendicular': g.add_constraint_perpendicular_pppp(pt(c.l[0]), pt(c.l[1]), pt(c.m[0]), pt(c.m[1]), ...o); break;
        case 'angle': g.add_constraint_l2l_angle_pppp(pt(c.l[0]), pt(c.l[1]), pt(c.m[0]), pt(c.m[1]), val(c.v), ...o); break;
        case 'angleX': g.add_constraint_p2p_angle(pt(c.l[0]), pt(c.l[1]), val(c.v), ...o); break;
        case 'equalLength': g.add_constraint_equal_length(ln(c.l), ln(c.m), ...o); break;
        case 'equalRadius': g.add_constraint_equal(R[c.r], R[c.q], c.tag, true, 0, 1); break;
        case 'radius': g.add_constraint_equal(R[c.r], val(c.v), c.tag, true, 0, 1); break;
        case 'onLine': g.add_constraint_point_on_line_pl(pt(c.p), ln(c.l), ...o); break;
        case 'same': g.add_constraint_p2p_coincident(pt(c.a), pt(c.b), ...o); break;
        case 'symLine': g.add_constraint_p2p_symmetric_ppl(pt(c.a), pt(c.b), ln(c.l), ...o); break;
        case 'symPoint': g.add_constraint_p2p_symmetric_ppp(pt(c.a), pt(c.b), pt(c.p), ...o); break;
        case 'touch': g.add_constraint_tangent_circumf(pt(c.a), pt(c.b), R[c.r], R[c.q], !!c.inside, ...o); break;
        default: throw new Error('unknown constraint ' + c.t);
      }
    }
    const status = g.solve_system(method);
    const list = v => { const a = []; for (let i = 0; i < v.size(); i++) a.push(v.get(i)); v.delete(); return [...new Set(a)].filter(t => t > 0); };
    const conflicts = g.has_conflicting() ? list(g.get_conflicting()) : [], redundant = g.has_redundant() ? list(g.get_redundant()) : [];
    const dof = g.dof();
    let ok = (status === 0 || status === 1) && !conflicts.length;
    if (ok) g.apply_solution();
    const points = P.map(p => [g.get_p_param(p.x), g.get_p_param(p.y)]), radii = R.map(i => g.get_p_param(i));
    if (ok && !(points.flat().every(isFinite) && radii.every(r => r > 0) && model.cons.every(c => misfit(c, points, radii) < 1e-6))) ok = false;
    return { ok, points, radii, dof: Math.max(0, dof), conflicts, redundant };
  } finally {
    for (const x of junk) x.delete();
    g.clear_data(); g.delete();
  }
}

root.PW3D_SKETCH = S;
if (typeof module !== 'undefined' && module.exports) module.exports = S;
})(typeof globalThis !== 'undefined' ? globalThis : this);
