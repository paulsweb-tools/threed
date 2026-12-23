/*
 * Pauls 3D – file formats
 * Native: P3S source text (.p3s). Package: 3MF (ISO/IEC 25422) with embedded source part.
 * Interchange: STL (binary), glTF 2.0 binary (ISO/IEC 12113) with source in extras.
 * SPDX-License-Identifier: MPL-2.0
 */
(function (root) {
'use strict';
const K = root.PW3D_K || (typeof require !== 'undefined' ? require('./kernel.js') : null);
const IO = {};
IO.SOURCE_REL = 'https://paulsweb.tools/p3d/ns/p3s-source';
IO.NS = 'https://paulsweb.tools/p3d/ns/2026';
const enc = s => new TextEncoder().encode(s);
const dec = b => new TextDecoder().decode(b);

// ── CRC32 + ZIP (store) ──
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(b) { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
IO.zip = function (files) { // [{name, data:Uint8Array}]
  const parts = [], central = [];
  let off = 0;
  const d = new Date(); const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1); const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  for (const f of files) {
    const name = enc(f.name), data = f.data, crc = crc32(data);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
    h.setUint16(10, time, true); h.setUint16(12, date, true); h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true);
    h.setUint16(26, name.length, true); h.setUint16(28, 0, true);
    parts.push(new Uint8Array(h.buffer), name, data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true);
    c.setUint16(12, time, true); c.setUint16(14, date, true); c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true);
    c.setUint16(28, name.length, true); c.setUint32(42, off, true);
    central.push(new Uint8Array(c.buffer), name);
    off += 30 + name.length + data.length;
  }
  let csize = 0; for (const c of central) csize += c.length;
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, csize, true); e.setUint32(16, off, true);
  return cat(parts.concat(central, [new Uint8Array(e.buffer)]));
};
IO.unzip = async function (buf) {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let eo = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) if (v.getUint32(i, true) === 0x06054b50) { eo = i; break; }
  if (eo < 0) throw new Error('Keine ZIP-Datei');
  const n = v.getUint16(eo + 10, true);
  let p = v.getUint32(eo + 16, true);
  const out = {};
  for (let i = 0; i < n; i++) {
    const method = v.getUint16(p + 10, true), csize = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true), lo = v.getUint32(p + 42, true);
    const name = dec(b.subarray(p + 46, p + 46 + nl));
    const lnl = v.getUint16(lo + 26, true), lxl = v.getUint16(lo + 28, true);
    const data = b.subarray(lo + 30 + lnl + lxl, lo + 30 + lnl + lxl + csize);
    out[name.replace(/^\//, '')] = { method, data };
    p += 46 + nl + xl + cl;
  }
  for (const k in out) {
    const f = out[k];
    if (f.method === 0) out[k] = f.data;
    else if (f.method === 8 && typeof DecompressionStream !== 'undefined') out[k] = new Uint8Array(await new Response(new Blob([f.data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
    else out[k] = null;
  }
  return out;
};
function cat(arr) { let n = 0; for (const a of arr) n += a.length; const o = new Uint8Array(n); let i = 0; for (const a of arr) { o.set(a, i); i += a.length; } return o; }
IO.concat = cat;

// ── STL (binary, mm) ──
IO.stl = function (parts, name) {
  let n = 0; for (const p of parts) n += p.mesh.tri.length / 3;
  const buf = new ArrayBuffer(84 + n * 50), dv = new DataView(buf);
  const head = enc(('Pauls 3D ' + (name || '') + ' units=mm').slice(0, 79));
  new Uint8Array(buf, 0, 80).set(head);
  dv.setUint32(80, n, true);
  let o = 84;
  for (const p of parts) {
    const V = p.mesh.verts, T = p.mesh.tri;
    for (let t = 0; t < T.length; t += 3) {
      const a = V[T[t]], b = V[T[t + 1]], c = V[T[t + 2]];
      const nn = K.vec.norm(K.vec.cross(K.vec.sub(b, a), K.vec.sub(c, a)));
      for (const x of [nn, a, b, c]) { dv.setFloat32(o, x[0], true); dv.setFloat32(o + 4, x[1], true); dv.setFloat32(o + 8, x[2], true); o += 12; }
      dv.setUint16(o, 0, true); o += 2;
    }
  }
  return new Uint8Array(buf);
};

// ── 3MF ──
const xesc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
IO.threeMF = function (res, opts) {
  opts = opts || {};
  const meta = res.meta || {};
  const L = [];
  L.push('<?xml version="1.0" encoding="UTF-8"?>');
  L.push(`<model unit="millimeter" xml:lang="de-DE" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:pw="${IO.NS}">`);
  const md = (k, v) => v != null && v !== '' && L.push(` <metadata name="${k}">${xesc(v)}</metadata>`);
  md('Title', meta.titel); md('Designer', meta.ersteller); md('Description', meta.beschreibung); md('Application', `Pauls 3D ${K.VERSION}`);
  md('CreationDate', new Date().toISOString().slice(0, 10)); md('pw:sourceFormat', 'p3s ' + K.LANG_VERSION); md('pw:partNumber', meta.sachnummer);
  L.push(' <resources>');
  L.push('  <basematerials id="1">');
  res.parts.forEach(p => L.push(`   <base name="${xesc(p.material || p.name)}" displaycolor="${(p.color || '#9aa7b8').toUpperCase()}FF"/>`));
  L.push('  </basematerials>');
  res.parts.forEach((p, i) => {
    const V = p.mesh.verts, T = p.mesh.tri;
    L.push(`  <object id="${i + 2}" type="model" name="${xesc(p.name)}" pid="1" pindex="${i}">`);
    L.push('   <mesh><vertices>');
    for (const v of V) L.push(`<vertex x="${+v[0].toFixed(5)}" y="${+v[1].toFixed(5)}" z="${+v[2].toFixed(5)}"/>`);
    L.push('   </vertices><triangles>');
    for (let t = 0; t < T.length; t += 3) if (T[t] !== T[t + 1] && T[t + 1] !== T[t + 2] && T[t] !== T[t + 2]) L.push(`<triangle v1="${T[t]}" v2="${T[t + 1]}" v3="${T[t + 2]}"/>`);
    L.push('   </triangles></mesh>');
    L.push('  </object>');
  });
  L.push(' </resources>');
  L.push(' <build>');
  res.parts.forEach((p, i) => L.push(`  <item objectid="${i + 2}"/>`));
  L.push(' </build>');
  L.push('</model>');
  const files = [
    { name: '[Content_Types].xml', data: enc('<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/><Default Extension="p3s" ContentType="text/plain"/></Types>') },
    { name: '_rels/.rels', data: enc(`<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/><Relationship Target="/Metadata/source.p3s" Id="rel1" Type="${IO.SOURCE_REL}"/></Relationships>`) },
    { name: '3D/3dmodel.model', data: enc(L.join('\n')) },
    { name: 'Metadata/source.p3s', data: enc(res.src) },
  ];
  return IO.zip(files);
};
IO.read3MF = async function (buf) {
  const files = await IO.unzip(buf);
  const src = files['Metadata/source.p3s'];
  if (src) return { source: dec(src) };
  return { source: null, model: files['3D/3dmodel.model'] ? dec(files['3D/3dmodel.model']) : null };
};

// ── glTF 2.0 binary (.glb): metres, Y-up → root node converts from mm, Z-up ──
IO.glb = function (res) {
  const bins = [], bufferViews = [], accessors = [], meshes = [], materials = [], nodes = [];
  let off = 0;
  const pushBuf = (arr, target) => {
    const b = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength);
    const pad = (4 - (b.length % 4)) % 4;
    bins.push(b); if (pad) bins.push(new Uint8Array(pad));
    bufferViews.push({ buffer: 0, byteOffset: off, byteLength: b.length, target });
    off += b.length + pad;
    return bufferViews.length - 1;
  };
  res.parts.forEach((p, i) => {
    const pos = p.mesh.pos, nrm = p.mesh.nrm, n = pos.length / 3;
    const idx = new Uint32Array(n); for (let k = 0; k < n; k++) idx[k] = k;
    let mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    for (let k = 0; k < pos.length; k += 3) for (let j = 0; j < 3; j++) { mn[j] = Math.min(mn[j], pos[k + j]); mx[j] = Math.max(mx[j], pos[k + j]); }
    const bp = pushBuf(pos, 34962), bn = pushBuf(nrm, 34962), bi = pushBuf(idx, 34963);
    accessors.push({ bufferView: bp, componentType: 5126, count: n, type: 'VEC3', min: mn, max: mx });
    accessors.push({ bufferView: bn, componentType: 5126, count: n, type: 'VEC3' });
    accessors.push({ bufferView: bi, componentType: 5125, count: n, type: 'SCALAR' });
    const c = p.color || '#9aa7b8';
    const lin = x => { x = parseInt(x, 16) / 255; return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); };
    materials.push({ name: p.material || p.name, pbrMetallicRoughness: { baseColorFactor: [lin(c.slice(1, 3)), lin(c.slice(3, 5)), lin(c.slice(5, 7)), 1], metallicFactor: p.density > 5 ? 0.6 : 0.0, roughnessFactor: 0.5 } });
    meshes.push({ name: p.name, primitives: [{ attributes: { POSITION: i * 3, NORMAL: i * 3 + 1 }, indices: i * 3 + 2, material: i }] });
    nodes.push({ name: p.name, mesh: i });
  });
  nodes.push({ name: 'Pauls 3D (mm, Z-up)', children: res.parts.map((_, i) => i), scale: [0.001, 0.001, 0.001], rotation: [-Math.SQRT1_2, 0, 0, Math.SQRT1_2] });
  const json = {
    asset: { version: '2.0', generator: `Pauls 3D ${K.VERSION}` },
    scene: 0, scenes: [{ nodes: [nodes.length - 1] }], nodes, meshes, materials, accessors, bufferViews,
    buffers: [{ byteLength: off }],
    extras: { pw3d: { format: 'p3s', version: K.LANG_VERSION, source: res.src, meta: res.meta } },
  };
  let js = enc(JSON.stringify(json));
  const jpad = (4 - (js.length % 4)) % 4;
  if (jpad) js = cat([js, enc(' '.repeat(jpad))]);
  const bin = cat(bins);
  const total = 12 + 8 + js.length + 8 + bin.length;
  const h = new DataView(new ArrayBuffer(12)); h.setUint32(0, 0x46546c67, true); h.setUint32(4, 2, true); h.setUint32(8, total, true);
  const c1 = new DataView(new ArrayBuffer(8)); c1.setUint32(0, js.length, true); c1.setUint32(4, 0x4e4f534a, true);
  const c2 = new DataView(new ArrayBuffer(8)); c2.setUint32(0, bin.length, true); c2.setUint32(4, 0x004e4942, true);
  return cat([new Uint8Array(h.buffer), new Uint8Array(c1.buffer), js, new Uint8Array(c2.buffer), bin]);
};
IO.readGLB = function (buf) {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (v.getUint32(0, true) !== 0x46546c67) throw new Error('Keine GLB-Datei');
  const jl = v.getUint32(12, true);
  const json = JSON.parse(dec(b.subarray(20, 20 + jl)));
  const x = json.extras && json.extras.pw3d;
  return { source: x ? x.source : null };
};

// ── share link: deflate-raw + base64url ──
IO.encodeShare = async function (text) {
  const cs = new Blob([enc(text)]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  const b = new Uint8Array(await new Response(cs).arrayBuffer());
  let s = ''; for (const x of b) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
IO.decodeShare = async function (code) {
  const s = atob(code.replace(/-/g, '+').replace(/_/g, '/'));
  const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
  const ds = new Blob([b]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return dec(new Uint8Array(await new Response(ds).arrayBuffer()));
};

root.PW3D_IO = IO;
if (typeof module !== 'undefined' && module.exports) module.exports = IO;
})(typeof globalThis !== 'undefined' ? globalThis : this);
