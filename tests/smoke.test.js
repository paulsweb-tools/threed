// SPDX-License-Identifier: MPL-2.0
// Smoke tests without dependencies: node tests/smoke.test.js
// Evaluates the examples from index.html with the shipped OpenCascade build and checks drawings, exports and language.
'use strict';
const fs = require('fs'), path = require('path'), assert = require('assert');
const { pathToFileURL } = require('url');
const APP = path.join(__dirname, '..', 'p3d');
const K = require('../p3d/kernel.js'), D = require('../p3d/drawing.js'), IO = require('../p3d/io.js');

const html = fs.readFileSync(path.join(APP, 'index.html'), 'utf8');
const occt = /const OCCT_FILE = '([^']+)'/.exec(html)[1];
const exampleSource = /const EXAMPLES = (\{[\s\S]*?\n\});/.exec(html)[1];
const EXAMPLES = new Function('return ' + exampleSource)();

let failed = 0;
async function test(name, fn) {
  try { await fn(); console.log('ok   ' + name); } catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + (e && e.stack || e)); }
}

(async () => {
  // the library is an ES module without package.json, so import a temporary .mjs copy
  const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'p3d-'));
  const mjs = path.join(tmp, 'occt.mjs');
  fs.copyFileSync(path.join(APP, occt + '.js'), mjs);
  const mod = await import(pathToFileURL(mjs).href);
  const wasm = fs.readFileSync(path.join(APP, occt + '.wasm'));
  K.setOCC(await mod.default({
    print() {}, printErr() {},
    instantiateWasm(imports, done) { WebAssembly.instantiate(wasm, imports).then(r => done(r.instance, r.module)); return {}; },
  }));
  fs.rmSync(tmp, { recursive: true });

  const kernel = K.createKernel();
  const run = src => { const r = kernel.run(src); assert.deepStrictEqual(r.errors.map(e => e.msg), []); return r; };
  const volume = src => run(src).parts[0].props.volume;
  const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${a} is not ${b}`);

  for (const [name, src] of Object.entries(EXAMPLES)) {
    await test('example ' + name, () => { assert.ok(run(src).parts.length > 0); });
  }

  await test('exact volumes', () => {
    near(volume('box(10, 20, 30)'), 6000);
    near(volume('cylinder(d=10, h=10)'), Math.PI * 250);
    near(volume('part "a" = box(20, 20, 10) - hole(5).at(10, 10, 10)'), 4000 - Math.PI * 62.5);
  });
  await test('implicit product and units', () => {
    near(volume('param t = 2\nbox(4t, 3(t + 1), 1cm)'), 8 * 9 * 10);
  });
  await test('inline let, from and pivot', () => {
    const r = run('part "a" = box(40, 40, 15)\n  - let b1 = cbore(M8).at(12, 12, 15)\npart "b" = washer(M8).from(b1)\npart "c" = box(80, 40, 10).rot(0, 0, 90, pivot=(40, 20, 0))');
    assert.strictEqual(r.parts.length, 3);
  });
  await test('fillet reduces the volume', () => {
    near(volume('box(20, 20, 10).fillet(3, "|Z")'), 4000 - (4 - Math.PI) * 9 * 10);
  });
  await test('errors are reported, not thrown', () => {
    assert.ok(kernel.run('part "a" = bx(1, 2, 3)').errors.length > 0);
  });

  const model = run(EXAMPLES.lagerbock);
  await test('drawing as SVG, PDF and DXF', () => {
    const dw = D.make(model, 0, { sheet: 'auto', scale: 'auto', hidden: true, iso: true, dims: true });
    const text = x => typeof x === 'string' ? x : Buffer.from(x).toString('latin1');
    assert.match(text(D.toSVG(dw)), /^<svg /);
    assert.match(text(D.toPDF(dw, model.meta)), /^%PDF-/);
    assert.match(text(D.toDXF(dw)), /AC1015/);
    assert.match(text(D.toDXF(dw, { version: 'R12' })), /AC1009/);
  });
  await test('3MF and GLB return the source', async () => {
    const buf = async x => { const b = x instanceof Blob ? new Uint8Array(await x.arrayBuffer()) : x; return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };
    assert.strictEqual((await IO.read3MF(await buf(IO.threeMF(model)))).source, EXAMPLES.lagerbock);
    assert.strictEqual((await IO.readGLB(await buf(IO.glb(model)))).source, EXAMPLES.lagerbock);
  });
  await test('STEP and STL', () => {
    assert.match(Buffer.from(K.toSTEP(model.parts)).toString('latin1'), /^ISO-10303-21/);
    assert.ok(IO.stl(model.parts, 'test'));
  });
  await test('share link round trip', async () => {
    assert.strictEqual(await IO.decodeShare(await IO.encodeShare(EXAMPLES.lagerbock)), EXAMPLES.lagerbock);
  });

  console.log(failed ? `\n${failed} failed` : '\nall passed');
  process.exit(failed ? 1 : 0);
})();
