# Eight-direction machine gunner

The user approved all eight headings on 2026-11-29 and supplied `references/user-adjustments.json`. That exact export enlarges only the E/W prone figures by 11.2287%, proportionally about the existing unit pivot. The packer applies it once from source; rebuilding does not compound the adjustment. Original NE/SW decoded runtime pixels, muzzles and shadows remain unchanged.

Every opposing pair is generated as a coherent activity range: idle, running, prone firing and lowering. All follow-ups retain the original NE/SW seed and original successful activity sheets, alongside the posed 3D guide and original character/style references. Exact prompts, ordered input hashes and output provenance are retained. Historical absolute input paths resolve by their repository-relative `client/` suffix during verification.

The model camera is 55° above ground / 35° from vertical. All drawings share the original whole-body calibration, with the two explicit user edits recorded separately. Placement translates to model anchors. Small helmet widths and boot lengths are never used for sizing.

S, SW, W, NW, N, NE, E, SE each have one idle drawing, four running drawings, one prone drawing and four lowering intermediates. Native flashes and gameplay deployment timing remain separate. No hip firing. Atlases remain below 2048 pixels in either dimension. Ordinary experimental graphics selects this ground MG; trench occupants retain the previous standing trench art. Non-experimental graphics is unchanged.

Rebuild from retained sources:

```sh
node scripts/art/pack-mg-joint-eight.mjs
node scripts/art/build-mg-joint-eight-shadows.mjs
node scripts/art/pack-mg-joint-eight.mjs
node scripts/art/check-mg-joint-eight.mjs
```

New remaining headings require separate user visual approval before promotion.
