# Sword Disciple approved idle, running cycle and sword attack

Experimental Graphics uses this production atlas for Sword Disciples. The user approved
the four-frame running cycle in the moving, eight-heading preview and requested integration.
`approval.json` records the approved scope and exact runtime/source hashes. The source
families retain their original prompts, references, raw outputs, registration and provenance.

The 192px cells have eight columns and nine rows (1536×1728), in this order:

- Idle 0–7: N, NE, E, SE, S, SW, W, NW from the approved attack integration.
- Running 8–39: four phases per heading, model snapshots 3 → 5 → 8 → 10, at 5fps.
- Attacking 40–71: four phase-major rows, model snapshots 3 → 4 → 5 → 6.

Normal movement/facing chooses the running loop. Real sword feedback advances the attack
once across its existing 720ms recoil clock, then returns to idle or movement. There are
no forced-frame review hooks or profiles. Missing textures, graphics opt-out and occupied
trenches retain their existing fallbacks. Other Disciple kinds remain unchanged.

The packer copies all source pixels, origins, bounds, contact coordinates and physical
scale exactly. Idle contact ellipses stay horizontal; attack contact registration remains
unchanged. Running contact headings match the approved ordinary-movement preview.
Alignment/calibration is separate from this artwork integration.

Rebuild the production atlas and metadata from the committed approved inputs:

```sh
node client/assets/rigs/sword-disciple-motion-v1/authoring/combine.mjs
node tests/client_contracts/sword_disciple_motion_contracts.mjs
```

The local-only stationary review helpers in older source folders require unshipped review
profiles/hooks. They are retained solely as historical authoring evidence. Production
verification uses profile-free Interact scenes and normal server-authoritative move orders.
