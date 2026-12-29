// SPDX-License-Identifier: MPL-2.0
/*
 * Pauls 3D – geometry service: evaluates scripts in a background worker, so the page stays responsive.
 *   Service side (worker, or the page itself if workers are not available): createService() answers requests.
 *   Page side: createClient(send) turns the answers back into evaluation results.
 * Exact shapes never leave the service. The page gets meshes, values and the syntax tree, and refers to shapes by
 * key: a part by the key of its body, a cut by the key of its section.
 */
(function (root) {
'use strict';
const K = root.PW3D_K || (typeof require === 'function' ? require('./kernel.js') : null);
const V = {};

// ───────────────────────────── service side ─────────────────────────────
V.createService = function () {
  const kernel = K.createKernel();
  const runs = new Map(); // number → result, for later questions about elements
  const cuts = new Map(); // key → shape of a section
  const part = key => { const p = kernel.partByKey(key); if (!p) throw new Error('Der Stand ist veraltet, bitte noch einmal'); return p; };
  const methods = {
    // have: keys of the meshes the page already holds; sketchOnly: stop after the sketch at this position,
    // hold: points of it that should stay; docs: sources of used documents by name
    run({ no, src, have, sketchOnly, hold, docs }) {
      const res = kernel.run(src, { sketchOnly, hold, docs });
      runs.set(no, res); while (runs.size > 4) runs.delete(runs.keys().next().value);
      return V.pack(res, new Set(have));
    },
    // one position of a parameter: errors, failed checks and collisions, without meshes
    probe({ src, docs, params }) {
      const r = kernel.run(src, { module: true, probe: true, docs, params });
      return { errors: r.errors.map(e => e.msg), failed: r.checks.filter(c => !c.ok).map(c => c.name), clashes: r.clashes };
    },
    clear() { kernel.clearCache(); return null; },
    section({ key, plane }) {
      const c = K.sectionPart(part(key), plane);
      if (!c) return null;
      cuts.set(c.key, c); while (cuts.size > 30) cuts.delete(cuts.keys().next().value);
      return { key: c.key, caps: c.caps, plane };
    },
    ghost({ no, uid }) { const r = runs.get(no), l = r && r.leaves.find(x => x.uid === uid); return l && l.local ? K.leafMesh(l) : null; },
    // binary B-rep of a part or cut, or a list of them for several parts, for the drawing worker
    bin({ key, cut, keys }) {
      if (keys) return keys.map(k => K.shapeToBin(part(k).shape));
      return K.shapeToBin(cut ? cuts.get(cut).shape : part(key).shape);
    },
    step({ keys }) { return K.toSTEP(keys.map(part)); },
    hlr({ bin, views }) { const s = [bin].flat().map(K.shapeFromBin); try { return views.map(v => K.hlr(s, v.d, v.up, v.hidden)); } finally { s.forEach(K.freeShape); } },
  };
  return (method, args) => { try { return methods[method](args || {}); } catch (e) { throw new Error(K.occMsg(e)); } };
};

V.pack = function (res, have) {
  const val = K.packValue;
  const leaf = l => {
    const o = Object.assign({}, l, { local: !!l.local, args: val(l.args), chain: l.chain.map(c => Object.assign({}, c, { args: val(c.args) })) });
    delete o._w; delete o.localSigs; delete o.profile;
    return o;
  };
  const out = {
    src: res.src, ast: res.ast, time: res.time, meta: res.meta, metaNodes: res.metaNodes, errors: res.errors, warnings: res.warnings, notes: res.notes, uses: res.uses,
    params: res.params.map(p => Object.assign({}, p, { value: val(p.value) })),
    values: [...res.values].map(([k, v]) => [k, val(v)]), vars: res.env ? [...res.env.vars].map(([k, v]) => [k, val(v)]) : [],
    sections: res.sections.map(s => Object.assign({}, s, { value: val(s.value) })), details: res.details.map(s => Object.assign({}, s, { value: val(s.value) })),
    checks: res.checks, leaves: res.leaves.map(leaf),
    sketches: res.sketches.map(s => Object.assign({}, s, { rules: s.rules.map(r => Object.assign({}, r, { refs: val(r.refs) })), edges: s.edges.map(e => Object.assign({}, e)) })),
    parts: res.parts.map(p => ({
      name: p.name, stmt: p.stmt, attrs: p.attrs, color: p.color, material: p.material, density: p.density, props: p.props, count: p.count, sid: p.sid, frames: p.frames,
      key: p.solid.key, leafIds: p.leaves.map(l => l.id), triLeaf: p.mesh.triLeaf, mesh: have.has(p.solid.key) ? null : Object.assign({}, p.mesh, { triLeaf: null }),
    })),
  };
  return out;
};

// ───────────────────────────── page side ─────────────────────────────
// call(method, args) → Promise
V.createClient = function (call) {
  const meshes = new Map(); // body key → mesh
  let no = 0;
  return {
    call,
    async run(src, opts) {
      const n = ++no, m = await call('run', Object.assign({ no: n, src, have: [...meshes.keys()] }, opts));
      const res = V.unpack(m, meshes);
      res.no = n;
      while (meshes.size > 40) meshes.delete(meshes.keys().next().value);
      return res;
    },
  };
};
V.unpack = function (m, meshes) {
  const val = K.unpackValue;
  if (m.ast) K.linkAST(m.ast);
  const res = Object.assign({}, m, { values: new Map(m.values.map(([k, v]) => [k, val(v)])), env: { vars: new Map(m.vars.map(([k, v]) => [k, val(v)])), parent: null } });
  delete res.vars;
  for (const p of res.params) p.value = val(p.value);
  res.paramDefs = new Map(res.params.map(p => [p.name, p]));
  for (const s of res.sections.concat(res.details)) s.value = val(s.value);
  for (const s of res.sketches) for (const r of s.rules) r.refs = val(r.refs);
  for (const l of res.leaves) { l.args = val(l.args); for (const c of l.chain) c.args = val(c.args); }
  res.parts = m.parts.map(p => {
    if (p.mesh) meshes.set(p.key, p.mesh);
    else { const h = meshes.get(p.key); meshes.delete(p.key); meshes.set(p.key, h); } // most recently used last
    const q = Object.assign({}, p, { mesh: Object.assign({}, meshes.get(p.key), { triLeaf: p.triLeaf }), solid: { key: p.key }, shape: { part: p.key }, leaves: p.leafIds.map(i => res.leaves[i]) });
    delete q.key; delete q.leafIds; delete q.triLeaf;
    return q;
  });
  return res;
};
// requests to a worker: { id, method, args } → { id, result } | { id, error }
V.workerCall = function (worker) {
  let seq = 0;
  const open = new Map();
  worker.addEventListener('message', ev => { const m = ev.data, p = open.get(m.id); if (!p) return; open.delete(m.id); if (m.error != null) p.reject(new Error(m.error)); else p.resolve(m.result); });
  return (method, args) => new Promise((resolve, reject) => { const id = ++seq; open.set(id, { resolve, reject }); worker.postMessage({ id, method, args }); });
};
// the same interface without a worker
V.localCall = function (service) { return async (method, args) => { await new Promise(r => setTimeout(r, 0)); return service(method, args); }; };

root.PW3D_SERVICE = V;
if (typeof module !== 'undefined' && module.exports) module.exports = V;
})(typeof globalThis !== 'undefined' ? globalThis : this);
