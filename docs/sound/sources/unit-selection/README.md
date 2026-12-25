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
| Panzerfaust | Adam, eager Polish | Rakieta gotowa! / Do akcji! / Atak! |
| Machine gunner | Bill, grizzled Scottish sergeant | Taking position. / Covering left. / Sector clear. |
| Tank | MarcoTrox, brisk Italian | Sì? / Perforanti! / Cannoniere pronto! |
| Anti-tank gun | Nicolas, brisk French | Distance ? / Azimut ? / Élévation ? |
| Mortar | George, casual Northern English | Go ahead. / Mortar here. / Coordinates? |
| Scout car | Liam, excited and fast, Irish | Go, go! / Faster! / What next?! |
| Command car | Commander Brake, stern German | Report! / Your orders? / Jawohl! |
| Worker | Ruhaan, eager Indian English | Yes, sir! / Right away! / Ready to work! |
| Rocket Truck | Prince Nur, booming Russian | Ракеты готовы! / Огневая задача? / Полный залп! |

The Rifleman, Panzerfaust, Tank, Anti-tank Gun, Rocket Truck and first Worker
masters are individual calls cut from three-call auditions in `raw/library/`.
The other two Worker calls are the approved brisk single-line takes. The
processing records preserve the sample ranges.
[Superseded recordings](superseded-generation.json) preserve the source mappings
for the prior single-call auditions. The [superseded library recordings](superseded-library-generation.json)
preserve the Spanish Worker audition and the retired English Worker calls.

## Verify the archive offline

Run `python3 -B docs/sound/sources/unit-selection/rebuild.py` from the repo root.
The verifier checks raw recording hashes and rebuilds the masters in a temporary
directory. It compares the output against the archived hashes and retained masters.
The verified environment used Python 3.14.6 and FFmpeg 8.1.2 on a little-endian Mac.

The [original audition script](review.py) raises the pitch and tempo of the original
Panzerfaust and Scout Car clips, trims quiet edges and peak-normalizes the original
takes. The [Worker and Rocket Truck retake script](review_worker_rocket.py) trims
their prior English-language recordings. [Library slicing](slice_library.py) trims
and fades the approved newer calls at 44.1 kHz mono, with silence padding for calls
shorter than half a second before the production encoder measures loudness.

## Request a new take

[generation.json](generation.json) maps each master to its raw file and original
request. The nested generation record includes the generator checksum, invocation,
UTC timestamp, available request IDs and raw hash. Use the recorded endpoint and
JSON parameters directly.

1. From this directory, choose a master and extract its request with jq.
2. In a fresh output directory, use an authenticated ElevenLabs API client to POST
   the exact JSON body to the URL printed below. This consumes credits. The voice
   ID is part of the path. Keep the audio tags in the text. No seed was supplied,
   so successive takes will vary.
3. Save the new MP3 and a matching `<filename>.mp3.json` sidecar with fresh IDs,
   invocation, timestamp and hashes following the [review process](../../REVIEW_PROCESS.md).
   For a three-call request, extract the individual calls using the timing in the new
   recording. Keep audition output separate from the archived originals.

```sh
master=docs/sound/sources/unit-selection/masters/panzerfaust-1.wav
jq -er --arg m "$master" '.[$m].generation.endpoint' generation.json
jq -e --arg m "$master" '.[$m].generation.parameters' generation.json
```
