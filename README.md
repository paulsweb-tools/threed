# Pauls 3D (p3d)

Parametric CAD for mechanical parts that runs entirely in the browser. A model is a short script
(P3S, see [FORMAT.md](FORMAT.md)); the script and the 3D editor are two views of the same text, so
dragging a hole in 3D rewrites the number in the script.
Made to be served at `paulsweb.tools/p3d/`. The user interface is in German.

```
param t = 15
part "Plate" = box(40, 40, t).fillet(3, "|Z")
  - let b1 = cbore(M8).at(12, 12, t)
part "Screw" = screw(M8, 25).at(0, 0, -M8.cb.t).from(b1)
```

> **Prototype.** Standard dimensions are taken from secondary sources and must be verified against
> the standards before manufacturing.

## Features

- Exact geometry (B-rep) with [OpenCascade](https://github.com/Open-Cascade-SAS/OCCT): booleans, fillets and
  chamfers on selected edges, sweeps along paths, helices. Triangles are only derived for display and mesh exports
- Standard features and parts: clearance holes (ISO 273), tapped holes (ISO 261), counterbores (DIN 974-1),
  socket head cap screws (ISO 4762), nuts (ISO 4032), washers (ISO 7089), ISO 286 tolerance classes,
  materials with density (mass, centre of gravity)
- References to faces: `hole(M6).at(10, 0).from(plate.face(">Z"))` keeps its place when the plate changes; clicking a
  face with a tool writes such a reference. Patterns from point lists or `for`
- Sketches with constraints and dimensions (`sketch { … }`, solved with [planegcs](https://github.com/Salusoft89/planegcs)):
  draw, drag and dimension with the mouse, or write them in the script; contradictions name the lines involved
- Hollow bodies with uniform walls (`.shell`), lofts, tapered extrusions; `distance`, `overlap` and `volume` for
  design rules (`check "gap" = distance("Lid", "Board") >= 2`)
- Assemblies: functions with named places, other documents as modules (`use "Bracket" as bracket`), parts placed on each
  other with `.join(own, target, turn=…, slide=…)`, collision check over the whole range of a slider
- Checks after each evaluation: the operation that produced invalid geometry is named, as are cuts that remove nothing
- Technical drawings: first-angle projection (ISO 5456-2) with hidden and centre lines, automatic dimensioning
  (ISO 129-1, simplified), line types (ISO 128-2), sheet sizes (ISO 5457), title block (ISO 7200).
  Section views with hatching and wall thicknesses (ISO 128-3) and enlarged details; sections can also be shown in 3D.
  Assembly drawings with item numbers and parts list (ISO 7573), also as CSV
- Export: STEP AP214, 3MF and GLB (both with the script embedded), STL; drawings as PDF (true scale), SVG,
  DXF R2000 and DXF R12
- Editor help: signature help, completion, tooltips, numbered path points in 3D, "did you mean …?"
- Geometry is computed in a background worker, so the page stays responsive
- Local first: documents stay in the browser (`localStorage`) or in files. Share links carry the compressed
  script in the URL hash; there is no server
- Read-only viewer with `?view`

## Structure

```
p3d/index.html     user interface (editor, WebGL2 viewer, inspector, drawing tab)
p3d/kernel.js      language, evaluator, modelling, standards data, source edits (no DOM)
p3d/drawing.js     drawing derivation and SVG/PDF/DXF writers (no DOM)
p3d/io.js          3MF, STL, GLB, ZIP, share links (no DOM)
p3d/sketch.js      sketch solver on top of planegcs (no DOM)
p3d/sketch-editor.js   sketch tab: drawing, dragging and dimensioning
p3d/service.js     geometry service: messages between page and kernel (no DOM)
p3d/geometry-worker.js background worker that runs kernel, service and hidden-line removal
p3d/lib/           OpenCascade and planegcs as WebAssembly, self-hosted (LGPL-2.1, see NOTICE.md)
tests/             Node tests
FORMAT.md          specification of the P3S format
```

There is no build step and no dependency from the network. All references are relative; the app lives in `p3d/`
because paulsweb.tools serves it under `/p3d/`.

## Development and tests

Needs Node 22 or newer for the tests, no packages.

```sh
node tests/smoke.test.js           # examples, sketches, assemblies, drawings, exports, language
python3 -m http.server 8000        # in the repo root, then open http://localhost:8000/p3d/
```

## Hosting on Vercel

Import the repository with the framework preset "Other", without build command or output directory.
`vercel.json` redirects `/` to `/p3d/` and caches the WebAssembly libraries for a year; their names contain a content
hash, so a new build needs a new name. The first visit downloads about 7 MB (compressed).

To serve the app under another site, add this to the `vercel.json` of that site:

```json
{
  "redirects": [{ "source": "/p3d", "destination": "/p3d/", "permanent": true }],
  "rewrites": [
    { "source": "/p3d/", "destination": "https://<project>.vercel.app/p3d/" },
    { "source": "/p3d/:path*", "destination": "https://<project>.vercel.app/p3d/:path*" }
  ]
}
```

## Embedding

Same-origin `postMessage`: the page posts `{ type: 'pw3d:ready' }` and `{ type: 'pw3d:change', source }` and accepts
`{ type: 'pw3d:load', source }`. In the page: `window.PW3D` with `getSource`, `setSource`,
`applyEdit({ s, e, text })`, `on('change' | 'eval' | 'select', fn)`, `select` and `setView`.

## License

[Mozilla Public License 2.0](LICENSE), including the format specification.

`p3d/lib/` contains an unmodified build of Open CASCADE Technology under the GNU LGPL 2.1 with the Open CASCADE
Exception, see [p3d/lib/NOTICE.md](p3d/lib/NOTICE.md).
