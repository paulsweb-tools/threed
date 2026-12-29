// SPDX-License-Identifier: MPL-2.0
// Smoke tests without dependencies: node tests/smoke.test.js
// Evaluates the examples from index.html with the shipped OpenCascade build and checks drawings, exports and language.
'use strict';
const fs = require('fs'), path = require('path'), assert = require('assert');
const { pathToFileURL } = require('url');
const APP = path.join(__dirname, '..', 'p3d');
const K = require('../p3d/kernel.js'), D = require('../p3d/drawing.js'), IO = require('../p3d/io.js');
const SKETCH = require('../p3d/sketch.js'), SERVICE = require('../p3d/service.js');

const html = fs.readFileSync(path.join(APP, 'index.html'), 'utf8');
const occt = /const OCCT_FILE = '([^']+)'/.exec(html)[1], gcs = /GCS_FILE = '([^']+)'/.exec(html)[1];
const exampleSource = /const EXAMPLES = (\{[\s\S]*?\n\});/.exec(html)[1];
const EXAMPLES = new Function('return ' + exampleSource)();

let failed = 0;
async function test(name, fn) {
  try { await fn(); console.log('ok   ' + name); } catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + (e && e.stack || e)); }
}

(async () => {
  // the libraries are ES modules without package.json, so import temporary .mjs copies
  const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'p3d-'));
  const load = async (file, name) => {
    const mjs = path.join(tmp, name + '.mjs');
    fs.copyFileSync(path.join(APP, file + '.js'), mjs);
    const mod = await import(pathToFileURL(mjs).href), wasm = fs.readFileSync(path.join(APP, file + '.wasm'));
    return mod.default({
      print() {}, printErr() {},
      instantiateWasm(imports, done) { WebAssembly.instantiate(wasm, imports).then(r => done(r.instance, r.module)); return {}; },
    });
  };
  K.setOCC(await load(occt, 'occt'));
  SKETCH.setSolver(await load(gcs, 'planegcs'));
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
  await test('examples keep their volumes', () => {
    const expected = {
      lagerbock: [115044.147749], verbindung: [17363.827488, 13891.06199, 233.030777, 2445.115132, 653.431113], welle: [30282.614034],
      halter: [25719.643374], rohr: [43667.046161, 107137.687141, 107137.687141], feder: [1189.740273], neu: [24000],
      gehaeuse: [22811.986452, 18243.088465], hebel: [21472.763631],
      schwenkarm: [26217.341103, 13634.19413, 13634.19413, 233.030777, 2193.78772, 233.030777, 2193.78772, 653.431113],
    };
    for (const [name, volumes] of Object.entries(expected)) {
      const r = run(EXAMPLES[name]);
      assert.deepStrictEqual(r.warnings, []);
      assert.strictEqual(r.parts.length, volumes.length);
      r.parts.forEach((p, i) => { assert.ok(p.props.valid); near(p.props.volume, volumes[i], 1e-8); });
    }
  });

  // ── face references
  const face = (src, sel) => run(`let k = ${src}\nlet f = k.face(${sel})\nk`).env.vars.get('f');
  const at = (f, p) => K.M4.apply(f.frame, p);
  const same = (a, b, tol = 1e-7) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < tol, `(${a}) is not (${b})`));
  await test('face: origin in the middle, z outwards, x right and y up seen from outside', () => {
    const box = 'box(80, 50, 30)';
    for (const [sel, origin, x, y, z] of [
      ['">Z"', [40, 25, 30], [1, 0, 0], [0, 1, 0], [0, 0, 1]], ['"<Z"', [40, 25, 0], [1, 0, 0], [0, -1, 0], [0, 0, -1]],
      ['"<Y"', [40, 0, 15], [1, 0, 0], [0, 0, 1], [0, -1, 0]], ['">Y"', [40, 50, 15], [-1, 0, 0], [0, 0, 1], [0, 1, 0]],
      ['">X"', [80, 25, 15], [0, 1, 0], [0, 0, 1], [1, 0, 0]], ['"<X"', [0, 25, 15], [0, -1, 0], [0, 0, 1], [-1, 0, 0]],
    ]) {
      const f = face(box, sel);
      same(f.center, origin); same(f.normal, z);
      same(K.vec.sub(at(f, [1, 0, 0]), origin), x); same(K.vec.sub(at(f, [0, 1, 0]), origin), y);
    }
  });
  await test('face: holes, slots, mirroring and moving keep the reference', () => {
    same(face('box(80, 50, 30) - hole(9).at(10, 10, 30)', '">Z"').center, [40, 25, 30]);
    same(face('box(80, 50, 30) - box(10, 60, 5).at(20, -5, 25)', '">Z"').center, [40, 25, 30]);
    const m = face('box(80, 50, 30).mirror(1, 0, 0).at(5, 0, 0)', '">X"');
    same(m.center, [5, 25, 15]); same(m.normal, [1, 0, 0]);
    same(face('box(20, 20, 10) - box(10, 10, 5).at(5, 5, 5)', 'at=(10, 10, 5)').normal, [0, 0, 1]); // pocket floor
  });
  await test('face: sloped face through a point', () => {
    const f = face('extrude(polygon((0, 0), (30, 0), (0, 30)), 10)', 'at=(15, 15, 5)'), h = Math.SQRT1_2;
    same(f.center, [15, 15, 5]); same(f.normal, [h, h, 0]);
    near(volume('let k = extrude(polygon((0, 0), (30, 0), (0, 30)), 10)\npart "a" = k - hole(4, depth=5, tip=false).from(k.face(at=(15, 15, 5)))'), 4500 - Math.PI * 4 * 5);
  });
  await test('face: a hole follows the body', () => {
    const src = L => `param L = ${L}\npart "a" = let g = box(L, 50, 30)\n  - hole(6).at(10, 0).from(g.face(">Z"))`;
    for (const L of [80, 100]) { const r = run(src(L)); near(r.parts[0].props.volume, L * 1500 - Math.PI * 9 * 30); same(K.M4.apply(r.leaves[1].M, [0, 0, 0]), [L / 2 + 10, 25, 30]); }
  });
  await test('face: errors name the problem', () => {
    const msg = src => kernel.run(src).errors.map(e => e.msg).join();
    assert.match(msg('let k = sphere(10)\nlet f = k.face(">Z")'), /Keine ebene Fläche/);
    assert.match(msg('let k = cylinder(10, 10)\nlet f = k.face(at=(5, 0, 5))'), /gekrümmt/);
    assert.match(msg('let k = box(10)\nlet f = k.face(at=(5, 0, 10))'), /treffen sich 2 Flächen/);
    assert.match(msg('let k = box(10)\nlet f = k.face(at=(5, 5, 11))'), /liegt keine Fläche/);
    assert.match(msg('let k = box(10)\nlet f = k.face("oben")'), /unbekannt/);
  });

  // ── lists of bodies and positions
  await test('lists: subtract, add and place at several points', () => {
    const v = 80 * 40 * 10 - 4 * Math.PI * 4 * 10;
    near(volume('box(80, 40, 10) - (for i in 0..3: hole(4).at(10 + 20*i, 20, 10))'), v);
    near(volume('box(80, 40, 10) - hole(4).at((10, 10, 10), (70, 10, 10), (10, 30, 10), (70, 30, 10))'), v);
    near(volume('let p = [(10, 10, 10), (70, 10, 10), (10, 30, 10), (70, 30, 10)]\nbox(80, 40, 10) - hole(4).at(p)'), v);
    near(volume('part "a" = let g = box(80, 40, 10)\n  - hole(4).at((-30, -10), (30, -10), (-30, 10), (30, 10)).from(g.face(">Z"))'), v);
    near(volume('box(80, 40, 10) + cylinder(d=4, h=5).at((10, 10, 10), (70, 10, 10))'), 32000 + 2 * Math.PI * 4 * 5);
    near(volume('box(10) - []'), 1000);
  });
  await test('lists: overlapping tools count once', () => {
    near(volume('box(30, 10, 10) - box(10, 10, 10).at((0, 0), (5, 0))'), 1500);
    near(volume('part "a" = (for i in 0..3: box(10).at(5*i, 0, 0))'), 2500);
  });
  await test('.at with a single point or named values is unchanged', () => {
    for (const p of ['5, 6, 7', '(5, 6, 7)', 'x=5, y=6, z=7', '5, z=7, y=6']) same(run(`box(1).at(${p})`).parts[0].props.bbox.min, [5, 6, 7], 1e-6);
    assert.ok(kernel.run('box(1).at(1, 2, 3, 4)').errors.length);
    assert.ok(kernel.run('box(1).at((1, 2), 3)').errors.length);
  });
  await test('moving one of several positions changes only that point', () => {
    const src = 'part "a" = box(80, 40, 10)\n  - hole(4).at((10, 10, 10), (70, 10, 10))';
    const r = run(src), leaf = r.leaves.filter(l => l.kind === 'hole')[1];
    assert.strictEqual(K.applyEdits(src, K.moveLeafEdit(r, leaf, [-5, 2, 0]).edits), src.replace('(70, 10, 10)', '(65, 12, 10)'));
  });
  await test('deleting one of several positions keeps the others', () => {
    for (const [i, rest] of [[0, '(20, 10, 10), (30, 10, 10)'], [1, '(10, 10, 10), (30, 10, 10)'], [2, '(10, 10, 10), (20, 10, 10)']]) {
      for (const [open, close] of [['', ''], ['[', ']']]) {
        const src = p => `box(80, 40, 10) - hole(4).at(${open}${p}${close})`, r = run(src('(10, 10, 10), (20, 10, 10), (30, 10, 10)'));
        assert.strictEqual(K.applyEdits(r.src, K.deleteLeafEdit(r, r.leaves.filter(l => l.kind === 'hole')[i]).edits), src(rest));
      }
    }
  });
  await test('naming a body for a reference', () => {
    const src = 'part "a" = box(80, 40, 10).fillet(2, "|Z")\n  - hole(4).at(10, 10, 10)', r = run(src);
    const e = K.nameBodyEdit(r, r.leaves[0]);
    assert.strictEqual(K.applyEdits(src, e.edits), src.replace('= box', '= let basis = box'));
    const r2 = run('let k = box(10)\npart "a" = k - hole(4).at(5, 5, 10)');
    assert.deepStrictEqual(K.nameBodyEdit(r2, r2.leaves[0]), { name: 'k', edits: [] });
  });

  // ── result checks
  await test('a tool that misses the body gives a warning', () => {
    for (let i = 0; i < 2; i++) assert.match(kernel.run('box(10) - hole(2, depth=3).at(5, 5, 30)').warnings.map(w => w.msg).join(), /nichts entfernt/);
    assert.deepStrictEqual(kernel.run('box(10) - hole(2, depth=3).at(5, 5, 10)').warnings, []);
  });
  await test('invalid geometry is traced to its operation', () => {
    const op = 'sweep(circle(3), path((0, 0, 0), (10, 0, 0), (0, 1, 0)))'; // folds back into itself
    const src = `part "a" = box(1).at(20, 0, 0) + ${op}`, r = kernel.run(src), w = r.warnings[0];
    assert.strictEqual(r.parts[0].props.valid, false);
    assert.match(w.msg, /nicht gültig/);
    assert.strictEqual(src.slice(w.s, w.e), op);
  });
  await test('a cut helix stays valid when faces are merged', () => {
    const p = run('part "a" = cylinder(d=8, h=20) - sweep(polygon((0, -0.5), (0.7, 0), (0, 0.5)), helix(8, 1.25, 12))').parts[0];
    assert.ok(p.props.valid && p.props.volume < Math.PI * 16 * 20 - 10);
  });
  // ── hollow bodies, transitions
  await test('shell: volumes and open sides', () => {
    near(volume('box(80, 50, 30).shell(2, open=">Z")'), 120000 - 76 * 46 * 28);
    near(volume('box(80, 50, 30).shell(2)'), 120000 - 76 * 46 * 26);
    near(volume('box(80, 50, 30).shell(2, open=[">Z", "<X"])'), 120000 - 78 * 46 * 28);
    near(volume('(box(40, 30, 20) + box(20, 30, 40)).shell(2, open="<Z")'), 36000 - 36 * 26 * 18 - 16 * 26 * 20); // concave
    const r = 2, R = 4, area = (x, y, q) => x * y - (4 - Math.PI) * q * q; // rounded outside gives rounded inside
    near(volume('box(80, 50, 30).fillet(4, "|Z").shell(2, open=">Z")'), area(80, 50, R) * 30 - area(76, 46, r) * 28);
  });
  await test('shell: impossible walls are an error, not a wrong body', () => {
    for (const s of ['box(40, 30, 20).shell(20)', 'box(40, 30, 20).fillet(4).shell(2, open=">Z")', 'box(10).shell(0)', 'box(10).shell(1, open="oben")']) { const r = kernel.run(s); assert.ok(r.errors.length, s); assert.strictEqual(r.parts.length, 0); }
  });
  await test('loft and tapered extrusion', () => {
    near(volume('loft((rect(10, 10), 0), (rect(20, 20), 30))'), 30 / 3 * (100 + 200 + 400));
    near(volume('loft((circle(20), 0), (circle(10), 30))'), Math.PI * 30 / 3 * (100 + 50 + 25));
    near(volume('loft((circle(20), 0), (circle(30), 20), (circle(10), 40), ruled=true)'), Math.PI * 20 / 3 * (100 + 150 + 225 + 225 + 75 + 25));
    const t = 10 * Math.tan(5 * Math.PI / 180);
    near(volume('extrude(circle(20), 10, taper=5)'), Math.PI * 10 / 3 * (100 + 10 * (10 - t) + (10 - t) ** 2));
    for (const s of ['loft((circle(20), 0))', 'loft((circle(20), 5), (circle(10), 5))', 'loft((ring(20, 10), 0), (circle(10), 5))', 'extrude(rect(40, 20), 30, taper=30)']) assert.ok(kernel.run(s).errors.length, s);
  });

  // ── measuring and checks
  await test('distance, overlap, volume', () => {
    const v = e => run(`part "a" = box(10)\npart "b" = box(10).at(15, 0, 0)\nlet r = ${e}`).env.vars.get('r');
    near(v('distance("a", "b")'), 5); near(v('distance("a", (5, 5, 20))'), 10); near(v('distance((0, 0, 0), (3, 4, 0))'), 5);
    near(v('overlap("a", box(10).at(5, 0, 0))'), 500); assert.strictEqual(v('overlap("a", "b")'), 0); near(v('volume("a")'), 1000);
    assert.match(kernel.run('let r = distance("x", "y")').errors[0].msg, /Kein Teil „x“/);
  });
  await test('check warns only when the condition fails', () => {
    const src = d => `part "a" = box(10)\npart "b" = box(10).at(${d}, 0, 0)\ncheck "gap" = distance("a", "b") >= 2`;
    let r = kernel.run(src(13)); assert.deepStrictEqual([r.checks[0].ok, r.warnings.length], [true, 0]);
    r = kernel.run(src(11)); assert.strictEqual(r.checks[0].ok, false); assert.match(r.warnings[0].msg, /„gap“ nicht erfüllt: 1 statt >= 2/);
    assert.ok(kernel.run('check "x" = 5').errors.length);
  });

  // ── sections
  await test('section: cut faces have the exact area and lie on the plane', () => {
    const r = run('part "a" = let g = box(80, 50, 30).shell(2, open=">Z")\nsection "A" = plane(y=25)\nsection "B" = plane(g.face("<X"), -10)\nsection "C" = plane(z=100)');
    const area = c => { let a = 0; for (const { pos: p } of c.caps) for (let i = 0; i < p.length; i += 9) a += K.vec.len(K.vec.cross([p[i + 3] - p[i], p[i + 4] - p[i + 1], p[i + 5] - p[i + 2]], [p[i + 6] - p[i], p[i + 7] - p[i + 1], p[i + 8] - p[i + 2]])) / 2; return a; };
    const [a, b, c] = r.sections.map(s => K.sectionPart(r.parts[0], s.value));
    near(area(a), 80 * 30 - 76 * 28, 1e-5); near(area(b), 50 * 30 - 46 * 28, 1e-5); assert.strictEqual(c, null);
    assert.ok(a.caps.every(q => q.segs.every(s => Math.abs(s[0][1] - 25) < 1e-5)));
  });
  await test('section, detail and check stay usable as names', () => {
    near(volume('let section = 5\nlet check = 2\nbox(section, check, 1)'), 10);
    assert.match(kernel.run('box(1)\nsection "A" = plane(x=0)\nsection "A" = plane(y=0)').errors[0].msg, /schon/);
    assert.ok(kernel.run('section "A" = 5').errors.length);
  });
  await test('section and detail in the drawing', async () => {
    const r = run(EXAMPLES.gehaeuse), dw = D.make(r, 0, {}), texts = dw.prims.filter(p => p.t === 'txt').map(p => p.s);
    assert.deepStrictEqual(dw.warnings, []);
    for (const t of ['A–A', 'B–B', 'X (4:1)', '2']) assert.ok(texts.includes(t), t);
    const hatch = dw.prims.filter(p => p.layer === 'SCHRAFFUR');
    assert.ok(hatch.length > 50 && hatch.every(p => p.t === 'l' && Math.abs((p.y2 - p.y1) - (p.x2 - p.x1)) < 1e-6));
    for (const p of dw.prims) for (const k of ['x', 'x1', 'x2', 'cx']) if (k in p) assert.ok(p[k] >= 0 && p[k] <= dw.sheet.w);
    // the asynchronous path (worker) gives the same drawing
    const da = await D.makeAsync(r, 0, {}, async (shape, views) => views.map(v => K.hlr(shape, v.d, v.up, v.hidden)));
    assert.strictEqual(D.toSVG(da), D.toSVG(dw));
  });
  await test('errors are reported, not thrown', () => {
    assert.ok(kernel.run('part "a" = bx(1, 2, 3)').errors.length > 0);
  });

  // ── sketches
  const lever = (L, more = '') => `param L = ${L} in 40..150
let k = sketch {
  M = (0, 0)
  N = (58, 3)
  A = (2, -19)
  B = (57, -9)
  C = (60, 12)
  D = (-1, 21)
  unten = line(A, B)
  kopf = arc(N, B, C)
  oben = line(C, D)
  auge = arc(M, D, A)
  loch = circle(M, 16)
  fix(M)
  horizontal(M, N)
  tangent(auge, unten, kopf, oben, auge)
  distance(M, N) == L
  radius(auge) == 20
  radius(kopf) == 10
  ${more}
}
part "Hebel" = extrude(k, 8)`;
  // two circles with tangents: area of the hull minus the hole
  const hull = (L, R, r) => { const a = Math.asin((R - r) / L), t = Math.sqrt(L * L - (R - r) ** 2); return (R + r) * t + R * R * (Math.PI / 2 + a) + r * r * (Math.PI / 2 - a); };
  const quad = (rules, out = 'extrude(s, 10)') => `let s = sketch {\n A = (0, 0); B = (40, 1); C = (39, 20); D = (1, 22)\n u = line(A, B)\n line(B, C)\n line(C, D)\n line(D, A)\n ${rules}\n}\n${out}`;
  const full = 'fix(A)\n horizontal(u)\n vertical(B, C)\n horizontal(C, D)\n vertical(D, A)\n length(u) == 40\n distance(B, C) == 20';
  const errors = src => kernel.run(src).errors.map(e => e.msg).join(' / ');
  await test('sketch: tangent contour follows its dimensions', () => {
    for (const L of [45, 60, 150]) near(volume(lever(L, 'diameter(loch) == 16')), 8 * (hull(L, 20, 10) - 64 * Math.PI), 1e-8);
    const s = run(lever(60)).sketches[0];
    assert.strictEqual(s.dof, 1); // the hole is free
    assert.strictEqual(run(lever(60, 'diameter(loch) == 16')).sketches[0].dof, 0);
  });
  await test('sketch: rounding, revolve, angles and symmetry', () => {
    near(volume(quad(full)), 8000);
    near(volume(quad(full + '\n round(A, B, 5)')), 8000 - 2 * 25 * (1 - Math.PI / 4) * 10);
    near(volume(quad(full, 'revolve(s.at(10, 0))')), 2 * Math.PI * 30 * 800);
    near(volume('let s = sketch {\n A = (0, 0); B = (30, 2); C = (5, 20)\n a = line(A, B); b = line(B, C); c = line(C, A)\n fix(A); horizontal(a); length(a) == 30; angle(a, c) == 60; angle(a, b) == 60\n}\nextrude(s, 1)'), 900 * Math.sqrt(3) / 4);
    const p = run('let s = sketch {\n A = (-10, 0); B = (11, 1); O = (0, 0); T = (0, 10)\n x = line(O, T, aux=true)\n fix(x); symmetric(A, B, x); distance(A, B, "x") == 24\n}').sketches[0].points;
    near(p[0][0], -12); near(p[1][0], 12); near(p[0][1], p[1][1]);
  });
  await test('sketch: contradictions name the lines', () => {
    const e = errors(lever(60, 'distance(M, N, "x") == 70'));
    assert.match(e, /widersprechen sich/); assert.match(e, /Zeile 17/); assert.match(e, /Zeile 20/);
    assert.ok(errors(lever(5)).length > 0);
    assert.ok(errors(quad(full + '\n round(A, 25)')).length > 0);
  });
  await test('sketch: open and crossing contours are reported where they are used', () => {
    assert.match(errors('let s = sketch {\n A = (0, 0); B = (10, 0); C = (5, 5)\n line(A, B, C)\n}\nextrude(s, 3)'), /offen/);
    assert.ok(errors('let s = sketch {\n A = (0, 0); B = (10, 10); C = (10, 0); D = (0, 10)\n line(A, B, C, D, A)\n}\nextrude(s, 1)').length > 0);
  });
  await test('sketch: names of its functions stay free elsewhere', () => near(volume('let sketch = 4\nlet line = 2\nlet radius = 3\nbox(sketch, line, radius)'), 24));
  await test('extrude up to a face', () => {
    near(volume(quad(full, 'part "a" = let k = box(60, 60, 30)\n  + extrude(s, to=k.face(">Z"))')), 108000 + 0, 1);
    const r = run(quad(full, 'let k = box(60, 60, 30)\npart "a" = extrude(s, to=k.face(">Z"))'));
    near(r.parts[0].props.volume, 24000);
  });
  await test('sketch only evaluation holds the dragged point', () => {
    const src = quad('fix(A)\n horizontal(u)').replace('C = (39, 20)', 'C = (50, 33)'), at = src.indexOf('sketch {');
    const r = kernel.run(src, { sketchOnly: at, hold: [2] });
    assert.deepStrictEqual(r.sketches[0].points[2], [50, 33]); assert.strictEqual(r.parts.length, 0);
  });
  // ── modules and assemblies
  const problems = (src, opts) => kernel.run(src, opts).errors.map(e => e.msg).join(' / ');
  const ANGLE = 'param L = 40 in 20..100\nparam t = 5\nlet top = frame((0, 0, t))\nfn rib(h) = box(5, 5, h)\npart "Angle" = box(L, 20, t)\n';
  const runDocs = (src, docs) => { const r = kernel.run(src, { docs }); assert.deepStrictEqual(r.errors.map(e => e.msg), []); return r; };
  const min = p => p.props.bbox.min, max = p => p.props.bbox.max;
  await test('function with several lines, its names move with the body', () => {
    const r = run('fn arm(L) {\n  let tip = frame((L, 0, 6))\n  let q = 2\n  box(L, 10, 6)\n}\nlet a = arm(50).at(100, 0, 0)\nlet b = a.fillet(1, "|Z").rot(0, 0, 90)\nlet q = a.q\npart "A" = a\npart "P" = box(1).from("A".tip)\npart "Q" = box(1, 1, 1).from(b.tip)');
    assert.strictEqual(r.env.vars.get('q'), 2);
    same(min(r.parts[1]), [150, 0, 6], 1e-6); same(min(r.parts[2]), [-1, 150, 6], 1e-6);
    assert.match(problems('fn f(a) {\n  box(a)\n}\nf(3).tipp'), /tipp/);
    assert.notStrictEqual(problems('fn f(a) {\n  let b = a\n}\nf(3)'), '');
  });
  await test('use, document and module stay usable as names', () => near(volume('let use = 3\nlet document = 4\nbox(use, document, 1)'), 12));
  await test('join: faces meet, frames align, turn and slide', () => {
    const base = 'part "A" = box(40, 40, 20)\nlet b = box(10, 10, 5)\n';
    let p = run(base + 'part "B" = b.join(b.face(">Z"), "A".face(">Z"))').parts[1]; same(min(p), [15, 15, 20], 1e-6); same(max(p), [25, 25, 25], 1e-6);
    p = run(base + 'part "B" = b.join("<X", "A".face(">X"), slide=2)').parts[1]; near(min(p)[0], 42); near(max(p)[0], 52);
    p = run(base + 'part "B" = box(10, 4, 5).join(frame((0, 0, 0)), frame((0, 0, 50)), turn=90)').parts[1]; same(min(p), [-4, 0, 50], 1e-6); same(max(p), [0, 10, 55], 1e-6);
  });
  await test('use: another document with parameters, functions and names', () => {
    const src = 'use "Angle" as angle\npart "A" = angle(L=60)\npart "B" = angle.rib(9).at(100, 0, 0)\npart "C" = box(3).at(0, 0, 0).from("A".top)';
    const r = runDocs(src, { Angle: ANGLE });
    near(r.parts[0].props.volume, 6000); near(r.parts[1].props.volume, 225); near(min(r.parts[2])[2], 5);
    const embedded = K.embedDocs(src, K.usedDocs(src, n => n === 'Angle' ? ANGLE : null));
    near(run(embedded).parts[0].props.volume, 6000);
    assert.deepStrictEqual(K.usedDocs(embedded, () => ANGLE), {});
  });
  await test('use: one of several parts', () => {
    const r = runDocs('use "Two" as two\npart "A" = two(\n  part="Y")', { Two: 'part "X" = box(10)\npart "Y" = box(2)' });
    near(r.parts[0].props.volume, 8);
  });
  await test('use: errors name the document', () => {
    assert.match(problems('use "Nope" as n\nn()'), /Nope/);
    assert.match(problems('use "Angle" as w\npart "a" = w(Q=3)', { docs: { Angle: ANGLE } }), /Q/);
    assert.match(problems('use "W" as w\npart "a" = w()', { docs: { W: 'param L = 5\n\npart "x" = box(L-3)\nbogus(1)' } }), /W.*4|4.*W/);
    assert.notStrictEqual(problems('use "A" as a\na()', { docs: { A: 'use "B" as b\npart "x" = b()', B: 'use "A" as a\npart "x" = a()' } }), '');
  });
  await test('clash: common volume of the parts, screws in their threads do not count', () => {
    const v = src => run(src).env.vars.get('v');
    near(v('part "A" = box(10)\npart "B" = box(10).at(5, 0, 0)\npart "C" = box(10).at(50, 0, 0)\nlet v = clash()'), 500);
    const plate = 'part "P" = box(40, 40, 20) - thread(M8, 15).at(20, 20, 20)\n';
    near(v(plate + 'part "S" = screw(M8, 12).at(20, 20, 20)\nlet v = clash()'), 0);
    assert.ok(v(plate + 'part "S" = screw(M8, 25).at(20, 20, 20)\nlet v = clash()') > 1);
  });
  await test('parts list counts equal parts', () => {
    const rows = K.bom(run('part "S" = screw(M6, 20).at((0, 0, 0), (30, 0, 0))\npart "T" = screw(M6, 20).rot(0, 40, 0).at(0, 50, 0)\npart "Arm 1" = (box(5, 6, 7) - box(1)).at(0, 99, 0).bom(nr="X-1")\npart "Arm 2" = (box(5, 6, 7) - box(1)).rot(0, 0, 30).at(0, 150, 0).bom(nr="X-1")\npart "M" = (box(5, 6, 7) - box(1)).mirror(1, 0, 0)'));
    // standard parts come last
    assert.deepStrictEqual(rows.map(r => [r.qty, r.name]), [[2, 'Arm'], [1, 'M'], [3, 'Zylinderschraube']]);
    assert.strictEqual(rows[0].nr, 'X-1'); assert.match(rows[2].nr, /ISO 4762/);
  });
  await test('moving a slider through its range finds the clash', async () => {
    const geo = SERVICE.createClient(SERVICE.localCall(SERVICE.createService()));
    const probe = w1 => geo.call('probe', { src: EXAMPLES.schwenkarm, docs: {}, params: { w1 } });
    const free = await probe(30), bad = await probe(-90);
    assert.deepStrictEqual([free.errors, free.failed, free.clashes.length], [[], [], 0]);
    assert.deepStrictEqual(bad.failed, ['Kollision']); assert.ok(bad.clashes.length > 0);
  });
  await test('assembly drawing with item numbers and parts list', () => {
    const r = run(EXAMPLES.schwenkarm), svg = String(D.toSVG(D.make(r, D.ASSEMBLY, { sheet: 'auto', scale: 'auto', hidden: false, iso: true, dims: true })));
    for (const t of ['Baugruppenzeichnung', 'Benennung', 'Zylinderschraube', 'PW-0402']) assert.ok(svg.includes(t), t);
  });

  await test('service: same results as the kernel, unchanged meshes are sent once', async () => {
    const geo = SERVICE.createClient(SERVICE.localCall(SERVICE.createService()));
    for (const src of [EXAMPLES.hebel, EXAMPLES.verbindung]) {
      const a = run(src), b = await geo.run(src);
      a.parts.forEach((p, i) => { assert.strictEqual(b.parts[i].name, p.name); near(b.parts[i].props.volume, p.props.volume); assert.strictEqual(b.parts[i].mesh.tri.length, p.mesh.tri.length); });
      const again = await geo.run(src);
      assert.deepStrictEqual(again.parts.map(p => p.mesh.tri.length), b.parts.map(p => p.mesh.tri.length));
    }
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
