# P3S – Pauls 3D Script, format version 0.4 (draft)

P3S is a small, declarative, text-based language for parametric solid models in millimetres.
The text **is** the document: every interactive edit in the 3D editor is stored as a text change of the script.
This keeps files diffable and mergeable and gives script and 3D edits one undo history.

Reference implementation: [`p3d/kernel.js`](p3d/kernel.js). License: MPL-2.0, like the rest of the repository.

## 1. Files and containers

| Use | File | Content |
| --- | --- | --- |
| Native | `*.p3s` | UTF-8 text, first line `# p3s 0.4` (recommended) |
| Package / exchange | `*.3mf` (ISO/IEC 25422) | standard 3MF mesh in mm **plus** the source as OPC part `/Metadata/source.p3s`, relationship type `https://paulsweb.tools/p3d/ns/p3s-source` |
| Viewer / web | `*.glb` (glTF 2.0, ISO/IEC 12113) | meshes, Y-up in metres through the root node, source in `extras.pw3d.source` |
| Exact exchange | `*.step` (AP214, ISO 10303-21) | exact surfaces, no source |
| Mesh only | `*.stl` | binary STL in mm, no source |

A reader that finds a P3S source in a 3MF or GLB file must prefer it over the mesh. In a 3MF file the part name
`/Metadata/source.p3s` is authoritative. Other 3MF consumers (slicers, viewers) ignore the extra part.

## 2. Coordinate system and units

Right-handed, Z up, millimetres. Angles in degrees. Number literals accept the suffixes `mm`, `cm`, `m`, `in`
(converted to mm) and `deg` or `°`.

## 3. Lexical structure

Comments: `# …`, `// …`, `/* … */`. Strings: `"…"` or `'…'` with `\"`, `\\`, `\n`.
Identifiers: letters (including Latin letters such as ä, ß), digits, `_`.
Keywords: `param let part meta fn for in true false`.

`sketch` is only special directly before `{`; elsewhere it is an ordinary name.

Statements end at a line break. A line break does **not** end a statement inside brackets, after a binary operator
or comma, or before a line that starts with one of `. + - * / & | ? :`. A line starting with `part`, `param`, `let`,
`meta` or `fn` always starts a new statement (used for error recovery), except for a `let` directly after an operator.

## 4. Statements

```
param NAME = EXPR [in A..B]   # label     parameter, optional range (UI slider), trailing comment = label
let NAME = EXPR                           value binding (NAME = EXPR is a shorthand)
meta KEY = EXPR                           document metadata (title block, see section 8)
fn NAME(a, b = default) = EXPR            user function
part "Name" = EXPR                        output body (a solid or list of solids)
section "Name" = PLANE                    section view, see section 6
detail "Name" = AREA                      enlarged detail view, see section 6
check "Name" = CONDITION                  design rule; a false condition is reported as a warning
EXPR                                      solid: anonymous part; other values: shown as output
```

## 5. Expressions

Precedence from low to high: `?:`, `||`, `&&`, comparison, range `a..b` (inclusive), `+ - |`, `* / % &`,
unary `- !`, implicit product, `^`, postfix (call, `.member`, `[index]`).

- **Solids and profiles:** `a + b` or `a | b` union, `a - b` difference, `a & b` intersection.
  Either operand may also be a (nested) list of solids: `body - (for i in 0..3: hole(5).at(10*i, 0))` removes all of
  them, an empty list changes nothing, and with `&` a list counts as its union.
- **Numbers and lists:** arithmetic, element-wise on lists. `for i in RANGE: EXPR` yields a list.
- **Tuples:** `(x, y, z)` and `[x, y, z]` build the same list. `(a)` is grouping, `(a,)` has one element, `()` is empty.
- **Implicit product:** a number without unit written directly before a name or `(` multiplies: `2t`, `3(a + b)`.
  It binds tighter than `*` and `/` (`1/2t` = `1/(2*t)`). Units win: `2m` is two metres. `2 t` is an error.
- **Inline binding:** `let NAME = VALUE` may appear inside an expression, as in `- let b1 = cbore(M8).at(12, 12, t)`.
  The value binds like a unary operand; use parentheses for a whole expression. The name is valid from there on.

## 6. Built-ins

**Solids:** `box(x, y, z, center, chamfer)`, `cylinder(d, h, center, r)`, `cone(d1, d2, h)`, `sphere(d)`,
`tube(d, di, h)`, `extrude(profile, h, taper, to)`, `loft((profile, height), …, ruled)`, `revolve((r, z), …)`, `sweep(profile, path, round)`;
`round` is `true`, `"start"` or `"ende"` and adds hemispherical ends to circular profiles.
`taper` tilts the side faces by an angle in degrees (positive: material gets smaller towards +Z; the outline at z = 0
stays). `loft` connects two or more profiles at increasing heights; all need the same number of holes. With three or
more profiles the surface is smooth, or straight between the profiles with `ruled=true`.

**Profiles (2D):** `rect(w, h, center, r)`, `circle(d)`, `ring(d, di)`, `polygon((x, y), …)`.

**Paths:** `path((x, y, z), …, r=bend radius, closed=false)`, `arc(r, angle)`, `helix(d, pitch, turns)`.
A profile always stays perpendicular to its path.

**Standard features** (axis Z, opening at z = 0, material removed towards −Z, without `depth`: through):

- `hole(size, depth, fit, tip, chamfer)`: diameter or thread size; clearance per ISO 273, `fit` is `"fein"`,
  `"mittel"` or `"grob"`
- `thread(size, depth, drill, chamfer)`: tap drill for ISO 261 coarse thread with a 118° point
- `cbore(size, depth)`: counterbore for ISO 4762 screws per DIN 974-1

**Standard parts:** `screw(size, l)` ISO 4762, `nut(size)` ISO 4032, `washer(size)` ISO 7089. Thread sizes `M3` to
`M20` are values with accessible data (`M8.tap`, `M8.nut.m`, `M8.cb.t`).

**Tolerances:** `tol(nominal, "H7")` is an ISO 286 tolerance class; it behaves as a number and carries its limits.

**Combinators:** `union(…)`, `diff(a, …)`, `intersect(…)`, `linear(solid, n, (dx, dy, dz))`, `polar(solid, n, angle)`.

**Methods:**

| Method | Effect |
| --- | --- |
| `.at(x, y, z)` | translate; `(x, y)` on profiles |
| `.at((x, y, z), (x, y, z), …)`, `.at(list)` | one copy per point, as a list of solids; a missing z is 0 |
| `.rot(x, y, z, pivot)` | rotate about X, then Y, then Z; one angle on profiles |
| `.mirror(nx, ny, nz, pivot)` | mirror at the plane with this normal |
| `.scale(s, pivot)` | uniform scale |
| `.from(ref)` | take over the placement of another solid, of a face or of an earlier part (`"Name"`) |
| `.face(selector)`, `.face(at=(x, y, z))` | planar face as a coordinate system, see below |
| `.shell(t, open)` | hollow out: walls of thickness `t` inside the shape; `open` is a face selector or a list of them; without `open` a closed cavity |
| `.fillet(r, selector…, at)` | round edges |
| `.chamfer(d, selector…, at)` | chamfer edges by 45° |
| `.material(m)`, `.color(c)`, `.name(n)` | attributes |

On a list of solids, transformations and attributes apply to each solid; `.shell`, `.fillet`, `.chamfer` and `.face` apply to
the union.

`pivot` is a point, a solid (its origin) or a face (its centre); the default is the origin of the frame in which the method is written.
Every solid carries the product of the transformations applied to it; `a.from(b)` applies that of `b` to `a`, so an
`.at` before `.from` works in the coordinates of `b`.

**Faces:** `solid.face(">Z")` is the outermost planar face whose outward normal points towards +Z (`"<Z"`, X and Y
likewise); coplanar faces count as one. `solid.face(at=(x, y, z))` is the planar face through a point and may be
sloped. The coordinates are those of the frame in which the method is written. The face defines a coordinate system:

- the origin is the centre of the face's bounding rectangle, so holes and slots in the face do not move it;
- z is the outward normal;
- on faces perpendicular to Z, x is the direction of +X; on all others y points up (+Z projected into the face) and
  x points right, seen from outside.

`hole(M6).at(10, 0).from(plate.face(">Z"))` therefore drills into the plate 10 mm beside the centre of its top face,
whatever its size. `.center` and `.normal` are points. No matching face, a curved face, or a point on the border of
several faces is an error.

Edge selectors: `"|Z"` parallel to an axis, `">Z"` or `"<Z"` at the maximum or minimum along an axis (X and Y
likewise), `at=(x, y, z)` the edge through a point. Without a selector all edges are meant. An `at` that matches no
edge is an error.

A `.shell` that cannot be built with uniform walls is an error.

**Measuring:** `distance(a, b)` is the smallest distance in mm (0 when touching or overlapping), `overlap(a, b)` the
common volume and `volume(a)` the volume in mm³. Arguments are solids or names of earlier parts, for `distance` also
points.

**Sections and details:** `plane(x=…)`, `plane(y=…)`, `plane(z=…)` or `plane(face, offset)` is a cutting plane. The
viewer looks from the left (x), from the front (y), from above (z) or at the face from outside; the material on the
viewer's side is removed. `offset` moves the plane along the outward normal, so negative values go into the body.
`flip=true` looks from the other side. `area((x, y, z), d, scale, view)` is a circular region, `scale=5` means 5:1.
`view` is `"front"`, `"top"`, `"left"` or the name of a section; the default is a section whose plane contains the
point, otherwise the front view. Section and detail names share one namespace. They do not change the geometry.

`section`, `detail` and `check` are keywords only when a string follows, so they remain usable as names.

**Math:** `sin cos tan asin acos atan atan2` (degrees), `sqrt abs floor ceil round min max len range pi`.

### Sketches

`sketch { … }` is an expression. Its value is a profile, for `extrude`, `revolve` and wherever else a profile is accepted.

```
let outline = sketch {
  A = (0, 0)                 # points with starting values
  B = (58, 2)
  C = (57, 31)
  D = (1, 30)
  bottom = line(A, B)
  line(B, C, D, A)
  hole = circle((20, 15), 8)
  fix(A)                     # constraints
  horizontal(bottom)
  length(bottom) == L        # dimensions
}
```

The block holds one entry per line; `;` also separates entries. Names defined inside are only valid inside; names from
outside (parameters, values) can be used in every number.

- **Points:** `NAME = (x, y)`. The coordinates are *starting values*: the solver moves them as little as it has to.
- **Edges:** `line(A, B, …)` (several points give a chain), `arc(M, A, B)` (centre, start, end; counter-clockwise),
  `circle(M, d)` (the diameter is a starting value). `aux=true` marks a construction edge that is not part of the outline.
- **Constraints:** `fix(…)`, `horizontal(…)`, `vertical(…)` (lines, or points to align), `parallel(…)`,
  `perpendicular(l1, l2)`, `tangent(a, b, …)` (each edge with the next), `equal(…)` (length or radius),
  `symmetric(A, B, axis or point)`, `on(P, edge or point)`. A line may also be given as a pair of points `(A, B)`.
- **Dimensions:** `distance(a, b)` (points, point and line, parallel lines), `distance(A, B, "x")`, `distance(A, B, "y")`,
  `length(l)`, `radius(e)`, `diameter(e)`, `angle(l1, l2)` in degrees (`angle(l)`: to the x axis), always written as `… == VALUE`.
- **Corners:** `round(A, B, …, r)` rounds the corners between two lines after solving.

Closed outlines form the profile; outlines inside another one become holes. If an outline is open or crosses itself, the
sketch is still valid, but using it as a profile is an error. Missing dimensions are allowed; the number of
open degrees of freedom is reported. Contradicting conditions are an error that names the lines involved.

`extrude(profile, to=FACE)` extrudes from z = 0 up to the plane of a flat face, which may be sloped.

## 7. Editing contract

Tools that change a model interactively must express the change as a minimal text edit:

1. Moving an element edits the **innermost** `.at()` of its call chain (transformed into that frame);
   if there is none, `.at(dx, dy, dz)` is inserted.
2. A numeric literal is replaced. A reference to a numeric `param` changes the parameter's literal.
   `expr ± literal` adjusts the literal. Any other expression gets `+ delta` appended.
3. Deleting an element removes its term including the preceding operator.
4. Moving one copy of `.at(point, point, …)` edits that point. If the points are computed, `.at(dx, dy, dz)` is
   inserted and moves all copies.
5. New elements are appended to the part as continuation lines (`\n  - hole(M6).at(…)`).
   To place one relative to a face, the body is named in place (`let basis = box(…)`) and the element gets
   `.at(x, y).from(basis.face(">Z"))`.
6. Dragging in a sketch only changes literal starting values. New points, edges and conditions are inserted after the last
   entry of their kind; deleting an entry also deletes the conditions that refer to it.

## 8. Metadata keys (title block, ISO 7200)

`titel`, `untertitel`, `sachnummer`, `ersteller`, `genehmigt`, `firma`, `dokumentart`, `status`, `datum`,
`aenderung`, `sprache`, `blatt`, `werkstoff`, `toleranz` (e.g. `ISO 2768-m`). The keys are German in version 0.4.

## 9. Determinism and safety

Evaluation is deterministic, has no I/O and no host-language `eval`. Implementations must bound evaluation
(the reference stops after 300 000 steps), so that opening a shared file is safe.

## 10. Versioning

The first-line comment `# p3s MAJOR.MINOR` declares the language version. Minor versions only add features.

- **0.4:** `sketch { … }`, `extrude(…, to=FACE)`; `revolve` accepts a profile, also with holes
- **0.3:** `.shell`, `loft`, `taper`, `distance`, `overlap`, `volume`, `section`, `detail`, `check`
- **0.2:** `.face`, `.at` with several points, lists of solids as operands of `+ - &`
- **0.1:** first version
