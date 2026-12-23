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
