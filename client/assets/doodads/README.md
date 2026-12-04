# Current tree sprites

The five `tree-*.png` sprites are the user-approved December 4, 2026 ImageGen set, rendered for
an orthographic camera 55 degrees above ground (35 from vertical). Their shadow models have
half-length exposed lower trunks, four upright alpha cards and one horizontal card (10 triangles).
Sprites preserve generated alpha and contain no ground shadow. `trees-v2/` retains raw images,
exact prompts, shape guides, normalization evidence, generator code, model metadata and Arbor's MIT
license. The alder shadow proxy is the previously disclosed beech-derived stand-in.

All five have 6,400 square world pixels of alpha-weighted canopy coverage before deterministic
±8% tree variation. The bottom 40 pixels of each 256×320 packed image are excluded from the canopy
metric to avoid equalizing bark. Each shadow model receives the corresponding uniform scale.
Existing maps retain all root positions and ids; some alder trees now use the birch species.

The user approved the unnormalized set and explicitly authorized scaling and integration; the
normalization changes dimensions only, with no new image generation.

## Historical flower sources


These runtime PNG sprites were generated with the built-in OpenAI image-generation tool on
2026-08-02, using a flat `#ff00ff` chroma-key background. The project-local alpha PNGs were made
with the Codex image-generation skill's `remove_chroma_key.py` helper, then trimmed and resized
with ImageMagick. The generated originals remain outside the repository in Codex's generated-image
store.

The accepted tree prompts requested an isolated, high-angle near-orthographic RTS sprite with the
camera roughly 40–45 degrees from vertical. The flower prompts requested the original elevated
three-quarter view. Both use a low-poly/PS1-style raster treatment
with restrained natural colors, crisp edges, no shadow, no text, no watermark, and no scenery.
The subjects were:

- `tree-oak.png`: a mature broadleaf oak with a sturdy brown trunk and rounded olive canopy.
- `tree-pine.png`: a mature Scots pine with a narrow trunk and tiered deep-green needles.
- `tree-spruce.png`: a Norway spruce with dense drooping blue-green boughs.
- `tree-alder.png`: a black alder with dark forked trunks and dense rounded foliage.
- `wildflower-single.png`: one pale five-petal flower with a short green stem and two leaves.
- `wildflower-cluster.png`: a cohesive tuft of five pale blossoms with short stems and sparse leaves.

The flower sprites use neutral petals so the runtime renderer can apply authored color tinting.
