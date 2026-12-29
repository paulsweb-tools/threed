# Third-party components in this folder

## OpenCascade Technology (OCCT), WebAssembly build

- Files: `occt-b4c23dd256.js`, `occt-b4c23dd256.wasm` (unmodified build `replicad-opencascadejs` 1.2.1 from npm,
  renamed with a content hash for long-term caching)
- OpenCascade Technology is licensed under the GNU Lesser General Public License v2.1 with the
  Open CASCADE Exception 1.0 (see `LICENSE-OCCT.txt`). This application makes use of facilities provided
  by the Open CASCADE Technology software.
- Source code: OCCT https://github.com/Open-Cascade-SAS/OCCT ,
  WebAssembly build scripts https://github.com/sgenoud/replicad (package `replicad-opencascadejs`).
- The library is loaded as a separate, replaceable file. To use a different build, replace both files and
  update the file name in `index.html` (constant `OCCT_FILE`).

## planegcs, WebAssembly build

- Files: `planegcs-af9d1874fc.js`, `planegcs-af9d1874fc.wasm` (unmodified build `@salusoft89/planegcs` 1.3.0 from npm,
  renamed with a content hash for long-term caching)
- planegcs is the 2D geometric constraint solver of FreeCAD, licensed under the GNU Lesser General Public License v2.0 or later
  (see `LICENSE-planegcs.txt`). This application makes use of it to solve sketches.
- Source code: WebAssembly build https://github.com/Salusoft89/planegcs , original https://github.com/FreeCAD/FreeCAD
  (`src/Mod/Sketcher/App/planegcs`).
- The library is loaded as a separate, replaceable file. To use a different build, replace both files and
  update the file name in `index.html` (constant `GCS_FILE`).
