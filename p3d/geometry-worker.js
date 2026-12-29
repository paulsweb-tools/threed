// SPDX-License-Identifier: MPL-2.0
// Background worker with its own OpenCascade and sketch solver. The page starts two: one evaluates the script,
// the other computes hidden lines for drawings, which can take seconds. Requests are answered by service.js.
//   → { type: 'init', occ: { url, module }, gcs: { url, module }, base }   ← { type: 'ready' } | { type: 'error', msg }
//   → { id, method, args }                                                  ← { id, result } | { id, error }
let service = null;

self.onmessage = async ev => {
  const m = ev.data;
  if (m.type === 'init') {
    try {
      const load = async lib => (await import(lib.url)).default({
        print() {}, printErr() {},
        instantiateWasm(imports, done) { WebAssembly.instantiate(lib.module, imports).then(inst => done(inst, lib.module)); return {}; },
      });
      const libs = Promise.all([load(m.occ), m.gcs ? load(m.gcs) : null]);
      for (const f of ['sketch.js', 'kernel.js', 'service.js']) await import(m.base + f);
      const [occ, gcs] = await libs;
      self.PW3D_K.setOCC(occ);
      if (gcs) self.PW3D_SKETCH.setSolver(gcs);
      service = self.PW3D_SERVICE.createService();
      self.postMessage({ type: 'ready' });
    } catch (e) {
      self.postMessage({ type: 'error', msg: String(e && e.message || e) });
    }
    return;
  }
  try { self.postMessage({ id: m.id, result: service(m.method, m.args) }); }
  catch (e) { self.postMessage({ id: m.id, error: String(e && e.message || e) }); }
};
