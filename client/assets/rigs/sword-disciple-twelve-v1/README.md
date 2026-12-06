# Sword Disciple twelve-heading production family

User-approved base80 plus forty intermediate poses for NNE, ENE, ESE and SSW. The remaining four intermediate bearings use nearest approved artwork; they have no generated cells here.

`node client/assets/rigs/sword-disciple-twelve-v1/authoring/combine.mjs --check` verifies the deterministic atlas and metadata. A uniform lossless padding crop `(16,0,160,192)` retains every visible material pixel and shifts origins/bounds equally. World scale0.5, physical contact points and shadow angles remain unchanged. The atlas is1920×1920, below2048 in both axes. Source192px cells remain archived unchanged.

Stored bearings in16-way compass indices:0,1,2,3,4,5,6,8,9,10,12,14. Cells0..11 idle;12..59 direction-major four-phase run;60..107 phase-major four-phase sword feedback;108..119 ready. Normal renderer selects nearest available continuous heading with existing fire > run > ready > idle priority. Source mapping and crop records are in generated/registration.json. No forced review hooks, profiles or legacy color-mask estimator are used.

Profile-free production verification: `authoring/capture-integration.mjs` places four normal engagements at the new bearings, then sends one Warrior to four distinct targets using actual attack commands. The resulting28-second combat recording and selected-unit screenshot were inspected; reports are in `review/`. No profile, forced timeline or render override is active. The private Lab daemon was closed.
