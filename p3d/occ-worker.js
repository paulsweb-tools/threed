// SPDX-License-Identifier: MPL-2.0
// Background worker for expensive OpenCascade work (currently: hidden-line removal for drawings).
// Runs its own OCCT instance from the WebAssembly module compiled by the page, so the UI stays responsive.
// Protocol:
//   → { type: 'init', occUrl, kernelUrl, module }        ← { type: 'ready' } | { type: 'error', msg }
//   → { type: 'hlr', id, bin, views: [{ d, up, hidden }] } ← { type: 'hlr', id, results } | { type: 'error', id, msg }
let K = null;

self.onmessage = async ev => {
  const m = ev.data;
  if (m.type === 'init') {
    try {
      const mod = await import(m.occUrl);
      const oc = await mod.default({
        print() {}, printErr() {},
        instantiateWasm(imports, done) { WebAssembly.instantiate(m.module, imports).then(inst => done(inst, m.module)); return {}; },
      });
      await import(m.kernelUrl);
      K = self.PW3D_K;
      K.setOCC(oc);
      self.postMessage({ type: 'ready' });
    } catch (e) {
      self.postMessage({ type: 'error', msg: String(e && e.message || e) });
    }
    return;
  }
  if (m.type === 'hlr') {
    let shape = null;
    try {
      shape = K.shapeFromBin(m.bin);
      const results = m.views.map(v => K.hlr(shape, v.d, v.up, v.hidden));
      self.postMessage({ type: 'hlr', id: m.id, results });
    } catch (e) {
      self.postMessage({ type: 'error', id: m.id, msg: K && K.occMsg ? K.occMsg(e) : String(e && e.message || e) });
    } finally {
      if (shape) K.freeShape(shape);
    }
  }
};
