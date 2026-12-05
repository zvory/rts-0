# Short-trunk tree generation

User approved this ImageGen set on December 4, 2026, and then authorized dimension normalization
and integration. Each species directory retains the exact prompt, raw transparent output,
geometry guide, packed alpha atlas, five-card shadow model and card metadata. Reference inputs
are copied here; original absolute invocation paths remain in prompt provenance.

`arbor-provenance.json` records Arbor 0.1.1 preset arguments and MIT licensing. `sources/` contains
the original full meshes. `bake.html` transforms those originals: halve the Y extent below the
lowest foliage vertex, move the intact crown down, ground the root, then bake upright views at
0/45/90/135 degrees and one horizontal view. Every result has ten triangles. Alder uses the
previously disclosed beech-derived model stand-in, with black-alder art direction for ImageGen.

To reproduce the model bake, install `three` and `puppeteer-core` in a disposable directory,
symlink that directory's `node_modules/three` here as `three`, make puppeteer-core resolvable to
Node, and run `node bake.mjs`. Chrome defaults to the macOS application path; `CHROME` overrides
it. Outputs go to `models/`, `atlases/`, `guides/` and `bake-evidence.json`; runtime originals
in species directories are not overwritten. Source generation used Three.js 0.167.1.

Runtime packing crops the raw ImageGen image at alpha >40, fits it proportionally inside 240×300,
and bottom-centers it at y310 on a transparent 256×320 canvas. The alpha-weighted area above row
280 is scaled to 6,400 square world pixels. `normalization.json` records the result and matched
caster scales; `tree_art.js` carries five plane descriptors and `config/doodads.js` the normalized
sprite and foliage dimensions. Small deterministic size variation remains. Shadow rasters are
shared per species and map sun; the receiver is currently flat ground.
