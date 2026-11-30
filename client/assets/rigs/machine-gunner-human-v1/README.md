# Machine-gunner human model — T-pose candidate

Actual editable skinned triangle mesh and GLB, shown beside the unchanged Rifleman B reference model. Appearance awaits user review. No runtime binding, animation batch or sprite generation.

The existing merged MG sprites supply the short tunic, leather Pickelhaube, crossed ammunition belts on chest/back, leather belt pouches, boots and MG42. Uniform cloth remains magenta; skin, wood, leather, steel and brass retain separate natural materials.

The authored body is 6% taller and the shoulder joints are 20% farther apart than the Rifleman. Upper-arm volumes are heavier while arm length remains anatomical. These are draft art proportions, not anthropometric measurements of an actual person.

The skeleton retains the Rifleman's named joints. The MG42 is attached to `hand.R` through `mg42_socket`; the folded bipod has separate left/right child joints. The recorded firing policy requires going prone and deploying the bipod. Those poses and animations are not made yet.

Files: `machine-gunner.json` (editable geometry, materials, weights and bones), `machine-gunner.glb`, the paired `rifleman.*` reference, `*-guide.json` for the shared pose-guide renderer, `references/` for merged source images, and `review/` for front/rear/three-quarter/55° comparisons. All views use the same camera scale and ground plane; models are never independently fitted to their images.

Rebuild from repository root:

```sh
node scripts/art/build-machine-gunner-human.mjs
RTS_THREE_MODULE_ROOT=/path/to/three node scripts/art/render-machine-gunner-comparison.mjs
```

The renderer uses Puppeteer/Chrome only for this local 3D authoring scene and closes its browser and temporary HTTP listener afterward. Default Three.js module location is `/tmp/rts-human-model-tools/node_modules/three`.
