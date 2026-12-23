# Kriegsia unit selection voices

The game uses MP3 copies of these 30 masters. Rebuild them from the repo root with
`python3 docs/sound/sources/unit-selection/encode.py`. The encoder measures both Command Car
Breakthrough shouts, targets their mean integrated loudness (−17.55 LUFS) and checks
decoded MP3 levels within 0.2 LU and true peaks at or below −1 dBTP.
[Playback records](playback.json) map every production MP3 to its source, filters and hashes.
The game does not load this directory.
The accent and delivery notes describe directions given to ElevenLabs. The account plan
and commercial rights for these recordings are unverified. Check them before shipping.

| Unit | Voice and delivery | Takes 1, 2, 3 |
| --- | --- | --- |
| Rifleman | Daniel, clipped British | Orders? / Sir! / Ready. |
| Panzerfaust | Harry, young and fervent, German | Send me! / For victory! / No retreat! |
| Machine gunner | Bill, grizzled Scottish sergeant | Taking position. / Covering left. / Sector clear. |
| Tank | Callum, cocky Cockney | Yeah? / Armour piercing! / Gunner up! |
| Anti-tank gun | Will, nasal and impatient, French | Range? / Bearing? / Elevation? |
| Mortar | George, casual Northern English | Go ahead. / Mortar here. / Coordinates? |
| Scout car | Liam, excited and fast, Irish | Go, go! / Faster! / What next?! |
| Command car | Commander Brake, stern German | Report! / Your orders? / Jawohl! |
| Worker | George, frightened and eager to please, English | Yes, sir! / Sorry, sir! / Still working! |
| Rocket Truck | Adam, booming Russian-accented artilleryman | Rockets ready! / Fire mission? / Full salvo! |

[Worker and Rocket Truck retakes](review_worker_rocket.py) use separate trims to remove
repeated phrases, with the Worker audition 1 LU louder. Production encoding matches
both units to Breakthrough. The archive keeps the original audition scripts unchanged
under distinct names. Use the processing script listed for each master.

## Verify the original recordings offline

Run `python3 docs/sound/sources/unit-selection/rebuild.py` from the repo root.
The verifier checks the original MP3s and WAVs, then runs the unchanged audition
script in a temporary directory and compares every rebuilt WAV by SHA-256.
The verified environment used Python 3.14.6 and FFmpeg 8.1.2 on a little-endian Mac.

[review.py](review.py) decodes at 44.1 kHz mono. It raises pitch and increases tempo
for Panzerfaust and scout car, trims quiet edges and scales each take to a peak
of 27000 in signed 16-bit PCM. This preserves the audition mix. Check perceived
loudness separately before encoding for gameplay.

## Request a new take

[generation.json](generation.json) maps each master to its raw file and original
request. The nested generation record includes the SHA-256 of the original local
generator in `version`, its invocation, UTC timestamp, request IDs and raw hash.
The original generator used local Keychain access. The equivalent request below
uses the recorded endpoint and JSON parameters directly.

1. From this directory, choose a master and extract its request with jq.
2. In a fresh output directory, use an authenticated ElevenLabs API client to POST
   the exact JSON body to the URL printed below. This consumes credits. The voice
   ID is part of the path. Keep the audio tags in the text. No seed was supplied,
   so successive takes will vary.
3. Save the new MP3 and a matching `<filename>.mp3.json` sidecar with fresh IDs,
   invocation, timestamp and hashes following the [review process](../../REVIEW_PROCESS.md).
   For a complete batch, place all MP3s for that batch and sidecars beside a copy of
   its processing script saved as `review.py` and run `python3 review.py` there. Keep new output separate
   from the archived originals.

```sh
master=docs/sound/sources/unit-selection/masters/panzerfaust-1.wav
jq -er --arg m "$master" '.[$m].generation.endpoint' generation.json
jq -e --arg m "$master" '.[$m].generation.parameters' generation.json
```
